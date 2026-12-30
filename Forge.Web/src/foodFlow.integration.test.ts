import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { addDays, workoutDay } from './dates'
import { emptyDraft, toWorkout } from './draft'
import { adaptiveCalories, calorieAdherence, dayBudget, dayGoals, exerciseCalories, microTotals, mostLogged, remaining, timesLogged, totals, weightOn } from './nutrition'
import { at, savedFile, wipePhone } from './phone.testutil'
import { isRestDay } from './plan'
import { openStore } from './store'

// Food from logging to the numbers on the Calories page, through the phone's real store (only the Filesystem plugin
// is in memory).
vi.mock('@capacitor/core', async (real) => (await import('./phone.testutil')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./phone.testutil'))

const TODAY = '2026-12-17' // a Thursday
const YESTERDAY = addDays(TODAY, -1)

const profile: api.Profile = {
  sex: 'male', birthYear: 1990, heightIn: 70, startWeight: 180, activity: 'light', goal: 'lose', pace: 1,
  calorieGoal: 2200, proteinGoal: 160, carbsGoal: 220, fatGoal: 70, restDayCalorieAdjust: -200,
  unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false,
}
const oats = { meal: 'breakfast', name: 'Oats', serving: '1 cup (80 g)', servings: 1, calories: 300, protein: 10, carbs: 54, fat: 5, fiber: 8, sugar: 1, sodium: 5, source: 'search' } as const
const chicken = { meal: 'lunch', name: 'Chicken breast', serving: '100 g', servings: 2, calories: 165, protein: 31, carbs: 0, fat: 3.6, source: 'search' } as const
const log = (id: string, food: Omit<api.FoodEntryInput, 'date'>, date = TODAY) => api.saveFoodEntry(id, { ...food, date })

/** The Calories page's sum for a day: goal − food + exercise. */
async function caloriesLeft(day: string) {
  const [food, workouts, weighIns, plan, exercises, activity] = await Promise.all([api.getFoodLog(day), api.getWorkouts(), api.getWeighIns(), api.getPlan(), api.getExercises(), api.getActivity(day, day)])
  const names = new Map(exercises.map((e) => [e.id, e.name]))
  const weight = weightOn(weighIns, day, profile.startWeight)
  const estimate = workouts.filter((w) => workoutDay(w) === day).reduce((sum, w) => sum + exerciseCalories(w, weight, names), 0)
  const budget = dayBudget({ profile: (await api.getProfile())!, restDay: isRestDay(plan, day), weightLb: weight, year: 2026, activeKcal: activity[0]?.kcal, workoutEstimate: estimate })
  return { ...budget, food: totals(food).calories, left: remaining(budget.goal, totals(food).calories, budget.exercise) }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at(TODAY, 19)))
  wipePhone()
  await openStore()
  await api.saveProfile(profile)
  await api.savePlanDay(1, { name: 'Upper', exercises: [] })
  await api.savePlanDay(4, { name: 'Lower', exercises: [] })
})
afterEach(() => vi.useRealTimers())

