import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Exercise, FoodEntryInput, HabitInput, TimeOutPlan, Workout, WorkoutInput } from './api'
import { workoutDay } from './dates'

// The browser build of store.ts: localStorage, and change events on window.
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())

const api = await import('./api')
const { builtInExercises } = await import('./builtInExercises')
const { get, openStore, set } = await import('./store')

const NOW = new Date('2026-12-13T15:30:00Z')

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  storage.clear()
  await openStore()
})
afterEach(() => vi.useRealTimers())

const reopen = () => openStore() // as at the next launch: everything is read back from what was saved

describe('exercises', () => {
  const custom = (id: number, name: string, over: Partial<Exercise> = {}): Exercise => ({ id, name, muscleGroup: 'Legs', isCustom: true, ...over })

  it('lists the built-ins and yours together, by name, ignoring case', async () => {
    await set('exercises', [custom(10_000, 'aaa first lift'), custom(10_001, 'ZZZ last lift')])
    const names = (await api.getExercises()).map((e) => e.name)
    expect(names).toHaveLength(builtInExercises.length + 2)
    expect(names[0]).toBe('aaa first lift')
    expect(names.at(-1)).toBe('ZZZ last lift')
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })))
  })

  it("hides a built-in you'd already added yourself (any case), keeping yours with its ID", async () => {
    await set('exercises', [custom(57, 'BENCH PRESS (BARBELL)', { muscleGroup: 'Chest' })])
    const bench = (await api.getExercises()).filter((e) => e.name.toLowerCase() === 'bench press (barbell)')
    expect(bench).toEqual([custom(57, 'BENCH PRESS (BARBELL)', { muscleGroup: 'Chest' })])
  })

  it('numbers the first lift you add 10,000, past any the old server gave you and the 1,000,000 built-ins', async () => {
    await set('exercises', [custom(181, 'Old Server Lift')])
    expect(builtInExercises.some((e) => e.id >= 1_000_000)).toBe(true)
    expect((await api.addExercise('Zercher Squat', 'Legs')).id).toBe(10_000)
  })

  it('numbers the next lift after your highest, and keeps it after a reopen', async () => {
    await set('exercises', [custom(10_000, 'A'), custom(10_007, 'B'), custom(10_003, 'C')])
    const added = await api.addExercise('  Sissy Squat  ', 'Legs')
    expect(added).toEqual({ id: 10_008, name: 'Sissy Squat', muscleGroup: 'Legs', isCustom: true })
    await reopen()
    expect(get('exercises').map((e) => e.id)).toEqual([10_000, 10_007, 10_003, 10_008])
  })

  it('never reuses the ID of a lift of yours saved without its isCustom flag (an older file)', async () => {
    await set('exercises', [{ id: 10_000, name: 'Old Lift', muscleGroup: 'Legs' } as Exercise])
    const added = await api.addExercise('New Lift', 'Legs')
    expect(added.id).not.toBe(10_000)
    expect(new Set((await api.getExercises()).map((e) => e.id)).size).toBe(builtInExercises.length + 2)
  })

  it('turns away a name already taken by a built-in or by yours, ignoring case and accents, and saves nothing', async () => {
    await set('exercises', [custom(10_000, 'Café Curl')])
    await expect(api.addExercise(' bench press (barbell) ', 'Chest')).rejects.toThrow("There's already an exercise called bench press (barbell).")
    await expect(api.addExercise('CAFE CURL', 'Arms')).rejects.toThrow('already an exercise')
    expect(get('exercises')).toHaveLength(1)
  })
})

