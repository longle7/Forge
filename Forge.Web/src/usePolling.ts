import { useEffect, useState } from 'react'
import { CHANGED, COLLECTIONS, get, type Collection } from './store'

interface PollState<T> {
  data: T | undefined
  error: Error | undefined
  updatedAt: Date | undefined
}

// What each key reads from store.ts, so a save to another collection (a food on the Calories tab) doesn't read your
// workouts and exercises again and re-render everything that uses them. Apple Health keys read HealthKit, so they read
// again when a Health sync brings something in (it saves the day's active calories, which grow all day). A key not listed
// reads again after every save.
const READS: [prefix: string, reads: Collection[]][] = [
  ['/workouts', ['workouts']],
  ['/exercises', ['exercises']],
  ['/maxes', ['maxes']],
  ['/profile', ['profile']],
  ['/plan', ['plan']],
  ['/habits', ['habits']],
  ['/weigh-ins', ['weighIns']],
  ['/routines', ['routines']],
  ['/saved-meals', ['savedMeals']],
  ['/timeout-plans', ['timeoutPlans']],
  ['/food-log', ['foodLog']],
  ['/activity', ['activity']],
  ['health:', ['activity']],
]
export const readsOf = (key: string) => READS.find(([prefix]) => key.startsWith(prefix))?.[1] ?? COLLECTIONS

/**
 * Calls `fetcher` when mounted, when `key` changes, and whenever the data it reads changes (store.ts), so every open
 * page shows a save at once. `key` names what's read (its old API path), so a new key starts empty, not with the last key's
 * data. Keeps the last data when a read fails. `reload()` reads again now, e.g. for Try Again.
 */
export function usePolling<T>(fetcher: () => Promise<T>, key: string): PollState<T> & { reload: () => void } {
  const empty = (k: string) => ({ key: k, data: undefined, error: undefined, updatedAt: undefined })
  const [state, setState] = useState<PollState<T> & { key: string }>(() => empty(key))
  const [reloads, setReloads] = useState(0)
  // The last error goes, so a page shows it's loading again (Try Again) rather than the old error.
  const reload = () => {
    setState((s) => ({ ...s, error: undefined }))
    setReloads((n) => n + 1)
  }
  if (state.key !== key) setState(empty(key))

  useEffect(() => {
    let cancelled = false
    const reads = readsOf(key)
    // store.ts replaces a collection when it changes, so the same arrays mean nothing this key reads has changed.
    let seen = reads.map(get)
    const load = () => {
      seen = reads.map(get)
      fetcher().then(
        (data) => !cancelled && setState({ key, data, error: undefined, updatedAt: new Date() }),
        (error: Error) => !cancelled && setState((s) => ({ ...s, key, error })),
      )
    }
    const changed = () => {
      if (reads.some((name, i) => get(name) !== seen[i])) load()
    }
    load()
    window.addEventListener(CHANGED, changed)
    return () => {
      cancelled = true
      window.removeEventListener(CHANGED, changed)
    }
    // fetcher is recreated every render, so `key` (not fetcher) identifies what is being read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloads])

  // Don't show the previous key's data while the new key loads.
  return state.key === key ? { ...state, reload } : { ...empty(key), reload }
}

/** The error worth a red box: only when there's nothing to show (a failed re-read keeps the data it had). */
export const failure = <T,>(poll: PollState<T>) => (poll.data === undefined ? poll.error : undefined)

/**
 * Whether `poll` has answered since the page opened. Until then there's no data yet, so something just saved (a
 * workout, an exercise) isn't "not found", only not loaded.
 */
export function useSettled<T>(poll: PollState<T>): boolean {
  const [openedAt] = useState(Date.now)
  return (poll.updatedAt?.getTime() ?? 0) >= openedAt || poll.error !== undefined
}

/**
 * A button's save or delete: `run(action)` sets `busy` while it runs and `error` to its message if it fails.
 * `setError` shows a message of your own, like a missing field.
 */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

/**
 * Current time, updated every `intervalMs` (for countdowns), and as soon as the app comes back: iOS stops timers in the
 * background, so it could be a new day.
 */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const timer = setInterval(tick, intervalMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [intervalMs])
  return now
}

/** The browser tab / history title: "History · Forge" (VoiceOver announces it on navigation). */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Forge` : 'Forge'
  }, [title])
}