describe('a day of food', () => {
  it('totals entries, follows an edit to servings and a delete, and says what is left', async () => {
    await log('oats', oats)
    await log('chicken', chicken)
    expect(totals(await api.getFoodLog(TODAY))).toEqual({ calories: 630, protein: 72, carbs: 54, fat: expect.closeTo(12.2) })
    expect(await caloriesLeft(TODAY)).toMatchObject({ goal: 2200, exercise: 0, left: 1570, label: 'Exercise' })

    await log('chicken', { ...chicken, servings: 1.5 }) // edited: replaced in place, not added
    await openStore()
    expect((await api.getFoodLog(TODAY)).map((f) => [f.id, f.servings])).toEqual([['oats', 1], ['chicken', 1.5]])
    // 547.5 eaten shows as 548, and the sum on screen adds up with it.
    expect(await caloriesLeft(TODAY)).toMatchObject({ food: 547.5, left: 2200 - 548 })

    await api.deleteFoodEntry('oats')
    expect(await api.getFoodDays(addDays(TODAY, -7), TODAY)).toEqual([{ date: TODAY, calories: 247.5, protein: 46.5, meals: ['lunch'] }])
    await api.deleteFoodEntry('chicken')
    expect(await api.getFoodDays(addDays(TODAY, -7), TODAY)).toEqual([])
    expect(savedFile('foodLog')).toEqual([])
  })

  it('adds a workout back as exercise, or the Watch’s active calories in place of the daily activity in the goal', async () => {
    await log('oats', oats)
    const draft = { ...emptyDraft(new Date(at(TODAY, 7))), exercises: [{ exerciseId: 1, sets: [{ weight: '135', reps: '8', done: true }] }] }
    await api.saveWorkout(draft.id, toWorkout(draft, at(TODAY, 8)))
    // An hour of lifting at 180 lb: MET 3.5 × 81.6 kg × 1 h.
    expect(await caloriesLeft(TODAY)).toMatchObject({ goal: 2200, exercise: 286, left: 2200 - 300 + 286 })

    await api.saveActivity(TODAY, 450)
    // The goal leaves out the light activity it was set with (resting 1,753 × 0.275 ≈ 482), as the Watch counts it.
    expect(await caloriesLeft(TODAY)).toMatchObject({ goal: 1720, exercise: 450, label: 'Active', left: 1720 - 300 + 450 })
  })

  it('takes rest-day calories off carbs on a day the plan has no workout', async () => {
    const friday = addDays(TODAY, 1)
    expect(isRestDay(await api.getPlan(), friday)).toBe(true)
    expect(dayGoals(profile, true)).toEqual({ calories: 2000, protein: 160, carbs: 170, fat: 70 })
    expect(await caloriesLeft(friday)).toMatchObject({ goal: 2000, left: 2000 })
  })

  it('totals fiber, sugar and sodium, counting the entries that did not say', async () => {
    await log('oats', { ...oats, servings: 2 })
    await log('chicken', chicken) // no micros known
    expect(microTotals(await api.getFoodLog(TODAY))).toEqual({ fiber: 16, sugar: 2, sodium: 10, unknown: 1 })
  })
})

describe('saved meals', () => {
  it('saves a day’s foods as a meal, logs it again on another day, and deleting it leaves the entries', async () => {
    await log('oats', oats)
    await log('coffee', { meal: 'breakfast', name: 'Latte', serving: '16 oz', servings: 1, calories: 190, protein: 13, carbs: 18, fat: 7, source: 'manual' })
    const foods = await api.getFoodLog(TODAY)
    const items = foods.map(({ name, serving, servings, calories, protein, carbs, fat, fiber, sugar, sodium }) => ({ name, serving, servings, calories, protein, carbs, fat, fiber, sugar, sodium }))
    const meal = await api.saveSavedMeal('usual', { name: ' Usual breakfast ', items })
    expect(meal.name).toBe('Usual breakfast')

    await openStore()
    const [saved] = await api.getSavedMeals()
    for (const item of saved.items) await api.saveFoodEntry(api.randomId(), { ...item, date: YESTERDAY, meal: 'breakfast', source: 'manual' })
    expect(totals(await api.getFoodLog(YESTERDAY))).toEqual(totals(foods))
    expect(microTotals(await api.getFoodLog(YESTERDAY))).toEqual(microTotals(foods))

    await api.deleteSavedMeal('usual')
    expect(await api.getSavedMeals()).toEqual([])
    expect(await api.getFoodLog(YESTERDAY)).toHaveLength(2)
  })
})

