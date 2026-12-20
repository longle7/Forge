import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoodEntry, Habit, Workout } from './api'

// The browser build of store.ts: localStorage, and change events on window.
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())

const { COLLECTIONS, get, openStore, set } = await import('./store')
const { makeBackup, readBackup, restoreBackup } = await import('./dataExport')

const weighIn = { date: '2026-12-13', weight: 180 }
const habit: Habit = { id: 'h', name: 'Walk', emoji: '🚶', dailyTarget: 1, days: 127, archived: false, createdAt: '2026-12-01', checks: [] }
const food: FoodEntry = { id: 'f', date: '2026-12-13', meal: 'lunch', name: 'Oats', serving: '1 cup', servings: 1, calories: 300, protein: 10, carbs: 50, fat: 5, source: 'manual' }
const workout = (id: string, source: Workout['source']): Workout => ({ id, name: 'Run', startedAt: '2026-12-13T12:00:00Z', finishedAt: '2026-12-13T12:30:00Z', sets: [], source })

beforeEach(async () => {
  storage.clear()
  await openStore()
})

describe('backup', () => {
  it('restores exactly what was backed up, replacing what the phone had', async () => {
    await set('weighIns', [weighIn])
    await set('habits', [habit])
    const file = JSON.stringify(makeBackup(new Date('2026-12-13T12:00:00Z')))
    await set('weighIns', [])
    await set('foodLog', [food])

    const backup = readBackup(file)
    expect(backup.date).toBe('2026-12-13T12:00:00.000Z')
    await restoreBackup(backup)
    await openStore() // as at the next launch
    expect(get('weighIns')).toEqual([weighIn])
    expect(get('habits')).toEqual([habit])
    expect(get('foodLog')).toEqual([])
    expect(get('profile')).toBeNull()
  })

  it("brings Apple Health's sync back to the backup, so Watch workouts done since then come in again", async () => {
    await set('workouts', [workout('abc', 'health'), workout('mine', 'forge')])
    const backup = readBackup(JSON.stringify(makeBackup()))
    storage.set('forge.healthSyncedAt', String(Date.now()))
    storage.set('forge.healthSeen', JSON.stringify(['abc', 'later']))
    await restoreBackup(backup)
    expect(storage.has('forge.healthSyncedAt')).toBe(false)
    expect(JSON.parse(storage.get('forge.healthSeen')!)).toEqual(['abc'])
  })

  const good = () => makeBackup() as unknown as { forgeBackup: unknown; date: unknown; data: Record<string, unknown> }
  const edited = (change: (b: ReturnType<typeof good>) => void) => {
    const backup = good()
    change(backup)
    return JSON.stringify(backup)
  }

  it.each([
    ['not JSON', 'hello'],
    ['JSON but not a backup', '[1, 2]'],
    ['another app\'s file', JSON.stringify({ date: '2026-12-13', data: {} })],
    ['no date', edited((b) => delete b.date)],
    ['a date that isn\'t one', edited((b) => (b.date = 'soon'))],
    ['a collection missing', edited((b) => delete b.data.workouts)],
    ['a list that isn\'t a list', edited((b) => (b.data.foodLog = { id: 'x' }))],
    ['a list of non-records', edited((b) => (b.data.weighIns = [1, 2]))],
    ['goals that aren\'t a record', edited((b) => (b.data.profile = []))],
    ['a workout without its sets', edited((b) => (b.data.workouts = [{ ...workout('w', 'forge'), sets: undefined }]))],
    ['a food with calories as text', edited((b) => (b.data.foodLog = [{ ...food, calories: '300' }]))],
    ['a habit without its checks', edited((b) => (b.data.habits = [{ ...habit, checks: null }]))],
    ['goals without a calorie goal', edited((b) => (b.data.profile = { proteinGoal: 150 }))],
    ['empty', ''],
    ['JSON null', 'null'],
    ['format 0', edited((b) => (b.forgeBackup = 0))],
    ['format as text', edited((b) => (b.forgeBackup = '1'))],
    ['no format', edited((b) => delete b.forgeBackup)],
    ['data as a list', edited((b) => (b.data = [] as unknown as Record<string, unknown>))],
    ['goals missing (not null)', edited((b) => delete b.data.profile)],
    ['a null in a list', edited((b) => (b.data.weighIns = [weighIn, null]))],
    ['a number too big for JSON (Infinity)', JSON.stringify(good()).replace('"weighIns":[]', '"weighIns":[{"date":"2026-12-13","weight":1e999}]')],
    ['a food without its serving', edited((b) => (b.data.foodLog = [{ ...food, serving: undefined }]))],
    ['a food without its protein', edited((b) => (b.data.foodLog = [{ ...food, protein: null }]))],
    ['a habit without its start', edited((b) => (b.data.habits = [{ ...habit, createdAt: undefined }]))],
    ['the format only on the prototype', '{"__proto__":{"forgeBackup":1},"date":"2026-12-13","data":{}}'],
    ['a field only on the prototype', JSON.stringify(good()).replace('"weighIns":[]', '"weighIns":[{"date":"2026-12-13","__proto__":{"weight":180}}]')],
  ])('rejects a damaged file (%s) and changes nothing', async (_, text) => {
    await set('weighIns', [weighIn])
    expect(() => readBackup(text)).toThrow("isn't a Forge backup")
    expect(get('weighIns')).toEqual([weighIn])
  })

  it('says to update Forge for a backup from a newer version', () => {
    expect(() => readBackup(edited((b) => (b.forgeBackup = 2)))).toThrow('newer version of Forge')
  })

  it('ignores collections it doesn\'t know, and pollutes nothing through __proto__ keys', async () => {
    const text = JSON.stringify(good())
      .replace('"weighIns":[]', '"weighIns":[{"date":"2026-12-13","weight":180,"__proto__":{"polluted":true}}]')
      .replace('"data":{', '"data":{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"photos":[1],')
    await restoreBackup(readBackup(text))
    await openStore()
    expect(get('weighIns').map((w) => [w.date, w.weight])).toEqual([['2026-12-13', 180]])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect([...storage.keys()].filter((k) => k.startsWith('forge.data.')).sort()).toEqual(COLLECTIONS.map((c) => `forge.data.${c}`).sort())
  })

  it('reads a backup of data moved from the old server: other timestamp formats, nulls, optional fields missing', async () => {
    const old = edited((b) => {
      b.date = '2026-10-17T17:00:00.1234567+00:00'
      b.data.workouts = [{ id: '7', name: 'Push', startedAt: '2026-10-17T17:00:00', finishedAt: '2026-10-17T18:00:00.1234567Z', sets: [{ exerciseId: 1, weight: 135, reps: 8, kind: null, superset: null }], activeCalories: null }]
      b.data.exercises = [{ id: 181, name: 'Old Lift', muscleGroup: 'Legs' }]
      b.data.profile = { calorieGoal: 2200, proteinGoal: 160, carbsGoal: 220, fatGoal: 70, goalWeight: null, fiberGoal: null }
      b.data.foodLog = [{ ...food, source: undefined, fiber: null }]
      delete b.data.timeoutPlans // from before Time Out plans
    })
    const backup = readBackup(old)
    await restoreBackup(backup)
    await openStore()
    expect(get('workouts').map((w) => w.startedAt)).toEqual(['2026-10-17T17:00:00'])
    expect(get('exercises').map((e) => e.id)).toEqual([181])
    expect(get('profile')?.goalWeight).toBeNull()
    expect(get('timeoutPlans')).toEqual([])
  })

  // Regression: a save failing partway through a restore (the phone full) left some collections from the backup and the
  // rest as they were, both in the app and at the next launch.
  it('puts everything back as it was when the restore fails partway, and says why', async () => {
    await set('weighIns', [weighIn])
    await set('habits', [habit])
    storage.set('forge.healthSyncedAt', '123')
    const backup = readBackup(JSON.stringify(makeBackup()))
    backup.data.weighIns = [{ date: '2026-12-14', weight: 179 }]
    backup.data.habits = []
    backup.data.foodLog = [food]
    await set('weighIns', [{ date: '2026-12-15', weight: 178 }])
    const before = makeBackup().data

    const setItem = localStorage.setItem
    let refused = false
    vi.stubGlobal('localStorage', {
      ...localStorage,
      setItem: (k: string, v: string) => {
        if (k === 'forge.data.foodLog' && !refused) {
          refused = true
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
        }
        setItem(k, v)
      },
    })
    try {
      await expect(restoreBackup(backup)).rejects.toThrow("Couldn't save")
    } finally {
      vi.stubGlobal('localStorage', { ...localStorage, setItem })
    }
    expect(get('weighIns')).toEqual([{ date: '2026-12-15', weight: 178 }])
    expect(get('habits')).toEqual([habit])
    expect(get('foodLog')).toEqual([])
    await openStore() // as at the next launch
    expect(makeBackup().data).toEqual(before)
    expect(storage.get('forge.healthSyncedAt')).toBe('123') // Apple Health's sync untouched
  })
})
