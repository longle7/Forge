import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoodEntryInput, WorkoutInput } from './api'

// The browser build of store.ts: localStorage, and change events on window.
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())

const api = await import('./api')
const { openStore, update } = await import('./store')

const food = (over: Partial<FoodEntryInput> = {}): FoodEntryInput => ({
  date: '2026-12-13', meal: 'breakfast', name: 'Oats', serving: '1 cup', servings: 1, calories: 300, protein: 10, carbs: 50, fat: 5, source: 'manual', ...over,
})

beforeEach(async () => {
  storage.clear()
  await openStore()
})

describe('food log on the phone', () => {
  it('saves at once, replaces in place, and survives a reopen', async () => {
    await api.saveFoodEntry('a', food())
    await api.saveFoodEntry('b', food({ name: 'Eggs' }))
    await api.saveFoodEntry('a', food({ servings: 2 }))
    await openStore() // as at the next launch
    expect((await api.getFoodLog('2026-12-13')).map((f) => [f.id, f.servings])).toEqual([['a', 2], ['b', 1]])
  })

  it('totals each day', async () => {
    await api.saveFoodEntry('a', food({ servings: 2 }))
    await api.saveFoodEntry('b', food({ date: '2026-12-12' }))
    await api.saveFoodEntry('c', food({ date: '2026-11-01' }))
    expect(await api.getFoodDays('2026-12-01', '2026-12-13')).toEqual([
      { date: '2026-12-12', calories: 300, protein: 10, meals: ['breakfast'] },
      { date: '2026-12-13', calories: 600, protein: 20, meals: ['breakfast'] },
    ])
  })

  it('lists recent foods once each, newest first, counted by meal', async () => {
    await api.saveFoodEntry('a', food())
    await api.saveFoodEntry('b', food({ name: 'Eggs' }))
    await api.saveFoodEntry('c', food({ name: 'OATS', meal: 'snack' }))
    const recent = await api.getRecentFoods()
    expect(recent.map((f) => [f.name, f.timesLogged])).toEqual([['OATS', { snack: 1, breakfast: 1 }], ['Eggs', { breakfast: 1 }]])
  })
})

describe('workouts on the phone', () => {
  const workout: WorkoutInput = { name: ' Push ', startedAt: '2026-12-13T10:00:00Z', finishedAt: '2026-12-13T11:00:00Z', sets: [] }

  it("keeps the Watch's numbers when you edit a workout you logged", async () => {
    await api.saveWorkout('w', workout)
    await api.saveWorkoutHealth('w', { activeCalories: 250, avgHeartRate: 120, maxHeartRate: 160, heartRate: [] })
    const saved = await api.saveWorkout('w', { ...workout, name: 'Push A' })
    expect(saved).toMatchObject({ name: 'Push A', source: 'forge', activeCalories: 250, maxHeartRate: 160 })
  })

  it('gives an exercise you add an ID clear of the built-ins and the old server', async () => {
    const added = await api.addExercise('Zercher Squat', 'Legs')
    expect(added.id).toBe(10_000)
    await expect(api.addExercise('zercher squat', 'Legs')).rejects.toThrow("There's already an exercise called zercher squat.")
  })

  it('lists a lift you added once, in place of a built-in added later under the same name', async () => {
    await update('exercises', () => [{ id: 1234, name: 'hip thrust (machine)', muscleGroup: 'Legs', isCustom: true }])
    const named = (await api.getExercises()).filter((e) => e.name.toLowerCase() === 'hip thrust (machine)')
    expect(named.map((e) => e.id)).toEqual([1234])
  })
})