describe('workouts', () => {
  const input = (over: Partial<WorkoutInput> = {}): WorkoutInput => ({ name: 'Push', startedAt: '2026-12-13T10:00:00Z', finishedAt: '2026-12-13T11:00:00Z', sets: [{ exerciseId: 1, weight: 135, reps: 8 }], ...over })

  it('saves a new workout as yours, its name trimmed or "Workout" when blank', async () => {
    expect(await api.saveWorkout('a', input({ name: '  Leg Day ' }))).toMatchObject({ id: 'a', name: 'Leg Day', source: 'forge' })
    expect((await api.saveWorkout('b', input({ name: '   ' }))).name).toBe('Workout')
    await reopen()
    expect(get('workouts').map((w) => [w.id, w.name])).toEqual([['a', 'Leg Day'], ['b', 'Workout']])
  })

  it('replaces a workout in its place, not as a second copy', async () => {
    await api.saveWorkout('a', input())
    await api.saveWorkout('b', input())
    await api.saveWorkout('a', input({ sets: [] }))
    expect(get('workouts').map((w) => [w.id, w.sets.length])).toEqual([['a', 0], ['b', 1]])
  })

  // Regression: its day came from the zone the phone is in now, so once you landed an evening workout was on the next day,
  // the day you did it showed as missed, and your streaks changed.
  it('stays on the day it was done when you travel, also when you edit it there', async () => {
    const zone = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone // put back by name, as in health.test.ts
    const day = () => workoutDay(get('workouts')[0])
    const late = input({ startedAt: '2026-12-15T02:30:00.000Z', finishedAt: '2026-12-15T03:15:00.000Z' })
    try {
      process.env.TZ = 'America/New_York'
      await api.saveWorkout('a', late) // Monday, 9:30 PM
      process.env.TZ = 'Europe/London'
      expect(day()).toBe('2026-12-14')
      await api.saveWorkout('a', { ...late, name: 'Edited' })
      expect(day()).toBe('2026-12-14')
      await api.saveWorkout('a', { ...late, startedAt: '2026-12-15T02:45:00.000Z' }) // another time, by the clock in London
      expect(day()).toBe('2026-12-15')
    } finally {
      process.env.TZ = zone
    }
  })

  it("keeps a Watch workout's own numbers when it's saved again from Apple Health", async () => {
    const watch = input({ source: 'health', activity: 'running', activeCalories: 300, avgHeartRate: 140, maxHeartRate: 170, heartRate: [{ s: 0, bpm: 100 }] })
    await api.saveWorkout('hk-1', watch)
    const again = await api.saveWorkout('hk-1', { ...watch, activeCalories: 320 })
    expect(again).toMatchObject({ source: 'health', activity: 'running', activeCalories: 320 })
  })

  it("keeps a Watch workout from Apple Health when you rename it in Forge", async () => {
    await api.saveWorkout('hk-1', input({ source: 'health', activeCalories: 300 }))
    expect(await api.saveWorkout('hk-1', input({ name: 'Morning Run' }))).toMatchObject({ name: 'Morning Run', source: 'health', activeCalories: 300 })
  })

  it("gives a workout moved from the old server (no source, nulls) Forge's source when you edit it", async () => {
    const old = { id: 'old', name: 'Pull', startedAt: '2026-10-17T17:00:00', finishedAt: '2026-10-17T18:00:00', sets: [], source: null, activeCalories: null } as unknown as Workout
    await set('workouts', [old])
    expect((await api.saveWorkout('old', input({ name: 'Pull A' }))).source).toBe('forge')
  })

  it('lists newest first, whatever the timestamp format it was saved in (old server: no Z, 7-digit fractions)', async () => {
    const at = (id: string, startedAt: string): Workout => ({ id, name: id, startedAt, finishedAt: startedAt, sets: [] })
    await set('workouts', [at('oct', '2026-10-17T17:00:00'), at('dec', '2026-12-13T10:00:00.000Z'), at('nov', '2026-11-02T08:15:30.1234567Z')])
    expect((await api.getWorkouts()).map((w) => w.id)).toEqual(['dec', 'nov', 'oct'])
  })

  it('adds Apple Health numbers to a workout you logged, and says so if it was deleted', async () => {
    await api.saveWorkout('a', input())
    const health = { activeCalories: 250, avgHeartRate: 120, maxHeartRate: 160, heartRate: [{ s: 30, bpm: 110 }] }
    expect(await api.saveWorkoutHealth('a', health)).toMatchObject({ id: 'a', name: 'Push', ...health })
    await api.deleteWorkout('a')
    await expect(api.saveWorkoutHealth('a', health)).rejects.toThrow("We couldn't find that")
    expect(get('workouts')).toEqual([])
  })

  it('deletes only the workout asked for', async () => {
    await api.saveWorkout('a', input())
    await api.saveWorkout('b', input())
    await api.deleteWorkout('a')
    await api.deleteWorkout('missing')
    await reopen()
    expect(get('workouts').map((w) => w.id)).toEqual(['b'])
  })
})

