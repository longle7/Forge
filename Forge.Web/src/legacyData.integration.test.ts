import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { achievementStats, badgesNewestFirst, weeklyStreak } from './achievements'
import * as api from './api'
import { editDraft, repeatDraft, routineDraft, saveDraft, loadDraft, toWorkout } from './draft'
import { workoutDay } from './dates'
import { completion, habitStreak } from './habits'
import { bigThree } from './maxes'
import { calorieAdherence, dayBudget, dayGoals, exerciseCalories, microTotals, totals } from './nutrition'
import { at, putFile, wipePhone } from './phone.testutil'
import { muscleSets, streak, strengthSeries, topLifts, weekStatuses } from './progress'
import { openStore } from './store'
import { todaySoFar, unlockGoals } from './timeout'
import { filterWorkouts, groupSets, personalRecords, recentSessions, suggestWeight, workoutTotals } from './workouts'

// Data as older versions left it on phones: the move off the Forge server saved its JSON as it came (.NET times with
// 7-digit fractions, nulls for every unset field, a Watch workout with no sets), and earlier phone versions saved entries
// without fields added since. All of it must still open and work out without crashing.
vi.mock('@capacitor/core', async (real) => (await import('./phone.testutil')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./phone.testutil'))

const TODAY = '2026-12-17' // a Thursday
/** A time as the server sent it: UTC, with .NET's 7-digit fraction. */
const server = (day: string, hour = 10) => at(day, hour).replace('.000Z', '.1234567Z')
const set = (exerciseId: number, weight: number, reps: number, extra: Partial<api.WorkoutSet> = {}) => ({ exerciseId, weight, reps, distance: null, durationSeconds: null, kind: null, superset: null, ...extra })
const MINE = 412 // a lift added on the server, before IDs started at 10,000

const serverWorkouts = [
  {
    id: '6f1c2b1e-0d1a-4c55-9a51-1f7f3c1d2a01', name: 'Push', startedAt: server('2026-12-07'), finishedAt: server('2026-12-07', 11),
    sets: [set(1, 95, 10, { kind: 'warmup' }), set(1, 185, 5), set(1, 185, 5), set(MINE, 40, 12, { superset: 1 }), set(25, 20, 12, { superset: 1 })],
    source: 'forge', activity: null, activeCalories: null, avgHeartRate: null, maxHeartRate: null, heartRate: [],
  },
  {
    id: '6f1c2b1e-0d1a-4c55-9a51-1f7f3c1d2a02', name: 'Legs', startedAt: server('2026-12-10'), finishedAt: server('2026-12-10', 11),
    sets: [set(14, 225, 5), set(14, 235, 3, { kind: 'failure' }), set(7, 315, 1)],
    source: 'forge', activity: null, activeCalories: 412.5, avgHeartRate: 121, maxHeartRate: 160, heartRate: [{ s: 0, bpm: 90 }, { s: 30, bpm: 110 }],
  },
  // A Watch run from Apple Health: no sets.
  {
    id: 'B1C2D3E4-5F60-4711-8899-AABBCCDDEEFF', name: 'Running', startedAt: server('2026-12-14', 7), finishedAt: server('2026-12-14', 8),
    sets: [], source: 'health', activity: 'running', activeCalories: 520, avgHeartRate: 150, maxHeartRate: 178, heartRate: [],
  },
  // From the phone's first local version: no source, set kinds, supersets or cardio fields at all.
  { id: 'local-1', name: 'Push', startedAt: at('2026-12-14', 17), finishedAt: at('2026-12-14', 18), sets: [{ exerciseId: 1, weight: 190, reps: 5 }, { exerciseId: 36, weight: 0, reps: 0, distance: 1.5, durationSeconds: 780 }] },
]

const serverProfile = {
  sex: 'male', birthYear: 1988, heightIn: 71.5, startWeight: 192.4, activity: 'light', goal: 'lose', pace: 0.5,
  calorieGoal: 2300, proteinGoal: 173, carbsGoal: 240, fatGoal: 77, unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: false,
  // From before habits in Time Out, rest-day calories, a goal weight and micros: none of those fields.
}

function oldPhone() {
  putFile('exercises', [{ id: MINE, name: 'Landmine Press', muscleGroup: 'Shoulders', isCustom: true }])
  putFile('workouts', serverWorkouts)
  putFile('profile', serverProfile)
  putFile('plan', [1, 4].map((dayOfWeek) => ({ dayOfWeek, name: dayOfWeek === 1 ? 'Push' : 'Legs', createdAt: server('2026-11-30', 9), exercises: [{ exerciseId: 1, sets: 3, reps: 5 }] })))
  putFile('habits', [{ id: 'a7b0f0b2-1111-4222-8333-944445555666', name: 'Stretch', emoji: '🧘', dailyTarget: 1, days: 127, archived: false, createdAt: server('2026-12-01', 6), checks: [{ date: '2026-12-15', count: 1 }, { date: '2026-12-16', count: 1 }] }])
  putFile('weighIns', [{ date: '2026-12-01', weight: 192.4 }, { date: '2026-12-15', weight: 190.8 }])
  putFile('activity', [{ date: '2026-12-14', kcal: 780 }])
  putFile('maxes', [{ id: 'c0ffee00-0000-4000-8000-000000000001', exerciseId: 1, date: '2026-11-20', weight: 205, reps: 1 }])
  putFile('foodLog', [
    // The server's: every micro null when unknown.
    { id: 'f1', date: '2026-12-16', meal: 'breakfast', name: 'Greek yogurt', serving: '170 g', servings: 1.5, calories: 100, protein: 17, carbs: 6, fat: 0.7, source: 'search', fiber: null, sugar: 4, sodium: 60 },
    { id: 'f2', date: '2026-12-16', meal: 'dinner', name: 'Pasta', serving: '1 serving', servings: 1, calories: 650, protein: 24, carbs: 90, fat: 18, source: 'manual', fiber: null, sugar: null, sodium: null },
    // An older entry: no micros at all.
    { id: 'f3', date: TODAY, meal: 'lunch', name: 'Burrito', serving: '1', servings: 1, calories: 900, protein: 40, carbs: 100, fat: 35, source: 'photo' },
  ])
  putFile('savedMeals', [{ id: 'm1', name: 'Usual breakfast', items: [{ name: 'Greek yogurt', serving: '170 g', servings: 1, calories: 100, protein: 17, carbs: 6, fat: 0.7, fiber: null, sugar: 4, sodium: 60 }] }])
  putFile('routines', [{ id: 'r1', name: 'Push', sets: serverWorkouts[0].sets }])
  // No timeoutPlans file: plans came later.
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at(TODAY, 18)))
  wipePhone()
  oldPhone()
  await openStore()
})
afterEach(() => vi.useRealTimers())

