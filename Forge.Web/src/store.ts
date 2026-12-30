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

// A restore is saved whole, as one file, before any collection's own file changes. While that file is there it's what a
// launch opens, so closing Forge or a full phone partway never leaves some of the backup and some of what was there.
const RESTORE = 'restore'
/** The restore's file is saved, but maybe not each collection's own yet. */
let unfinished = false

const native = Capacitor.isNativePlatform()
const file = (name: Collection | typeof RESTORE) => `forge/${name}.json`
const draftFile = (name: Collection | typeof RESTORE) => `forge/${name}.json.saving`
const browserKey = (name: Collection | typeof RESTORE) => `forge.data.${name}`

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

async function deleteFile(path: string) {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data })
  } catch (error) {
    if (!/does not exist/i.test((error as Error).message)) throw error
  }
}

const deleteRestore = async () => (native ? deleteFile(file(RESTORE)) : localStorage.removeItem(browserKey(RESTORE)))

const moveDraft = (name: Collection | typeof RESTORE) => Filesystem.rename({ from: draftFile(name), to: file(name), directory: Directory.Data })

// A save writes a draft file and then moves it over the old one, so a crash mid-write never leaves half a file. A draft
// still there means the app died in between: newest if it's whole, else the file before it (a damaged draft was never
// saved, so with no file before it nothing's saved yet). Undefined if nothing's saved yet.
async function load(name: Collection | typeof RESTORE): Promise<unknown> {
  let unread: Error | undefined // why the draft couldn't be read
  if (native && name !== RESTORE) {
    try {
      const draft = await readFile(draftFile(name))
      if (draft !== undefined) {
        const newest = JSON.parse(draft)
        // iOS deletes the old file before it moves the draft, so this can be the only copy: it's moved now, or the next
        // save would be written over it. A phone that can't move it tries again at the next save or launch.
        await moveDraft(name).catch(() => {})
        return newest
      }
    } catch (error) {
      // Cut off mid-write, maybe inside a character, which iOS won't read as text: the file before it is the saved copy.
      unread = error as Error
    }
  }
  const text = native ? await readFile(file(name)) : read(browserKey(name))
  if (text === undefined || text === null) {
    // With no file before it, a draft the phone refuses to read may be the only copy: that mustn't look empty, either.
    if (unread && !(unread instanceof SyntaxError) && !/encoding/i.test(unread.message)) throw unread
    return undefined
  }
  try {
    return JSON.parse(text)
  } catch {
    // Never start empty over data that's there but can't be read: saving would overwrite it.
    throw new Error(`Forge couldn't read your saved ${name}.`)
  }
}

/** Reads every collection into memory. main.tsx waits for it before showing anything. */
export async function openStore(): Promise<void> {
  const [restore, files] = await Promise.allSettled([
    load(RESTORE),
    Promise.all(COLLECTIONS.map(load)),
    native && deleteFile(draftFile(RESTORE)), // a restore that didn't happen
  ])
  const restored = restore.status === 'fulfilled' ? (restore.value as Partial<Data> | undefined) : undefined
  // A power loss can leave the restore's file damaged. Each collection's own is still whole, restored or as it was, so
  // Forge opens from those. (When the phone refuses every read, this fails instead: nothing is damaged.)
  if (!restored && files.status === 'rejected') throw files.reason
  const loaded = restored ? COLLECTIONS.map((name) => restored[name]) : (files as PromiseFulfilledResult<unknown[]>).value
  data = Object.fromEntries(COLLECTIONS.map((name, i) => [name, loaded[i] ?? EMPTY[name]])) as unknown as Data
  // Never saved: the first launch with Time Out plans. Not saved here either, so it's made the same way until you change it.
  if (loaded[COLLECTIONS.indexOf('timeoutPlans')] === undefined) data.timeoutPlans = plansFromProfile(data.profile)
  unfinished = !!restored
  if (restored) await finishRestore().catch(() => {}) // phone full: the next save tries again
  else if (restore.status === 'rejected') await deleteRestore().catch(() => {}) // still there: the next launch passes it over too
}

