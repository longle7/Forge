import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Data } from './store'

// Restore from Backup against an iPhone that fails, or closes Forge, at every step of every file operation in turn:
// always all of the backup or all of what was there, in the app and at the next launch.

/** The phone's Data folder: path → text. It outlives the app. */
const disk = new Map<string, string>()
/** Which file operation goes wrong, how many of its steps still happen, and how: only that one, all from then on, or Forge is closed there. */
let fault: { at: number; steps: number; how: 'fails once' | 'fails from then on' | 'closed' } | undefined
let operations = 0
/** Something you do in the app as a file operation starts. */
let during: { at: number; act: () => void } | undefined
/** A file iOS can't read as text, as a power loss can leave one. */
let garbled: string | undefined

const settings = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => settings.get(key) ?? null,
  setItem: (key: string, value: string) => void settings.set(key, value),
  removeItem: (key: string) => void settings.delete(key),
})
vi.stubGlobal('window', new EventTarget())

/** Opens Forge anew (nothing left in memory), with iOS's files: a write isn't all at once, and a rename deletes the file it replaces first. */
async function launch() {
  operations = 0
  let close = () => {}
  const closed = new Promise<'closed'>((resolve) => (close = () => resolve('closed')))
  let running = true
  const operation = async (...steps: (() => void)[]) => {
    await Promise.resolve()
    if (!running) return new Promise<never>(() => {})
    const number = ++operations
    if (number === during?.at) during.act()
    if (!fault || number < fault.at || (number > fault.at && fault.how !== 'fails from then on')) return steps.forEach((step) => step())
    steps.slice(0, fault.steps).forEach((step) => step())
    if (fault.how !== 'closed') throw new Error('No space left on device')
    running = false
    close()
    return new Promise<never>(() => {})
  }
  const there = (path: string) => {
    if (!disk.has(path)) throw new Error('File does not exist.')
  }
  vi.resetModules()
  vi.doMock('@capacitor/core', async (real) => ({ ...(await real<object>()), Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: () => false } }))
  vi.doMock('@capacitor/filesystem', () => ({
    Directory: { Data: 'DATA' },
    Encoding: { UTF8: 'utf8' },
    Filesystem: {
      readFile: async ({ path }: { path: string }) => {
        await Promise.resolve()
        if (!running) return new Promise(() => {})
        there(path)
        if (path === garbled) throw new Error("'readFile' failed with: The file couldn’t be opened using text encoding Unicode (UTF-8).")
        return { data: disk.get(path) }
      },
      writeFile: ({ path, data }: { path: string; data: string }) => operation(() => disk.set(path, data.slice(0, data.length / 2)), () => disk.set(path, data)),
      rename: ({ from, to }: { from: string; to: string }) => {
        const text = disk.get(from)!
        return operation(() => disk.delete(to), () => void (disk.delete(from), disk.set(to, text)))
      },
      deleteFile: async ({ path }: { path: string }) => {
        there(path)
        return operation(() => disk.delete(path))
      },
    },
  }))
  const store = await import('./store')
  /** What becomes of `action`: done, refused, or Forge closed before it could say. */
  const outcome = (action: Promise<unknown>) => Promise.race([action.then(() => 'done' as const, () => 'refused' as const), closed])
  const all = () => Object.fromEntries(store.COLLECTIONS.map((name) => [name, store.get(name)])) as unknown as Data
  const restore = async (data = BACKUP) => outcome((await import('./dataExport')).restoreBackup({ forgeBackup: 1, date: '2026-12-01T12:00:00Z', data }))
  return { ...store, all, restore, closed }
}

/** Something different in every collection. */
const everything = (from: string) => {
  const list = (name: string) => [{ id: `${from} ${name}`, name: from, date: '2026-12-01', weight: 180 }]
  const names = ['exercises', 'workouts', 'plan', 'habits', 'weighIns', 'activity', 'maxes', 'foodLog', 'savedMeals', 'routines', 'timeoutPlans']
  return { ...Object.fromEntries(names.map((name) => [name, list(name)])), profile: { calorieGoal: from.length } } as unknown as Data
}
const BACKUP = everything('backup')
const MINE = everything('mine')

/** A phone with MINE on it: one collection as a crash left it, its newest save still a draft. */
function usedPhone() {
  fault = during = garbled = undefined
  disk.clear()
  for (const [name, value] of Object.entries(MINE)) disk.set(`forge/${name}.json`, JSON.stringify(value))
  disk.set('forge/habits.json', '[]')
  disk.set('forge/habits.json.saving', JSON.stringify(MINE.habits))
}