describe('data from the server and older versions', () => {
  it('works out workouts, records, badges, streaks and progress', async () => {
    const workouts = await api.getWorkouts()
    expect(workouts.map((w) => w.id)).toEqual(['local-1', 'B1C2D3E4-5F60-4711-8899-AABBCCDDEEFF', '6f1c2b1e-0d1a-4c55-9a51-1f7f3c1d2a02', '6f1c2b1e-0d1a-4c55-9a51-1f7f3c1d2a01'])
    const plan = await api.getPlan()

    const prs = personalRecords(workouts)
    expect([...prs.get('local-1')!].map((s) => s.weight)).toEqual([190])
    expect(achievementStats(workouts, plan)).toMatchObject({ workouts: 4, prs: 1, longestStreak: 1 })
    expect(badgesNewestFirst(workouts, plan).map((b) => b.id)).toEqual(['deadlift-315', 'squat-225', 'bench-135', 'workouts-1'])
    expect(weeklyStreak(workouts, plan, TODAY)).toBe(1) // this week has one day so far, of 2
    expect(streak(plan, workouts, TODAY)).toBe(3) // the 7th, 10th and 14th; today isn't missed yet
    expect(weekStatuses(plan, workouts, TODAY, 1)[0][0].workoutIds).toEqual(['B1C2D3E4-5F60-4711-8899-AABBCCDDEEFF', 'local-1'])

    expect(topLifts(workouts)).toEqual([1, 14, 7])
    expect(strengthSeries(workouts, 1, '2026-12-01').map((p) => p.day)).toEqual(['2026-12-07', '2026-12-14'])
    expect(muscleSets(workouts, await api.getExercises(), '2026-12-07', '2026-12-13')).toEqual(
      expect.arrayContaining([{ group: 'Shoulders', weeklySets: 2 }, { group: 'Legs', weeklySets: 2 }, { group: 'Back', weeklySets: 1 }]),
    )
    // Squat 225×5, bench 190×5 (over the 205 tested single), deadlift 315×1.
    expect(bigThree(workouts, await api.getMaxes()).lifts.map((l) => Math.round(l.value!))).toEqual([263, 222, 315])

    expect(filterWorkouts(workouts, 'watch').map((w) => w.name)).toEqual(['Running'])
    expect(workoutTotals(workouts[1])).toBe('520 kcal · 150 bpm avg')
    expect(workoutTotals(workouts[0])).toContain('1.5 mi')
  })

  it('opens, repeats and edits an old workout, and starts an old routine', async () => {
    const workouts = await api.getWorkouts()
    const push = workouts.at(-1)!
    expect(groupSets(push.sets).map((g) => g.exerciseId)).toEqual([1, MINE, 25])

    const edit = editDraft(push)
    const saved = await api.saveWorkout(edit.id, toWorkout(edit, edit.finishedAt!))
    // The same sets: null and missing kinds and supersets both read as none.
    expect(saved.sets.map((s) => [s.exerciseId, s.weight, s.reps, s.kind ?? null, s.superset ?? null])).toEqual(push.sets.map((s) => [s.exerciseId, s.weight, s.reps, s.kind, s.superset]))

    const health = editDraft(workouts[1])
    expect(health.exercises).toEqual([])
    const watch = await api.saveWorkout(health.id, { ...toWorkout(health, health.finishedAt!), source: 'health', activity: 'running', activeCalories: 520, avgHeartRate: 150, maxHeartRate: 178, heartRate: [] })
    expect(watch.source).toBe('health')

    const local = repeatDraft(workouts[0], workouts)
    expect(local.exercises.map((e) => e.sets[0])).toEqual([{ weight: '190', reps: '5', kind: undefined, done: false }, { weight: '', reps: '', distance: '1.5', time: '13:00', done: false }])
    const routine = routineDraft((await api.getRoutines())[0], workouts)
    expect(routine.exercises.map((e) => [e.exerciseId, e.superset, e.sets.length])).toEqual([[1, undefined, 3], [MINE, 1, 1], [25, 1, 1]])

    const suggestion = suggestWeight({ history: recentSessions(workouts, 1, 3), today: [], index: 0, sets: [{ reps: '5' }], legs: false })
    expect(suggestion).toMatchObject({ weight: 195, reps: 5 })
  })

  it('finishes a workout in progress saved before set kinds and cardio fields', async () => {
    saveDraft({ id: 'd', name: 'Evening Workout', startedAt: at(TODAY, 17), exercises: [{ exerciseId: 1, sets: [{ weight: '195', reps: '5', done: true }, { weight: '', reps: '', done: false }] }] } as never)
    const draft = loadDraft()!
    expect(toWorkout(draft, at(TODAY, 18)).sets).toEqual([{ exerciseId: 1, weight: 195, reps: 5, kind: undefined, superset: undefined }])
  })

  it('works out food, goals and calories left without the newer profile fields', async () => {
    const profile = (await api.getProfile())!
    expect(dayGoals(profile, true)).toEqual({ calories: 2300, protein: 173, carbs: 240, fat: 77 }) // no rest-day change set
    const yesterday = await api.getFoodLog('2026-12-16')
    expect(totals(yesterday).calories).toBe(800)
    expect(microTotals(yesterday)).toEqual({ fiber: 0, sugar: 6, sodium: 90, unknown: 1 })
    expect(microTotals(await api.getFoodLog(TODAY))).toMatchObject({ unknown: 1 })
    expect((await api.getRecentFoods()).map((f) => f.name)).toEqual(['Burrito', 'Pasta', 'Greek yogurt'])

    const workouts = await api.getWorkouts()
    const names = new Map((await api.getExercises()).map((e) => [e.id, e.name]))
    expect(workouts.map((w) => exerciseCalories(w, 190.8, names)).every(Number.isFinite)).toBe(true)
    const budget = dayBudget({ profile, restDay: false, weightLb: 190.8, year: 2026, activeKcal: (await api.getActivity('2026-12-14', '2026-12-14'))[0].kcal, workoutEstimate: 0 })
    expect(budget).toMatchObject({ exercise: 780, label: 'Active' })
    expect(Number.isFinite(budget.goal)).toBe(true)
    expect(calorieAdherence(await api.getFoodDays('2026-12-01', TODAY), profile, await api.getPlan(), TODAY)).toMatchObject({ logged: 1 })

    const [meal] = await api.getSavedMeals()
    for (const item of meal.items) await api.saveFoodEntry(api.randomId(), { ...item, date: TODAY, meal: 'breakfast', source: 'manual' })
    expect(totals(await api.getFoodLog(TODAY)).calories).toBe(1000)
  })

  it('makes a Time Out plan from the old profile goals, and works out habits', async () => {
    const plans = await api.getTimeOutPlans()
    expect(plans).toEqual([{ id: 'time-out', name: 'Time Out', goals: { unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: false, unlockAfterHabits: false }, appCount: 0 }])
    const [plan, workouts, food, weighIns, habits] = await Promise.all([api.getPlan(), api.getWorkouts(), api.getFoodLog(TODAY), api.getWeighIns(), api.getHabits()])
    expect(unlockGoals(plans[0].goals, todaySoFar({ plan, workouts, food, weighIns, habits }, TODAY)).map((g) => [g.label, g.met])).toEqual([
      ['Finish Legs', false],
      ['Log 2 meals (1 of 2)', false],
    ])

    expect(habitStreak(habits[0], TODAY)).toBe(2)
    expect(completion(habits[0], '2026-12-14', TODAY)).toEqual({ done: 2, scheduled: 3 })
  })

  // The server sent every time as UTC with a Z (DateTime.SpecifyKind(…, Utc) in each response since its first
  // version), so a late-evening workout stays on its own local day, wherever the phone is.
  it('puts a late-evening server workout on the day it was done', async () => {
    const late = { ...serverWorkouts[0], id: 'late', startedAt: server('2026-12-12', 23).replace(':00:00.', ':30:00.'), finishedAt: server('2026-12-12', 23) }
    expect(late.startedAt).toMatch(/\.\d{7}Z$/)
    putFile('workouts', [late])
    await openStore()
    const [workout] = await api.getWorkouts()
    expect(workoutDay(workout)).toBe('2026-12-12')
    expect(weekStatuses([], [workout], TODAY, 1, '2026-12-13')[0][5]).toMatchObject({ day: '2026-12-12', status: 'done' })
  })

  it('adds a lift after the server’s own, clear of them', async () => {
    expect((await api.addExercise('Zercher Squat', 'Legs')).id).toBe(10_000)
    expect((await api.getExercises()).find((e) => e.id === MINE)?.name).toBe('Landmine Press')
  })
})