export const get = <K extends Collection>(name: K): Data[K] => data[name]

// Saves of one collection run one after another, so an older copy never lands after a newer one.
const saving = new Map<Collection, Promise<void>>()
// Collections with a save waiting its turn. It writes the collection as it is when it starts, so changes made before
// then join it: a burst of changes is one write of the whole file, not one each. Nothing waits on a timer, so leaving
// the app never strands a change that isn't on its way to disk.
const queued = new Set<Collection>()

async function persist(name: Collection | typeof RESTORE, text: string) {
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
  await moveDraft(name)
}

/** Saves a collection as it is in memory. */
function save(name: Collection): Promise<void> {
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

// Each write's collection as it was before it, to go back to when the phone refuses it.
const before = new WeakMap<Promise<void>, unknown>()

/**
 * Replaces a collection: in memory at once (pages show it right away), then on disk. Resolves once it's saved; a
 * phone too full to save rejects, so the button that saved shows why, and the change is taken back: the next save would
 * write it after all.
 */
export function set<K extends Collection>(name: K, value: Data[K]): Promise<void> {
  const last = data[name]
  const show = (list: Data[K]) => {
    data = { ...data, [name]: list }
    window.dispatchEvent(new Event(CHANGED))
  }
  show(value)
  // An unfinished restore would come back over this at the next launch, so it isn't saved until that's finished.
  if (unfinished) return save(name).then(finishRestore)
  const write = save(name) // the same one for every change that joins it
  if (!before.has(write)) before.set(write, last)
  return write.catch((error) => {
    const later = saving.get(name)!
    // A change made since has a write of its own, with this one in it. If that's refused too, both are taken back.
    if (later !== write) before.set(later, before.get(write))
    else if (data[name] === value) show(before.get(write) as Data[K])
    throw error
  })
}

/** `set` with a change worked out from the collection as it is now. */
export const update = <K extends Collection>(name: K, change: (current: Data[K]) => Data[K]) => set(name, change(get(name)))

let starting: Promise<void> = Promise.resolve()
/**
 * Replaces every collection, for Restore from Backup. Once this resolves they're all restored, whatever happens next;
 * if it rejects, nothing has changed. `finishRestore` then saves each one to its own file.
 */
export const startRestore = (restored: Data): Promise<void> => (starting = saveRestore(restored))

async function saveRestore(restored: Data) {
  // An earlier one first, and one too damaged to open, so a file there after this is this one's.
  await finishRestore()
  await deleteRestore()
  const next = Object.fromEntries(COLLECTIONS.map((name) => [name, restored[name]])) as unknown as Data
  try {
    await persist(RESTORE, JSON.stringify(next))
  } catch (error) {
    // The move can work and still report an error, and then the next launch would restore. So its file goes; if it can't,
    // everything is restored after all.
    const [deleted] = await Promise.allSettled([deleteRestore(), native && deleteFile(draftFile(RESTORE))])
    if (deleted.status === 'fulfilled') throw error
  }
  unfinished = true
  data = next
  window.dispatchEvent(new Event(CHANGED))
}

let finishing: Promise<void> | undefined
/** Saves every restored collection to its own file, then deletes the restore's. Rejects if it can't yet (phone full). */
export function finishRestore(): Promise<void> {
  if (!unfinished) return Promise.resolve()
  finishing ??= Promise.all(COLLECTIONS.map(save))
    .then(deleteRestore)
    .then(() => void (unfinished = false))
    .finally(() => (finishing = undefined))
  return finishing
}

/**
 * Settings → Erase All Data: every collection back to empty, on disk too. One that can't be saved (phone full) gets a
 * second try, once erasing the others has made room. If that fails too this rejects, and what's still on the phone shows
 * again: nothing looks erased that isn't. It never puts the erased ones back, as you asked for them to go.
 */
export async function eraseAll(): Promise<void> {
  await starting.catch(() => {}) // a restore still being saved would come back over this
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