beforeEach(usedPhone)
afterAll(() => {
  vi.doUnmock('@capacitor/core')
  vi.doUnmock('@capacitor/filesystem')
})

/** Opens Forge again with nothing going wrong: it's all of `expected`, a change made now is still there after that, and no restore is left over. */
async function opensWith(expected: Data[]) {
  fault = during = undefined
  const forge = await launch()
  await forge.openStore()
  const found = forge.all()
  expect(expected).toContainEqual(found)
  await forge.set('weighIns', [])
  const next = await launch()
  await next.openStore()
  expect(next.all()).toEqual({ ...found, weighIns: [] })
  expect([...disk.keys()].filter((path) => path.includes('restore'))).toEqual([])
}

/** A restore on a phone just opened, with `fault` in it. */
async function restoreWith(how: NonNullable<typeof fault>['how'], at: number, steps: number) {
  usedPhone()
  const forge = await launch()
  await forge.openStore()
  operations = 0
  fault = { at, steps, how }
  return { forge, result: await forge.restore() }
}

/** The files a restore writes, renames, and deletes: the whole backup, then each collection. */
const OPERATIONS = 2 + 12 * 2 + 1

it('replaces everything, with no older save left to win over it', async () => {
  const { forge, result } = await restoreWith('fails once', Infinity, 0)
  expect(result).toBe('done')
  expect(operations).toBe(OPERATIONS) // so the tests below go through every one
  expect(forge.all()).toEqual(BACKUP)
  await opensWith([BACKUP])
})

describe.each(Array.from({ length: OPERATIONS }, (_, i) => i + 1))('with file operation %i going wrong', (at) => {
  it.each(['fails once', 'fails from then on'] as const)('is all or nothing when it %s', async (how) => {
    for (const steps of [0, 1, 2]) {
      const { forge, result } = await restoreWith(how, at, steps)
      // Once the whole backup is saved, it can't fail: also when its last step said it had, and it can't be taken back.
      const saved = at > 2 || (at === 2 && steps === 2 && how === 'fails from then on')
      expect(result).toBe(saved ? 'done' : 'refused')
      const expected = result === 'done' ? BACKUP : MINE
      expect(forge.all()).toEqual(expected)
      await opensWith([expected])
    }
  })

  it('is all or nothing when Forge is closed there', async () => {
    for (const steps of [0, 1, 2]) {
      expect((await restoreWith('closed', at, steps)).result).toBe('closed')
      await opensWith(at <= 2 ? [MINE, BACKUP] : [BACKUP])
    }
  })
})

it("finishes at the next launch, wherever that's cut short in turn", async () => {
  for (let at = 1; at < OPERATIONS - 2; at++) {
    await restoreWith('closed', 3, 1) // saved whole, and one collection's file half written
    fault = { at, steps: 1, how: 'closed' }
    const forge = await launch()
    await Promise.race([forge.openStore(), forge.closed])
    await opensWith([BACKUP])
  }
})

it('opens with the backup on a phone still full, and says a change is not saved until there is room', async () => {
  await restoreWith('fails from then on', 5, 0)
  fault = { at: 1, steps: 0, how: 'fails from then on' }
  const forge = await launch()
  await forge.openStore()
  expect(forge.all()).toEqual(BACKUP)
  fault.at = 9 // room for some of the files, not all
  operations = 0
  await expect(forge.set('weighIns', [])).rejects.toThrow('No space left')

  fault = undefined
  await forge.set('foodLog', [])
  const next = await launch()
  await next.openStore()
  expect(next.all()).toEqual({ ...BACKUP, weighIns: [], foodLog: [] })
})

it('is all of one backup or all of the other when a second restore, after one the phone had no room to finish, is cut short', async () => {
  const LATER = everything('later')
  for (let at = 1; at <= OPERATIONS + 1; at++) {
    const { forge } = await restoreWith('fails from then on', 5, 0)
    operations = 0
    fault = { at, steps: 1, how: 'closed' }
    expect(await forge.restore(LATER)).toBe('closed')
    await opensWith([BACKUP, LATER])
  }
})

// Regression: Forge never opened again, with every collection's own file there and whole.
it.each([
  ['empty', '', false],
  ['cut off', JSON.stringify(BACKUP).slice(0, 500), false],
  ['garbled', '\u0000\u0000', true],
])("opens from each collection's own file when a power loss left the restore's %s", async (_, text, unreadable) => {
  disk.set('forge/restore.json', text)
  disk.set('forge/workouts.json', JSON.stringify(BACKUP.workouts)) // as far as the restore got
  if (unreadable) garbled = 'forge/restore.json'
  await opensWith([{ ...MINE, workouts: BACKUP.workouts }])
})

