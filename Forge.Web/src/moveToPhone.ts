import { api, ApiError, type Exercise, type Profile } from './api'
import { read, readJson, write } from './cache'
import { localDate } from './dates'
import { COLLECTIONS, get, set, type Collection, type Data } from './store'
import { plansFromProfile } from './timeout'

// Until December 2026 your data lived on the Forge server, under your Sign in with Apple account. The first launch of
// the version that keeps everything on the phone brings it all over, once, with the sign-in this phone already has.
// After that nothing is read from or saved to the server. (Its copy isn't deleted by this.) main.tsx runs it before the
// app opens, so nothing made on the phone in the meantime (an Apple Health sync, goals set again) can clash with it.

const TOKEN_KEY = 'forge.token' // the old sign-in; gone once the move is done
const OUTBOX_KEY = 'forge.outbox' // saves made offline that the old version hadn't sent yet
const CACHE_PREFIX = 'forge.cache.' // the old version's last-known copies of each page's data

interface PendingWrite {
  method: 'PUT' | 'DELETE'
  path: string
  body?: unknown
}

/** Whether this phone still has data on the server to bring over. */
export const movePending = () => !!read(TOKEN_KEY)

/** Done with the server: after the move, or after Erase All Data (which must not bring it all back next launch). */
export function forgetServer() {
  write(TOKEN_KEY, null)
  write(OUTBOX_KEY, null)
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith(CACHE_PREFIX))) write(key, null)
}

// Which item is which, to tell what's already on the phone.
const keys: Record<Collection, (item: never) => string | number> = {
  exercises: (e: Exercise) => e.id,
  workouts: (w: { id: string }) => w.id,
  profile: () => 0,
  plan: (d: { dayOfWeek: number }) => d.dayOfWeek,
  habits: (h: { id: string }) => h.id,
  weighIns: (w: { date: string }) => w.date,
  activity: (a: { date: string }) => a.date,
  maxes: (m: { id: string }) => m.id,
  foodLog: (f: { id: string }) => f.id,
  savedMeals: (m: { id: string }) => m.id,
  routines: (r: { id: string }) => r.id,
  timeoutPlans: (p: { id: string }) => p.id,
}

/**
 * The server's copy and the phone's together: anything logged on the phone since the update wins, and the server's
 * other items go first (they're older).
 */
export function merge<K extends Collection>(name: K, server: Data[K], phone: Data[K]): Data[K] {
  if (name === 'profile') return (phone ?? server) as Data[K]
  const key = keys[name] as (item: unknown) => string | number
  const onPhone = new Set((phone as unknown[]).map(key))
  return [...(server as unknown[]).filter((item) => !onPhone.has(key(item))), ...(phone as unknown[])] as Data[K]
}

/**
 * Brings everything over and forgets the sign-in. Any failure (no connection, the server down, the sign-in refused)
 * rejects and leaves it all as it was, to try again.
 */
export async function moveToPhone(): Promise<void> {
  const token = read(TOKEN_KEY)
  if (!token) return
  const asYou = { headers: { Authorization: `Bearer ${token}` } }
  const download = <T,>(path: string) => api<T>(path, asYou)

  // First, what the old version saved offline and never sent, so the server's copy is complete. One the server turns
  // down (a food already deleted) was dropped by the old version too; a refused sign-in (401) isn't that, so it stops.
  for (const change of readJson<PendingWrite[]>(OUTBOX_KEY) ?? []) {
    try {
      await api(change.path, { ...asYou, method: change.method, body: JSON.stringify(change.body) })
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 0 || error.status === 401 || error.status >= 500) throw error
    }
  }

  const today = new Date()
  const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1) // the server allows 400 days
  const profile = await download<Profile>('/profile').catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e)))
  const server: Data = {
    exercises: (await download<Exercise[]>('/exercises')).filter((e) => e.isCustom),
    workouts: await download('/workouts'),
    profile,
    plan: await download('/plan'),
    habits: await download('/habits'),
    weighIns: await download('/weigh-ins'),
    activity: await download(`/activity?from=${localDate(yearAgo)}&to=${localDate(today)}`),
    maxes: await download('/maxes'),
    foodLog: await download('/food-log/all'),
    savedMeals: await download('/saved-meals'),
    routines: await download('/routines'),
    timeoutPlans: plansFromProfile(profile), // the server had only the profile's unlock goals
  }
  await Promise.all(COLLECTIONS.map((name) => set(name, merge(name, server[name], get(name)))))

  forgetServer()
}
