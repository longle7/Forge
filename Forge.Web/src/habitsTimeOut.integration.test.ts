import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { emptyDraft, toWorkout } from './draft'
import { completion, habitStreak, today as habitsToday } from './habits'
import { at, disk, putFile, savedFile, wipePhone } from './phone.testutil'
import { openStore } from './store'
import { isUnlocked, planSummary, todaySoFar, unlockGoals } from './timeout'

// Habits and Time Out plans from what's saved to the goals that unlock apps, through the phone's real store (only
// the Filesystem plugin is in memory).
vi.mock('@capacitor/core', async (real) => (await import('./phone.testutil')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./phone.testutil'))

const TODAY = '2026-12-17' // a Thursday
const WEEKDAYS = 0b0111110

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-14', 8))) // the Monday the habit is made
  wipePhone()
  await openStore()
})
afterEach(() => vi.useRealTimers())

describe('a habit', () => {
  it('counts check-offs toward its target, skips days it is not for, and keeps them through an edit', async () => {
    await api.saveHabit('water', { name: ' Water ', emoji: '💧', dailyTarget: 8, days: WEEKDAYS, archived: false })
    vi.setSystemTime(new Date(at(TODAY, 20)))
    for (const [day, count] of [['2026-12-14', 8], ['2026-12-15', 9], ['2026-12-16', 5], [TODAY, 8]] as const) await api.checkHabit('water', day, count)
    await openStore()
    let [water] = await api.getHabits()
    expect(water.name).toBe('Water')
    expect(habitStreak(water, TODAY)).toBe(1) // Wednesday's 5 of 8 broke it
    expect(completion(water, '2026-12-14', TODAY)).toEqual({ done: 3, scheduled: 4 })

    await api.checkHabit('water', '2026-12-16', 8)
    await api.saveHabit('water', { name: 'Water', emoji: '💧', dailyTarget: 8, days: WEEKDAYS, archived: false }) // edited
    ;[water] = await api.getHabits()
    expect(water.checks.map((c) => c.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', TODAY])
    expect(habitStreak(water, TODAY)).toBe(4)

    // The weekend isn't scheduled, so it doesn't break the streak; Monday isn't missed until it's over.
    await api.checkHabit('water', '2026-12-18', 8)
    expect(habitStreak((await api.getHabits())[0], '2026-12-21')).toBe(5)

    await api.checkHabit('water', TODAY, 0) // cleared
    ;[water] = await api.getHabits()
    expect(water.checks.map((c) => c.date)).not.toContain(TODAY)
    expect(habitStreak(water, '2026-12-18')).toBe(1)
  })

  it('is due only on its days, from the day it was made, until archived or deleted', async () => {
    await api.saveHabit('read', { name: 'Read', emoji: '📖', dailyTarget: 1, days: WEEKDAYS, archived: false })
    expect(habitsToday(await api.getHabits(), '2026-12-13').due).toEqual([]) // the day before it was made
    expect(habitsToday(await api.getHabits(), '2026-12-19').due).toEqual([]) // Saturday
    expect(habitsToday(await api.getHabits(), TODAY).due.map((h) => h.id)).toEqual(['read'])

    await api.saveHabit('read', { name: 'Read', emoji: '📖', dailyTarget: 1, days: WEEKDAYS, archived: true })
    expect(habitsToday(await api.getHabits(), TODAY).due).toEqual([])
    await api.deleteHabit('read')
    expect(savedFile('habits')).toEqual([])
  })
})

describe('Time Out plans', () => {
  const rules: api.UnlockRules = { unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: true, unlockAfterHabits: true }

  async function goals(plan: api.TimeOutPlan) {
    const [planDays, workouts, food, weighIns, habits] = await Promise.all([api.getPlan(), api.getWorkouts(), api.getFoodLog(TODAY), api.getWeighIns(), api.getHabits()])
    return unlockGoals(plan.goals, todaySoFar({ plan: planDays, workouts, food, weighIns, habits }, TODAY))
  }

  it('unlocks once the day’s workout, meals, weigh-in and habits are done', async () => {
    await api.saveHabit('read', { name: 'Read', emoji: '📖', dailyTarget: 1, days: WEEKDAYS, archived: false })
    await api.savePlanDay(4, { name: 'Leg Day', exercises: [] })
    vi.setSystemTime(new Date(at(TODAY, 7)))
    const plan = await api.saveTimeOutPlan({ id: 'social', name: '  ', goals: rules, dailyLimitMinutes: 90, appCount: 3 })
    expect(plan.name).toBe('Time Out')

    let now = await goals(plan)
    expect(now.map((g) => [g.label, g.met])).toEqual([
      ['Finish Leg Day', false],
      ['Log 2 meals (0 of 2)', false],
      ['Weigh in', false],
      ["Finish today's habits (0 of 1)", false],
    ])
    expect(planSummary(plan, now)).toBe('Locked · 3 chosen · Limit 1h 30m a day')

    const food = { date: TODAY, name: 'Eggs', serving: '2', servings: 1, calories: 140, protein: 12, carbs: 0, fat: 10, source: 'manual' } as const
    await api.saveFoodEntry('a', { ...food, meal: 'breakfast' })
    await api.saveFoodEntry('b', { ...food, meal: 'breakfast' }) // the same meal again: still one
    expect((await goals(plan))[1]).toMatchObject({ label: 'Log 2 meals (1 of 2)', met: false })
    await api.saveFoodEntry('c', { ...food, meal: 'lunch' })
    await api.saveWeighIn(TODAY, 181.4)
    await api.checkHabit('read', TODAY, 1)
    const draft = { ...emptyDraft(new Date(at(TODAY, 17))), exercises: [{ exerciseId: 14, sets: [{ weight: '225', reps: '5', done: true }] }] }
    await api.saveWorkout(draft.id, toWorkout(draft, at(TODAY, 18)))

    now = await goals(plan)
    expect(now.every((g) => g.met)).toBe(true)
    expect(isUnlocked(now)).toBe(true)
    expect(planSummary(plan, now)).toBe('Goals done · 3 chosen · Limit 1h 30m a day')
  })

  it('counts a rest day in the weekly plan as the workout done', async () => {
    await api.savePlanDay(1, { name: 'Push', exercises: [] })
    const plan = await api.saveTimeOutPlan({ id: 'p', name: 'Games', goals: { ...rules, unlockAfterMeals: 0, unlockAfterWeighIn: false, unlockAfterHabits: false }, appCount: 1 })
    expect((await goals(plan)).map((g) => [g.label, g.met])).toEqual([['Rest day: no workout needed', true]])
  })

  it('allows up to 10 plans, and editing one when at the limit', async () => {
    for (let i = 0; i < 10; i++) await api.saveTimeOutPlan({ id: `p${i}`, name: `Plan ${i}`, goals: rules, appCount: 0 })
    await expect(api.saveTimeOutPlan({ id: 'p10', name: 'One more', goals: rules, appCount: 0 })).rejects.toThrow('You can have up to 10 plans.')
    await api.saveTimeOutPlan({ id: 'p3', name: 'Renamed', goals: rules, appCount: 2 })
    await api.deleteTimeOutPlan('p0')
    await openStore()
    expect((await api.getTimeOutPlans()).map((p) => p.name)).toEqual(['Plan 1', 'Plan 2', 'Renamed', 'Plan 4', 'Plan 5', 'Plan 6', 'Plan 7', 'Plan 8', 'Plan 9'])
  })

  it('makes the first plan from the goals an older Forge kept in the profile, until plans are saved', async () => {
    putFile('profile', {
      sex: 'female', birthYear: 1994, heightIn: 64, startWeight: 150, activity: 'active', goal: 'maintain', pace: 0,
      calorieGoal: 2000, proteinGoal: 120, carbsGoal: 230, fatGoal: 67, unlockAfterWorkout: false, unlockAfterMeals: 3, unlockAfterWeighIn: true,
    })
    await openStore()
    expect(await api.getTimeOutPlans()).toEqual([
      { id: 'time-out', name: 'Time Out', goals: { unlockAfterWorkout: false, unlockAfterMeals: 3, unlockAfterWeighIn: true, unlockAfterHabits: false }, appCount: 0 },
    ])
    expect(disk.has('forge/timeoutPlans.json')).toBe(false) // worked out, not saved

    // Deleting it saves an empty list, which stays empty: it isn't made again from the profile.
    await api.deleteTimeOutPlan('time-out')
    await openStore()
    expect(await api.getTimeOutPlans()).toEqual([])
  })
})