describe('profile and weekly plan', () => {
  it('starts with no goals, and saves them', async () => {
    expect(await api.getProfile()).toBeNull()
    const profile = { calorieGoal: 2200, proteinGoal: 160, carbsGoal: 220, fatGoal: 70 } as Parameters<typeof api.saveProfile>[0]
    await api.saveProfile(profile)
    await reopen()
    expect(await api.getProfile()).toEqual(profile)
  })

  it('lists planned days Sunday first, and keeps when a day was first planned', async () => {
    await api.savePlanDay(3, { name: ' Legs ', exercises: [] })
    await api.savePlanDay(1, { name: 'Push', exercises: [{ exerciseId: 1, sets: 3, reps: 8 }] })
    vi.setSystemTime(new Date('2026-12-20T09:00:00Z'))
    const renamed = await api.savePlanDay(3, { name: 'Leg Day', exercises: [] })
    expect(renamed).toEqual({ dayOfWeek: 3, name: 'Leg Day', exercises: [], createdAt: NOW.toISOString() })
    expect((await api.getPlan()).map((d) => [d.dayOfWeek, d.name])).toEqual([[1, 'Push'], [3, 'Leg Day']])
  })

  it('keeps a day made a rest day with the day it ended, but not one planned only that day', async () => {
    const push = { name: 'Push', exercises: [{ exerciseId: 1, sets: 3, reps: 8 }] }
    await api.savePlanDay(1, push)
    vi.setSystemTime(new Date('2026-12-20T09:00:00Z'))
    await api.makeRestDay(1)
    const ended = { dayOfWeek: 1, name: 'Push', createdAt: NOW.toISOString(), exercises: [], until: '2026-12-20' }
    expect(await api.getPlan()).toEqual([ended])

    // Planned again, it starts over; the weeks before keep the plan they had.
    const again = await api.savePlanDay(1, push)
    expect(await api.getPlan()).toEqual([ended, { dayOfWeek: 1, ...push, createdAt: '2026-12-20T09:00:00.000Z' }])
    expect(await api.savePlanDay(1, { ...push, name: 'Pull' })).toEqual({ ...again, name: 'Pull' })
    await api.makeRestDay(1)
    await reopen()
    expect(await api.getPlan()).toEqual([ended])
  })
})

describe('habits', () => {
  const walk: HabitInput = { name: ' Walk ', emoji: ' 🚶 ', dailyTarget: 1, days: 127, archived: false }

  it("adds a habit made now, trimmed, and keeps its check-offs and start when it's edited", async () => {
    const habit = await api.saveHabit('h', walk)
    expect(habit).toEqual({ id: 'h', name: 'Walk', emoji: '🚶', dailyTarget: 1, days: 127, archived: false, createdAt: NOW.toISOString(), checks: [] })
    await api.checkHabit('h', '2026-12-13', 1)
    vi.setSystemTime(new Date('2026-12-20T09:00:00Z'))
    const edited = await api.saveHabit('h', { ...walk, name: 'Long walk', archived: true })
    expect(edited).toMatchObject({ name: 'Long walk', archived: true, createdAt: NOW.toISOString(), checks: [{ date: '2026-12-13', count: 1 }] })
  })

  it("keeps the target and weekdays from before you change them, once a day", async () => {
    const latest = () => get('habits')[0]
    await api.saveHabit('h', walk)
    vi.setSystemTime(new Date('2026-12-20T09:00:00Z'))
    await api.saveHabit('h', { ...latest(), name: 'Stroll' }) // the whole habit, as its sheet saves it
    expect(latest().before).toBeUndefined()
    await api.saveHabit('h', { ...latest(), dailyTarget: 2 })
    await api.saveHabit('h', { ...latest(), dailyTarget: 3 }) // tried 2 first
    vi.setSystemTime(new Date('2026-12-22T09:00:00Z'))
    await api.saveHabit('h', { ...latest(), days: 62 })
    await reopen()
    expect(latest()).toMatchObject({ dailyTarget: 3, days: 62, before: [{ until: '2026-12-20', dailyTarget: 1, days: 127 }, { until: '2026-12-22', dailyTarget: 3, days: 127 }] })
  })

  it('records one count a day, in date order, and 0 clears the day', async () => {
    await api.saveHabit('water', { ...walk, name: 'Water', dailyTarget: 8 })
    await api.saveHabit('other', walk)
    await api.checkHabit('water', '2026-12-13', 3)
    await api.checkHabit('water', '2026-12-11', 8)
    await api.checkHabit('water', '2026-12-13', 5)
    expect(get('habits').find((h) => h.id === 'water')!.checks).toEqual([{ date: '2026-12-11', count: 8 }, { date: '2026-12-13', count: 5 }])
    await api.checkHabit('water', '2026-12-11', 0)
    await reopen()
    expect(get('habits').map((h) => [h.id, h.checks])).toEqual([['water', [{ date: '2026-12-13', count: 5 }]], ['other', []]])
  })

  it('lists habits in the order they were added, and deletes one', async () => {
    vi.setSystemTime(new Date('2026-12-14T00:00:00Z'))
    await api.saveHabit('second', walk)
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    await api.saveHabit('first', walk)
    expect((await api.getHabits()).map((h) => h.id)).toEqual(['first', 'second'])
    await api.deleteHabit('first')
    expect((await api.getHabits()).map((h) => h.id)).toEqual(['second'])
  })
})

