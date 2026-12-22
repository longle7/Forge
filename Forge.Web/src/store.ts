import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import type { ActiveEnergy, Exercise, FoodEntry, Habit, PlanDay, Profile, Routine, SavedMeal, TestedMax, TimeOutPlan, WeighIn, Workout } from './api'
import { read } from './cache'
import { plansFromProfile } from './timeout'

// Everything you log lives here, on this phone, and nowhere else: no account, no server, nothing to wait on.
// Each collection is held in memory (read once, at launch) and saved to its own JSON file in the app's Data folder,
// which iOS keeps until the app is deleted and includes in the iPhone's iCloud backup. (A WebView's localStorage can
// be cleared by iOS when the phone runs low on space, so it's used only in a browser, for development.)

export interface Data {
  exercises: Exercise[] // the ones you added; the built-ins are in builtInExercises.ts
  workouts: Workout[]
  profile: Profile | null // null until you've set your goals
  plan: PlanDay[]
  habits: Habit[]
  weighIns: WeighIn[]
  activity: ActiveEnergy[]
  maxes: TestedMax[]
  foodLog: FoodEntry[] // in the order logged
  savedMeals: SavedMeal[]
  routines: Routine[]
  timeoutPlans: TimeOutPlan[]
}

export type Collection = keyof Data

const EMPTY: Data = { exercises: [], workouts: [], profile: null, plan: [], habits: [], weighIns: [], activity: [], maxes: [], foodLog: [], savedMeals: [], routines: [], timeoutPlans: [] }
export const COLLECTIONS = Object.keys(EMPTY) as Collection[]

let data: Data = { ...EMPTY }

/** Dispatched on window after every change, so open pages read again (usePolling listens). */
export const CHANGED = 'forge:changed'

const native = Capacitor.isNativePlatform()
const file = (name: Collection) => `forge/${name}.json`
const draftFile = (name: Collection) => `forge/${name}.json.saving`
const browserKey = (name: Collection) => `forge.data.${name}`

async function readFile(path: string): Promise<string | undefined> {
  try {
    return (await Filesystem.readFile({ path, directory: Directory.Data, encoding: Encoding.UTF8 })).data as string
  } catch (error) {
    // Only a missing file means nothing's saved yet. Anything else (the phone refusing a read) must not look empty:
    // the next save would write over the real file.
    if (/does not exist/i.test((error as Error).message)) return undefined
    throw error
  }
}

// A save writes a draft file and then moves it over the old one, so a crash mid-write never leaves half a file. A draft
// still there means the app died in between: newest if it's whole, else the file before it (a damaged draft was never
// saved, so with no file before it nothing's saved yet). Undefined if nothing's saved yet.
async function load(name: Collection): Promise<unknown> {
  if (native) {
    const draft = await readFile(draftFile(name))
    try {
      if (draft !== undefined) return JSON.parse(draft)
    } catch {
      // cut off mid-write: the file before it is the saved copy
    }
  }
  const text = native ? await readFile(file(name)) : read(browserKey(name))
  if (text === undefined || text === null) return undefined
  try {
    return JSON.parse(text)
  } catch {
    // Never start empty over data that's there but can't be read: saving would overwrite it.
    throw new Error(`Forge couldn't read your saved ${name}.`)
  }
}

/** Reads every collection into memory. main.tsx waits for it before showing anything. */
export async function openStore(): Promise<void> {
  const loaded = await Promise.all(COLLECTIONS.map(load))
  data = Object.fromEntries(COLLECTIONS.map((name, i) => [name, loaded[i] ?? EMPTY[name]])) as unknown as Data
  // Never saved: the first launch with Time Out plans. Not saved here either, so it's made the same way until you change it.
  if (loaded[COLLECTIONS.indexOf('timeoutPlans')] === undefined) data.timeoutPlans = plansFromProfile(data.profile)
}

export const get = <K extends Collection>(name: K): Data[K] => data[name]

// Saves of one collection run one after another, so an older copy never lands after a newer one.
const saving = new Map<Collection, Promise<void>>()
// Collections with a save waiting its turn. It writes the collection as it is when it starts, so changes made before
// then join it: a burst of changes is one write of the whole file, not one each. Nothing waits on a timer, so leaving
// the app never strands a change that isn't on its way to disk.
const queued = new Set<Collection>()

async function persist(name: Collection, text: string) {
  if (!native) {
    // ponytail: a browser (development only) keeps it in localStorage, ~5 MB; the iPhone app has no such limit.
    try {
      localStorage.setItem(browserKey(name), text)
    } catch {
      throw new Error("Couldn't save: this browser's storage is full or blocked.")
    }
    return
  }
  await Filesystem.writeFile({ path: draftFile(name), data: text, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true })
  await Filesystem.rename({ from: draftFile(name), to: file(name), directory: Directory.Data })
}

/**
 * Replaces a collection: in memory at once (pages show it right away), then on disk. Resolves once it's saved; a
 * phone too full to save rejects, so the button that saved shows why.
 */
export function set<K extends Collection>(name: K, value: Data[K]): Promise<void> {
  data = { ...data, [name]: value }
  window.dispatchEvent(new Event(CHANGED))
  if (!queued.has(name)) {
    queued.add(name)
    const saved = (saving.get(name) ?? Promise.resolve()).catch(() => {}).then(() => {
      queued.delete(name)
      return persist(name, JSON.stringify(data[name]))
    })
    saving.set(name, saved)
  }
  return saving.get(name)!
}

/** `set` with a change worked out from the collection as it is now. */
export const update = <K extends Collection>(name: K, change: (current: Data[K]) => Data[K]) => set(name, change(get(name)))

/**
 * Settings → Erase All Data: every collection back to empty, on disk too. One that can't be saved (phone full) gets a
 * second try, once erasing the others has made room. If that fails too this rejects, and what's still on the phone shows
 * again: nothing looks erased that isn't. It never puts the erased ones back, as you asked for them to go.
 */
export async function eraseAll(): Promise<void> {
  const before = data
  let left = COLLECTIONS
  let error: unknown
  for (let tries = 0; tries < 2 && left.length; tries++) {
    const failed: Collection[] = []
    await Promise.all(
      left.map((name) =>
        set(name, EMPTY[name]).catch((e) => {
          failed.push(name)
          error = e
        }),
      ),
    )
    left = failed
  }
  if (!left.length) return
  data = { ...data, ...Object.fromEntries(left.map((name) => [name, before[name]])) }
  window.dispatchEvent(new Event(CHANGED))
  throw error
}