it("opens from the restore when a collection's own file is the damaged one", async () => {
  disk.set('forge/restore.json', JSON.stringify(BACKUP))
  disk.set('forge/workouts.json', '')
  await opensWith([BACKUP])
})

it('passes over a damaged restore it has no way to delete, and the next restore replaces it', async () => {
  disk.set('forge/restore.json', '')
  fault = { at: 1, steps: 0, how: 'fails once' }
  const forge = await launch()
  await forge.openStore()
  expect(forge.all()).toEqual(MINE)
  await forge.set('foodLog', [])

  // It can't be told from this one's file, so a restore that can't delete it first changes nothing.
  operations = 0
  fault = { at: 1, steps: 0, how: 'fails from then on' }
  expect(await forge.restore()).toBe('refused')
  await opensWith([{ ...MINE, foodLog: [] }])
})

describe('with a change made while it saves', () => {
  const EATEN = [{ id: 'new' }] as unknown as Data['foodLog']
  it.each(Array.from({ length: OPERATIONS }, (_, i) => i + 1))('at file operation %i, keeps what it said was saved', async (at) => {
    // Forge stays open, or is closed one to four operations later.
    for (const closedAt of [Infinity, at + 1, at + 2, at + 3, at + 4]) {
      usedPhone()
      const forge = await launch()
      await forge.openStore()
      operations = 0
      fault = { at: closedAt, steps: 1, how: 'closed' }
      let saved = false
      let change: Promise<void> | undefined
      during = { at, act: () => (change = forge.set('foodLog', EATEN).then(() => void (saved = true))) }
      await forge.restore()
      await Promise.race([change, forge.closed])
      const changed = { ...BACKUP, foodLog: EATEN }
      // Until the whole backup is saved, a change is to what it replaces.
      if (at <= 2) await opensWith(closedAt === Infinity ? [BACKUP] : [BACKUP, MINE, { ...MINE, foodLog: EATEN }])
      else await opensWith(saved ? [changed] : [BACKUP, changed])
    }
  })
})

it("keeps a change made after its own file wouldn't delete", async () => {
  const { forge } = await restoreWith('fails once', OPERATIONS, 0)
  await forge.set('foodLog', [])
  await opensWith([{ ...BACKUP, foodLog: [] }])
})

it('wins over a save still on its way when it starts', async () => {
  const forge = await launch()
  await forge.openStore()
  const earlier = forge.set('foodLog', [])
  expect(await forge.restore()).toBe('done')
  await earlier
  expect(forge.all()).toEqual(BACKUP)
  await opensWith([BACKUP])
})

const NOTHING = Object.fromEntries(Object.keys(BACKUP).map((name) => [name, name === 'profile' ? null : []])) as unknown as Data

it.each(Array.from({ length: 60 }, (_, i) => i + 1))('never brings back what Erase All Data said it erased, over an unfinished restore with no room from file operation %i on', async (at) => {
  for (const steps of [0, 1, 2]) {
    const { forge } = await restoreWith('fails from then on', 5, 0)
    operations = 0
    fault = { at, steps, how: 'fails from then on' }
    const erased = await forge.eraseAll().then(() => true, () => false)
    expect(forge.all()).toEqual(erased ? NOTHING : BACKUP)
    // Told it isn't finished, it may still be: when the last step worked and only said it hadn't.
    await opensWith(erased ? [NOTHING] : [BACKUP, NOTHING])
  }
})

it('Erase All Data tapped while a restore is being saved erases that too', async () => {
  for (const at of [1, 2]) {
    usedPhone()
    const forge = await launch()
    await forge.openStore()
    operations = 0
    let erasing: Promise<void> | undefined
    during = { at, act: () => (erasing = forge.eraseAll()) }
    expect(await forge.restore()).toBe('done')
    await erasing
    expect(forge.all()).toEqual(NOTHING)
    await opensWith([NOTHING])
  }
})

it("doesn't bring an earlier restore back over a later one that didn't work, or over Erase All Data", async () => {
  const { forge } = await restoreWith('fails from then on', 5, 0)
  expect(await forge.restore()).toBe('refused') // the earlier one can't finish yet either
  expect(forge.all()).toEqual(BACKUP)
  fault = undefined
  await forge.eraseAll()
  await opensWith([NOTHING])
})