describe('Time Out plans', () => {
  const plan = (id: string, name = id): TimeOutPlan => ({ id, name, goals: { unlockAfterWorkout: true, unlockAfterMeals: 0, unlockAfterWeighIn: false }, appCount: 0 })

  it('names a plan left blank "Time Out", replaces in place, and deletes', async () => {
    await set('timeoutPlans', [])
    expect((await api.saveTimeOutPlan(plan('a', '  '))).name).toBe('Time Out')
    await api.saveTimeOutPlan(plan('b'))
    await api.saveTimeOutPlan(plan('a', ' Social '))
    expect((await api.getTimeOutPlans()).map((p) => p.name)).toEqual(['Social', 'b'])
    await api.deleteTimeOutPlan('a')
    expect((await api.getTimeOutPlans()).map((p) => p.id)).toEqual(['b'])
  })
})

describe('weigh-ins, activity, and tested maxes', () => {
  it("keeps one weight a day, the latest, oldest first", async () => {
    await api.saveWeighIn('2026-12-13', 181)
    await api.saveWeighIn('2026-12-01', 185)
    await api.saveWeighIn('2026-12-13', 180.4)
    await reopen()
    expect(await api.getWeighIns()).toEqual([{ date: '2026-12-01', weight: 185 }, { date: '2026-12-13', weight: 180.4 }])
  })

  it('gives the days from one date to another, both included, oldest first', async () => {
    for (const [date, kcal] of [['2026-12-14', 1], ['2026-12-10', 2], ['2026-12-13', 3], ['2026-12-09', 4]] as const) await api.saveActivity(date, kcal)
    await api.saveActivity('2026-12-13', 450)
    expect(await api.getActivity('2026-12-10', '2026-12-13')).toEqual([{ date: '2026-12-10', kcal: 2 }, { date: '2026-12-13', kcal: 450 }])
  })

  it('lists maxes newest first, the last saved first on the same day, and deletes one', async () => {
    const max = (date: string) => ({ exerciseId: 1, date, weight: 225, reps: 3 })
    await api.saveMax('a', max('2026-12-01'))
    await api.saveMax('b', max('2026-12-13'))
    await api.saveMax('c', max('2026-12-13'))
    await api.saveMax('a', { ...max('2026-12-01'), weight: 235 })
    expect((await api.getMaxes()).map((m) => [m.id, m.weight])).toEqual([['c', 225], ['b', 225], ['a', 235]])
    await api.deleteMax('b')
    expect((await api.getMaxes()).map((m) => m.id)).toEqual(['c', 'a'])
  })
})

