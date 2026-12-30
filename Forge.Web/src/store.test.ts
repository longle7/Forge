import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WeighIn } from './api'

// The browser build of store.ts: localStorage, and change events on window.
const writes: string[] = []
vi.stubGlobal('localStorage', {
  getItem: () => null,
  setItem: (k: string, v: string) => void (k === 'forge.data.weighIns' && writes.push(v)),
  removeItem: () => {},
})
vi.stubGlobal('window', new EventTarget())

const { openStore, update } = await import('./store')
const add = (weight: number) => update('weighIns', (list): WeighIn[] => [...list, { date: `2026-12-1${weight}`, weight }])

it('writes quick changes to a collection once, newest last, with no timer to wait for', async () => {
  await openStore()
  vi.useFakeTimers() // never advanced: a save held for a delay would never land, as if the app were closed
  const saves = [add(1), add(2), add(3)]
  await Promise.all(saves)
  expect(writes.map((w) => JSON.parse(w).length)).toEqual([3])

  await add(4) // a change after that save is a save of its own
  expect(writes.map((w) => JSON.parse(w).length)).toEqual([3, 4])
  vi.useRealTimers()
})

// The iPhone build: a JSON file per collection in the app's Data folder, through Capacitor's Filesystem, here a Map.
describe('on the iPhone', () => {
  const disk = new Map<string, string>()
  // draft: why a draft can't be read. during: what else happens while a write is being refused.
  const refuse = { write: undefined as string | undefined, once: false, rename: false, read: false, draft: '', during: () => {} }
  const missing = () => new Error('File does not exist.')
  const tick = () => Promise.resolve()

  async function iPhoneStore() {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
    vi.doMock('@capacitor/filesystem', () => ({
      Directory: { Data: 'DATA' },
      Encoding: { UTF8: 'utf8' },
      Filesystem: {
        readFile: async ({ path }: { path: string }) => {
          await tick()
          if (refuse.read) throw new Error('The operation couldn’t be completed. Operation not permitted')
          if (refuse.draft && path.endsWith('.saving') && disk.has(path)) throw new Error(refuse.draft)
          if (!disk.has(path)) throw missing()
          return { data: disk.get(path) }
        },
        writeFile: async ({ path, data }: { path: string; data: string }) => {
          await tick()
          if (refuse.write && path.includes(refuse.write)) {
            refuse.during()
            disk.set(path, data.slice(0, 5)) // the phone filled up partway through
            if (refuse.once) refuse.write = undefined
            throw new Error('No space left on device')
          }
          disk.set(path, data)
        },
        rename: async ({ from, to }: { from: string; to: string }) => {
          await tick()
          if (refuse.rename) throw new Error('rename failed')
          if (!disk.has(from)) throw missing()
          disk.set(to, disk.get(from)!)
          disk.delete(from)
        },
        deleteFile: async ({ path }: { path: string }) => {
          await tick()
          if (!disk.delete(path)) throw missing()
        },
      },
    }))
    return import('./store')
  }

  beforeEach(() => {
    disk.clear()
    Object.assign(refuse, { write: undefined, once: false, rename: false, read: false, draft: '', during: () => {} })
  })
  afterEach(() => {
    vi.doUnmock('@capacitor/core')
    vi.doUnmock('@capacitor/filesystem')
  })

  it('saves through a draft moved over the file, so no draft is left behind', async () => {
    const store = await iPhoneStore()
    await store.openStore()
    await store.set('weighIns', [{ date: '2026-12-13', weight: 180 }])
    expect([...disk.keys()]).toEqual(['forge/weighIns.json'])
    expect(JSON.parse(disk.get('forge/weighIns.json')!)).toEqual([{ date: '2026-12-13', weight: 180 }])
  })

  it("opens with a whole draft left by a crash before the move: it's the newest", async () => {
    disk.set('forge/weighIns.json', '[{"date":"2026-12-12","weight":181}]')
    disk.set('forge/weighIns.json.saving', '[{"date":"2026-12-12","weight":181},{"date":"2026-12-13","weight":180}]')
    const store = await iPhoneStore()
    await store.openStore()
    expect(store.get('weighIns')).toHaveLength(2)
  })

  it('opens with the file before a draft cut off mid-write', async () => {
    disk.set('forge/weighIns.json', '[{"date":"2026-12-12","weight":181}]')
    disk.set('forge/weighIns.json.saving', '[{"date":"2026-12-12","wei')
    const store = await iPhoneStore()
    await store.openStore()
    expect(store.get('weighIns')).toEqual([{ date: '2026-12-12', weight: 181 }])
  })

  // Regression: the first save of a collection cut off (the app killed mid-write) left only a damaged draft, and every
  // launch after that stopped at "Forge couldn't read your saved weighIns".
  it.each([['cut off', '[{"da'], ['empty', '']])('opens with nothing saved when the only copy is a draft %s mid-write', async (_, draft) => {
    disk.set('forge/weighIns.json.saving', draft)
    const store = await iPhoneStore()
    await store.openStore()
    expect(store.get('weighIns')).toEqual([])
  })

  // Regression: a phone that filled up in the middle of an emoji (or an é) left a draft that isn't text at all. Every
  // launch after that stopped at iOS's words for it, though the saved file was whole.
  it.each([
    { before: 'the file before it', files: { 'forge/habits.json': '[{"id":"water"}]' }, opens: [{ id: 'water' }] },
    { before: 'nothing saved when there was none', files: {}, opens: [] },
  ])('opens after a draft cut off inside a character, with $before', async ({ files, opens }) => {
    for (const [path, text] of Object.entries({ ...files, 'forge/habits.json.saving': '[{"id":"water","emoji":"' })) disk.set(path, text)
    refuse.draft = 'The file couldn’t be opened using text encoding Unicode (UTF-8).'
    const store = await iPhoneStore()
    await store.openStore()
    expect(store.get('habits')).toEqual(opens)
  })

  it("won't open as empty when the only copy is a draft the phone refuses to read", async () => {
    disk.set('forge/weighIns.json.saving', '[{"date":"2026-12-13","weight":180}]')
    refuse.draft = 'The operation couldn’t be completed. Operation not permitted'
    const store = await iPhoneStore()
    await expect(store.openStore()).rejects.toThrow('not permitted')
  })

  // Regression: iOS deletes the old file before it moves the draft into its place. Closed right then, the draft was the
  // only copy, and stayed one: the next save, cut off, was written over it, and everything in it was gone.
  it('moves a whole draft into place as it opens, so the next save is never written over the only copy', async () => {
    disk.set('forge/weighIns.json.saving', '[{"date":"2026-12-13","weight":180}]')
    const store = await iPhoneStore()
    await store.openStore()
    refuse.write = 'weighIns'
    await expect(store.set('weighIns', [{ date: '2026-12-14', weight: 179 }])).rejects.toThrow('No space left')
    const nextLaunch = await iPhoneStore()
    await nextLaunch.openStore()
    expect(nextLaunch.get('weighIns')).toEqual([{ date: '2026-12-13', weight: 180 }])
  })

  it('opens with a whole draft that can’t be moved yet', async () => {
    disk.set('forge/weighIns.json.saving', '[{"date":"2026-12-13","weight":180}]')
    refuse.rename = true
    const store = await iPhoneStore()
    await store.openStore()
    expect(store.get('weighIns')).toHaveLength(1)
  })

  it("won't open over a saved file it can't read, so the next save can't overwrite it", async () => {
    disk.set('forge/foodLog.json', '[{"id":"a"')
    const store = await iPhoneStore()
    await expect(store.openStore()).rejects.toThrow("Forge couldn't read your saved foodLog.")
    expect(disk.get('forge/foodLog.json')).toBe('[{"id":"a"')
  })

  it("won't open as empty when the phone refuses to read (not a missing file)", async () => {
    disk.set('forge/weighIns.json', '[]')
    refuse.read = true
    const store = await iPhoneStore()
    await expect(store.openStore()).rejects.toThrow('not permitted')
  })

  it('reads a collection saved as null as empty', async () => {
    disk.set('forge/habits.json', 'null')
    const store = await iPhoneStore()
    await store.openStore()
    expect(store.get('habits')).toEqual([])
  })

  it('says why a save failed, keeps the saved file whole, and saves the next change', async () => {
    disk.set('forge/weighIns.json', '[{"date":"2026-12-12","weight":181}]')
    const store = await iPhoneStore()
    await store.openStore()
    refuse.write = 'weighIns'
    await expect(store.set('weighIns', [])).rejects.toThrow('No space left')
    expect(disk.get('forge/weighIns.json')).toBe('[{"date":"2026-12-12","weight":181}]')
    // Not shown either: the next save would write it for good, though you were told it failed.
    expect(store.get('weighIns')).toEqual([{ date: '2026-12-12', weight: 181 }])

    refuse.write = undefined
    await store.set('weighIns', [{ date: '2026-12-13', weight: 180 }])
    expect(JSON.parse(disk.get('forge/weighIns.json')!)).toEqual([{ date: '2026-12-13', weight: 180 }])
    expect(disk.has('forge/weighIns.json.saving')).toBe(false)
  })

  describe('several changes while the phone is full', () => {
    /** The store with a weigh-in on December 12, a way to add more, and the days it shows and has on disk. */
    async function weighIns() {
      disk.set('forge/weighIns.json', '[{"date":"2026-12-12","weight":181}]')
      const store = await iPhoneStore()
      await store.openStore()
      const days = (list: WeighIn[]) => list.map((w) => Number(w.date.slice(-2)))
      return {
        add: (...added: number[]) => Promise.allSettled(added.map((day) => store.update('weighIns', (list) => [...list, { date: `2026-12-${day}`, weight: 180 }]))).then((saves) => saves.map((s) => s.status)),
        days: () => ({ shown: days(store.get('weighIns')), saved: days(JSON.parse(disk.get('forge/weighIns.json')!)) }),
      }
    }

    // Regression: only the last change in the write went back. A sync brings in many at once, and its next try then took
    // the rest for saved.
    it('takes back every change in a write the phone refused, so trying again adds each once', async () => {
      const { add, days } = await weighIns()
      Object.assign(refuse, { write: 'weighIns', once: true })
      expect(await add(13, 14, 15)).toEqual(['rejected', 'rejected', 'rejected'])
      expect(days()).toEqual({ shown: [12], saved: [12] })
      expect(await add(13, 14, 15)).toEqual(['fulfilled', 'fulfilled', 'fulfilled'])
      expect(days()).toEqual({ shown: [12, 13, 14, 15], saved: [12, 13, 14, 15] })
    })

    it.each([
      { then: 'is saved, with the older one in it', once: true, status: 'fulfilled', left: [12, 13, 14] },
      { then: 'is refused too, and both are taken back', once: false, status: 'rejected', left: [12] },
    ])('a change made while an older one is being refused $then', async ({ once, status, left }) => {
      const { add, days } = await weighIns()
      let newer: Promise<string[]> | undefined
      Object.assign(refuse, { write: 'weighIns', once, during: () => (newer ??= add(14)) }) // its write has started, so this gets one of its own
      expect([await add(13), await newer]).toEqual([['rejected'], [status]])
      expect(days()).toEqual({ shown: left, saved: left })
    })
  })

  describe('Erase All Data', () => {
    const workout = { id: 'w1', name: 'Push', startedAt: '2026-12-13T17:00:00.000Z', finishedAt: '2026-12-13T18:00:00.000Z', sets: [] }
    async function usedStore() {
      disk.set('forge/workouts.json', JSON.stringify([workout]))
      disk.set('forge/weighIns.json', '[{"date":"2026-12-12","weight":181}]')
      const store = await iPhoneStore()
      await store.openStore()
      return store
    }

    it('tries a save that failed again (the phone was full until the rest was erased)', async () => {
      const store = await usedStore()
      Object.assign(refuse, { write: 'workouts', once: true })
      await store.eraseAll()
      expect(store.get('workouts')).toEqual([])
      expect(disk.get('forge/workouts.json')).toBe('[]')
    })

    it("says so when it can't finish, and still shows what's left on the phone", async () => {
      const store = await usedStore()
      refuse.write = 'workouts'
      await expect(store.eraseAll()).rejects.toThrow('No space left')
      expect(store.get('weighIns')).toEqual([])
      expect(store.get('workouts')).toEqual([workout])

      refuse.write = undefined
      await store.eraseAll()
      expect(store.get('workouts')).toEqual([])
      expect(disk.get('forge/workouts.json')).toBe('[]')
    })
  })
})