describe('recent and frequent foods', () => {
  it('lists each food once, newest first, and puts the ones you log most at a meal first', async () => {
    for (const [i, day] of ['2026-12-14', '2026-12-15', '2026-12-16'].entries()) await log(`oats${i}`, oats, day)
    await log('eggs', { ...oats, name: 'Eggs', serving: '2 large' })
    await log('oats-snack', { ...oats, name: 'OATS', meal: 'snack' }) // the same food, another meal
    await log('oats-big', { ...oats, serving: '2 cups (160 g)' }) // another serving: another row

    const recent = await api.getRecentFoods()
    expect(recent.map((f) => `${f.name} · ${f.serving}`)).toEqual(['Oats · 2 cups (160 g)', 'OATS · 1 cup (80 g)', 'Eggs · 2 large'])
    expect(recent[1].timesLogged).toEqual({ breakfast: 3, snack: 1 })
    expect(mostLogged(recent, 'breakfast').map((f) => f.name)).toEqual(['OATS', 'Oats', 'Eggs'])
    expect(mostLogged(recent, 'snack')[0].name).toBe('OATS')
    expect(timesLogged(recent[1])).toBe(4)
  })

  it('looks back over your last 300 entries only', async () => {
    await log('old', { ...oats, name: 'Old food' }, '2026-01-01')
    for (let i = 0; i < 300; i++) await log(`e${i}`, { ...oats, name: `Food ${i % 50}` }, addDays('2026-06-01', i % 150))
    const names = (await api.getRecentFoods()).map((f) => f.name)
    expect(names).not.toContain('Old food')
    expect(names).toHaveLength(50)
    expect(names[0]).toBe('Food 49') // the newest entry: i = 299
  })
})

describe('the adaptive goal', () => {
  // 21 days at 2,000 kcal while losing 0.1 lb a day (0.7 a week): maintenance ≈ 2,000 + 350, a 1 lb/week cut is 1,850.
  async function threeWeeks(days = 21) {
    for (let i = 1; i <= 21; i++) {
      const day = addDays(TODAY, -i)
      await api.saveWeighIn(day, Math.round((180 + 0.1 * i) * 10) / 10)
      if (i <= days) await log(`f${i}`, { ...oats, calories: 1000, servings: 2 }, day)
    }
  }
  const advice = async () => adaptiveCalories(await api.getFoodDays(addDays(TODAY, -21), YESTERDAY), await api.getWeighIns(), (await api.getProfile())!, TODAY)

  it('goes to the goal your food and weight point to in steps, and is quiet once there', async () => {
    await threeWeeks()
    const suggestion = await advice()
    expect(suggestion).toMatchObject({ average: 2000, maintenance: 2350, target: 1850, suggested: 2000 })
    expect(suggestion!.trend).toBeCloseTo(-0.7)

    // Update Goal, as AdaptiveGoalCard does: the difference comes off carbs.
    const change = suggestion!.suggested - profile.calorieGoal
    await api.saveProfile({ ...profile, calorieGoal: suggestion!.suggested, carbsGoal: profile.carbsGoal + Math.round(change / 4) })
    await openStore()
    expect(await api.getProfile()).toMatchObject({ calorieGoal: 2000, carbsGoal: 170 })
    expect(await advice()).toMatchObject({ suggested: 1850 })
    await api.saveProfile({ ...profile, calorieGoal: 1850 })
    expect(await advice()).toBeUndefined()
  })

  it('waits for 14 days of food', async () => {
    await threeWeeks(13)
    expect(await advice()).toBeUndefined()
  })

  it('counts on-target days in a row up to yesterday', async () => {
    for (let i = 1; i <= 3; i++) await log(`d${i}`, { ...oats, calories: 2150, protein: 150 }, addDays(TODAY, -i))
    await log('today', { ...oats, calories: 5000 }) // today's still going
    const days = await api.getFoodDays(addDays(TODAY, -7), TODAY)
    // Monday was 2,150 against a 2,200 goal; Tuesday and Wednesday are rest days (2,000 ± 200).
    expect(calorieAdherence(days, profile, await api.getPlan(), TODAY)).toEqual({ logged: 3, onTarget: 3, protein: 3, streak: 3 })
  })
})