describe('food log', () => {
  const food = (over: Partial<FoodEntryInput> = {}): FoodEntryInput => ({
    date: '2026-12-13', meal: 'breakfast', name: 'Oats', serving: '1 cup', servings: 1, calories: 300, protein: 10, carbs: 50, fat: 5, source: 'search', ...over,
  })

  it("gives only that day's entries, in the order logged", async () => {
    await api.saveFoodEntry('late', food({ date: '2026-12-13', meal: 'dinner' }))
    await api.saveFoodEntry('other', food({ date: '2026-12-12' }))
    await api.saveFoodEntry('early', food({ date: '2026-12-13', meal: 'breakfast' }))
    expect((await api.getFoodLog('2026-12-13')).map((f) => f.id)).toEqual(['late', 'early'])
    expect(await api.getFoodLog('2026-12-14')).toEqual([])
  })

  it('totals calories and protein by servings, the first and last days included, and says which meals each day has', async () => {
    await api.saveFoodEntry('a', food({ date: '2026-12-01', servings: 1.5 }))
    await api.saveFoodEntry('e', food({ date: '2026-12-01', meal: 'dinner' }))
    await api.saveFoodEntry('f', food({ date: '2026-12-01', calories: 0, protein: 0 })) // breakfast again
    await api.saveFoodEntry('b', food({ date: '2026-12-07', calories: 0, protein: 0 }))
    await api.saveFoodEntry('c', food({ date: '2026-12-08' }))
    await api.saveFoodEntry('d', food({ date: '2026-11-30' }))
    expect(await api.getFoodDays('2026-12-01', '2026-12-07')).toEqual([
      { date: '2026-12-01', calories: 750, protein: 25, meals: ['breakfast', 'dinner'] },
      { date: '2026-12-07', calories: 0, protein: 0, meals: ['breakfast'] },
    ])
  })

  it('trims the name and gives a blank serving "1 serving" and a missing source "manual"', async () => {
    const saved = await api.saveFoodEntry('a', food({ name: ' Eggs ', serving: '  ', source: undefined as unknown as FoodEntryInput['source'] }))
    expect(saved).toMatchObject({ name: 'Eggs', serving: '1 serving', source: 'manual' })
  })

  it('keeps every entry, oldest day first, for export, and deletes one', async () => {
    await api.saveFoodEntry('b', food({ date: '2026-12-13' }))
    await api.saveFoodEntry('a', food({ date: '2026-12-01' }))
    await api.deleteFoodEntry('b')
    await reopen()
    expect((await api.getAllFoodLog()).map((f) => f.id)).toEqual(['a'])
  })

  it('lists the same food with another serving as its own recent food', async () => {
    await api.saveFoodEntry('a', food({ serving: '1 cup' }))
    await api.saveFoodEntry('b', food({ serving: '1/2 cup', meal: 'snack' }))
    await api.saveFoodEntry('c', food({ serving: '1 CUP', meal: 'snack' }))
    expect((await api.getRecentFoods()).map((f) => [f.serving, f.timesLogged])).toEqual([['1 CUP', { snack: 1, breakfast: 1 }], ['1/2 cup', { snack: 1 }]])
  })

  it('keeps two brands of a food apart', async () => {
    await api.saveFoodEntry('a', food({ name: 'Greek Yogurt', brand: 'Chobani', calories: 90 }))
    await api.saveFoodEntry('b', food({ name: 'Greek Yogurt', brand: 'FAGE', calories: 70 }))
    await api.saveFoodEntry('c', food({ name: 'Greek yogurt', brand: 'CHOBANI', calories: 90 }))
    await api.saveFoodEntry('d', food({ name: 'Greek Yogurt', calories: 100 })) // logged before Forge kept brands
    expect((await api.getRecentFoods()).map((f) => [f.brand, f.calories, f.timesLogged])).toEqual([[undefined, 100, { breakfast: 1 }], ['CHOBANI', 90, { breakfast: 2 }], ['FAGE', 70, { breakfast: 1 }]])
  })

  it('remembers up to 100 recent foods from the last 300 entries', async () => {
    const log = Array.from({ length: 400 }, (_, i) => ({ ...food({ name: `Food ${i % 150}` }), id: String(i) }))
    await set('foodLog', log)
    const recent = await api.getRecentFoods()
    expect(recent).toHaveLength(100)
    expect(recent[0].name).toBe('Food 99') // entry 399
    // Food 0 was logged at entries 0, 150, and 300: the first is older than the last 300.
    expect(recent.find((f) => f.name === 'Food 0')?.timesLogged).toEqual({ breakfast: 2 })
    // Foods 100 to 149 were logged since then too, but after the 100 newer ones.
    expect(recent.some((f) => f.name === 'Food 149')).toBe(false)
  })
})

describe('saved meals and routines', () => {
  it('lists saved meals by name, trimmed, and deletes one', async () => {
    await api.saveSavedMeal('b', { name: ' usual lunch ', items: [] })
    await api.saveSavedMeal('a', { name: 'Big Breakfast', items: [] })
    expect((await api.getSavedMeals()).map((m) => m.name)).toEqual(['Big Breakfast', 'usual lunch'])
    await api.deleteSavedMeal('a')
    expect((await api.getSavedMeals()).map((m) => m.id)).toEqual(['b'])
  })

  it('lists routines by name, replaces in place, and deletes one', async () => {
    await api.saveRoutine('p', { name: 'Push A', sets: [] })
    await api.saveRoutine('l', { name: 'legs', sets: [] })
    await api.saveRoutine('p', { name: ' Push B ', sets: [{ exerciseId: 1, weight: 135, reps: 5 }] })
    expect((await api.getRoutines()).map((r) => [r.name, r.sets.length])).toEqual([['legs', 0], ['Push B', 1]])
    await api.deleteRoutine('l')
    await reopen()
    expect((await api.getRoutines()).map((r) => r.id)).toEqual(['p'])
  })
})
