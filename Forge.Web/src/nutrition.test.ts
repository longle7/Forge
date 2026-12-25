import { describe, expect, it } from 'vitest'
import type { DayTotals, FoodEntry, FoodResult, PlanDay, Profile, Workout, WorkoutSet } from './api'
import { addDays } from './dates'
import {
  adaptiveCalories,
  calculateGoals,
  calorieAdherence,
  dayBudget,
  dayGoals,
  exerciseCalories,
  foodDetail,
  foodUnits,
  goalEta,
  measuredFood,
  microTotals,
  mostLogged,
  nameMatches,
  optionalNumber,
  remaining,
  restingCalories,
  suggestedMicros,
  totals,
  weekChange,
  weightOn,
  weightTrend,
  type GoalInputs,
} from './nutrition'

const him: GoalInputs = { sex: 'male', birthYear: 1994, heightIn: 70, weight: 185.4, activity: 'light', goal: 'lose', pace: 1 }

describe('foodDetail', () => {
  const food: FoodResult = { name: 'Chicken Burrito Bowl', brand: 'Chipotle', serving: '1 bowl (510 g)', verified: false, calories: 650, protein: 51, carbs: 64, fat: 22.5 }

  it('shows the brand and serving, and where an AI food’s numbers came from', () => {
    expect(foodDetail(food)).toBe('Chipotle · 1 bowl (510 g)')
    expect(foodDetail({ ...food, brand: null })).toBe('1 bowl (510 g)')
    expect(foodDetail({ ...food, ai: true, source: 'chipotle.com' })).toBe('Chipotle · 1 bowl (510 g) · chipotle.com')
    expect(foodDetail({ ...food, source: 'fatsecret' })).toBe('Chipotle · 1 bowl (510 g)') // only AI foods say it
    expect(foodDetail({ ...food, servings: 2 })).toBe('Chipotle · 2 × 1 bowl (510 g)')
  })
})

describe('mostLogged', () => {
  const food = (name: string, timesLogged: FoodEntry['timesLogged']) => ({ name, timesLogged }) as FoodEntry
  const names = (foods: FoodEntry[]) => foods.map((f) => f.name)
  // Newest first, as /food-log/recent sends them.
  const recent = [food('Banana', { snack: 1 }), food('Oats', { breakfast: 3 }), food('Eggs', { breakfast: 2, lunch: 2 }), food('Toast', { breakfast: 2 })]

  it('puts the foods you log most at the meal first, ties newest first', () => {
    expect(names(mostLogged(recent, 'breakfast'))).toEqual(['Oats', 'Eggs', 'Toast', 'Banana'])
  })

  it('counts every meal when none is given', () => {
    expect(names(mostLogged(recent))).toEqual(['Eggs', 'Oats', 'Toast', 'Banana'])
  })
})

describe('measuredFood', () => {
  // 1 cup (240 g) of milk, as search gives it.
  const milk = { name: 'Milk', serving: '1 cup (240 g)', grams: 240, calories: 120, protein: 8, carbs: 12, fat: 4.8, fiber: null, sugar: 12, portions: [{ label: '1 cup', grams: 240 }, { label: '1 tbsp', grams: 15 }] }

  it('offers its serving, its other portions, then grams', () => {
    expect(foodUnits(milk).map((u) => u.label)).toEqual(['1 cup (240 g)', '1 tbsp', 'g'])
    expect(foodUnits({ serving: '1 can (355 ml)', grams: 355 }).at(-1)).toEqual({ label: 'ml', grams: 1 })
    expect(foodUnits({ serving: '1 cup' })).toEqual([]) // grams unknown: servings only
  })

  it('logs its own serving as that many servings, unchanged', () => {
    expect(measuredFood(milk, foodUnits(milk)[0], 2)).toEqual({ ...milk, servings: 2 })
    expect(measuredFood(milk, undefined, 1.5)).toEqual({ ...milk, servings: 1.5 })
  })

  it('logs grams as one serving of that weight, scaled by weight', () => {
    const logged = measuredFood(milk, { label: 'g', grams: 1 }, 60)
    expect(logged).toMatchObject({ serving: '60 g', servings: 1, calories: 30, protein: 2, carbs: 3, fat: 1.2, fiber: null, sugar: 3 })
  })

  it('logs another portion as that many of it, with its weight', () => {
    expect(measuredFood(milk, { label: '1 tbsp', grams: 15 }, 2)).toMatchObject({ serving: '1 tbsp (15 g)', servings: 2, calories: 7.5, protein: 0.5, fat: 0.3 })
  })
})

describe('nameMatches', () => {
  it('needs every typed word to start a word of the name', () => {
    expect(nameMatches('Chicken, breast, roasted', 'chick')).toBe(true)
    expect(nameMatches('Chicken, breast, roasted', 'BREAST chick')).toBe(true)
    expect(nameMatches('Crème brûlée', 'crème')).toBe(true)
    expect(nameMatches('Chicken, breast, roasted', 'chicken thigh')).toBe(false)
    expect(nameMatches('Peanut butter', 'nut')).toBe(false) // inside a word, not its start
    expect(nameMatches('Peanut butter', ' ')).toBe(false)
  })
})

describe('calculateGoals', () => {
  it('works out maintenance, a 500 kcal deficit per pound a week, and macros', () => {
    // Resting: 10 × 84.1 kg + 6.25 × 177.8 cm − 5 × 32 + 5 ≈ 1,797; × 1.375 lightly active ≈ 2,471.
    expect(restingCalories('male', 185.4, 70, 32)).toBeCloseTo(1797.2, 0)
    expect(calculateGoals(him, 2026)).toEqual({ maintenance: 2471, calories: 1970, protein: 167, carbs: 177, fat: 66 })
  })

  it('adds calories to gain and none to maintain', () => {
    expect(calculateGoals({ ...him, goal: 'maintain' }, 2026).calories).toBe(2470)
    expect(calculateGoals({ ...him, goal: 'gain', pace: 0.5 }, 2026).calories).toBe(2720)
  })

  it('never goes below a safe floor', () => {
    const her: GoalInputs = { sex: 'female', birthYear: 1990, heightIn: 65, weight: 150, activity: 'sedentary', goal: 'lose', pace: 1.5 }
    expect(calculateGoals(her, 2026).calories).toBe(1200) // maintenance ≈ 1,646 − 750 would be 896
    expect(calculateGoals({ ...him, weight: 120, pace: 2 }, 2026).calories).toBe(1500)
  })

  it('counts protein up to 220 lb', () => {
    expect(calculateGoals({ ...him, weight: 300 }, 2026).protein).toBe(198)
  })
})

describe('exerciseCalories', () => {
  const RUNNING = 36
  const WALKING = 37
  const ELLIPTICAL = 40
  const STAIRS = 99 // your own cardio exercise
  const names = new Map([
    [RUNNING, 'Running'],
    [WALKING, 'Walking'],
    [ELLIPTICAL, 'Elliptical (Machine)'],
    [STAIRS, 'Stair Climber'],
  ])
  const workout = (minutes: number, sets: WorkoutSet[] = []): Workout => ({
    id: 'w',
    name: 'Workout',
    startedAt: '2026-10-10T21:00:00Z',
    finishedAt: new Date(Date.parse('2026-10-10T21:00:00Z') + minutes * 60_000).toISOString(),
    sets,
  })
  const cardio = (exerciseId: number, distance: number | null, durationSeconds: number | null): WorkoutSet => ({ exerciseId, weight: 0, reps: 0, distance, durationSeconds })

  it('counts strength training from the workout length, capped at 2.5 hours', () => {
    expect(exerciseCalories(workout(60), 180, names)).toBe(286) // 3.5 × 81.6 kg × 1 h
    expect(exerciseCalories(workout(300), 180, names)).toBe(exerciseCalories(workout(150), 180, names))
  })

  it('counts cardio from its own time, so a run logged afterwards counts in full', () => {
    // 3.1 mi in 27:00 is 6.9 mph, a bit quicker than running's typical 6: MET 1 + 8.8 × 6.9 / 6 ≈ 11.1, × 81.6 kg × 0.45 h.
    expect(exerciseCalories(workout(2, [cardio(RUNNING, 3.1, 1620)]), 180, names)).toBe(408)
    // A distance alone takes the typical pace's time: 2 mi of walking at 3 mph is 40 minutes at MET 3.5.
    expect(exerciseCalories(workout(1, [cardio(WALKING, 2, null)]), 180, names)).toBe(191)
    // Your own cardio exercise counts at MET 6.
    expect(exerciseCalories(workout(1, [cardio(STAIRS, null, 600)]), 180, names)).toBe(82)
  })

  it('counts the rest of a mixed workout as strength training', () => {
    // 20 minutes of elliptical (MET 5) and 40 minutes of lifting (MET 3.5): 136 + 191.
    expect(exerciseCalories(workout(60, [cardio(ELLIPTICAL, null, 1200)]), 180, names)).toBe(327)
  })

  it('caps a cardio set at double its typical pace, so a typo stays sane', () => {
    // 30 miles in 10 minutes counts as 12 mph: MET 1 + 8.8 × 2 = 18.6 for 10 minutes.
    expect(exerciseCalories(workout(1, [cardio(RUNNING, 30, 600)]), 180, names)).toBe(253)
  })
})

it('dayGoals takes rest-day calories off carbs, on rest days only', () => {
  const profile: Profile = {
    sex: 'male', birthYear: 1994, heightIn: 70, startWeight: 185, activity: 'light', goal: 'lose', pace: 1,
    calorieGoal: 2000, proteinGoal: 165, carbsGoal: 200, fatGoal: 65,
    unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false, restDayCalorieAdjust: -200,
  }
  expect(dayGoals(profile, true)).toEqual({ calories: 1800, protein: 165, carbs: 150, fat: 65 })
  expect(dayGoals(profile, false)).toEqual({ calories: 2000, protein: 165, carbs: 200, fat: 65 })
  expect(dayGoals({ ...profile, restDayCalorieAdjust: undefined }, true).calories).toBe(2000) // saved before the setting
  expect(dayGoals({ ...profile, carbsGoal: 20 }, true).carbs).toBe(0) // never below zero
})

it('weightOn uses the latest weigh-in on or before the day, else the starting weight', () => {
  const weighIns = [
    { date: '2026-10-01', weight: 186 },
    { date: '2026-10-08', weight: 184.5 },
  ]
  expect(weightOn(weighIns, '2026-10-10', 190)).toBe(184.5)
  expect(weightOn(weighIns, '2026-10-05', 190)).toBe(186)
  expect(weightOn(weighIns, '2026-09-30', 190)).toBe(190)
})

it('weekChange compares the latest weigh-in with the latest one a week or more before it', () => {
  const day = (date: string, weight: number) => ({ date, weight })
  expect(weekChange([day('2026-10-01', 186), day('2026-10-03', 185.8), day('2026-10-09', 184.6)])).toBe(-1.4) // vs Oct 1
  expect(weekChange([day('2026-10-05', 186), day('2026-10-09', 184.6)])).toBeUndefined() // nothing a week back
  expect(weekChange([])).toBeUndefined()
})

it('totals multiply by servings, and remaining is Goal − Food + Exercise', () => {
  const food = totals([
    { calories: 150, protein: 20, carbs: 9, fat: 4, servings: 2 },
    { calories: 105, protein: 1.3, carbs: 27, fat: 0.4, servings: 1 },
  ])
  expect(food.calories).toBe(405)
  expect(food.protein).toBeCloseTo(41.3)
  expect(remaining(2150, food.calories, 286)).toBe(2031)
  expect(remaining(2000, 2300, 0)).toBe(-300)
  // Rounds each part as it's shown, so 1,940 − 386 (385.5 eaten) reads 1,554 left, not 1,555.
  expect(remaining(1940, 385.5, 0)).toBe(1554)
})

const profile: Profile = {
  sex: 'male', birthYear: 1994, heightIn: 70, startWeight: 185, activity: 'light', goal: 'lose', pace: 1,
  calorieGoal: 2000, proteinGoal: 165, carbsGoal: 200, fatGoal: 65,
  unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false, restDayCalorieAdjust: -200,
}

describe('dayBudget', () => {
  const day = { profile, restDay: false, weightLb: 185, year: 2026, workoutEstimate: 286 }

  it('adds the workouts estimate to the goal without Watch data', () => {
    expect(dayBudget({ ...day, activeKcal: undefined })).toEqual({ goal: 2000, exercise: 286, label: 'Exercise' })
    expect(dayBudget({ ...day, restDay: true, activeKcal: undefined }).goal).toBe(1800)
  })

  it("adds the Watch's active calories instead, and leaves daily activity out of the goal", () => {
    // Resting ≈ 1,795; lightly active (× 1.375) less × 1.1 for digesting food: 1,795 × 0.275 ≈ 494 off 2,000.
    expect(dayBudget({ ...day, activeKcal: 640 })).toEqual({ goal: 1510, exercise: 640, label: 'Active' })
    // Mostly sitting leaves only 10% of resting out: 1,795 × 0.1 ≈ 180.
    expect(dayBudget({ ...day, profile: { ...profile, activity: 'sedentary' }, activeKcal: 640 }).goal).toBe(1820)
  })

  it('never goes below the safe floor, or below a goal you set lower', () => {
    expect(dayBudget({ ...day, restDay: true, activeKcal: 640 }).goal).toBe(1500) // 1,800 − 494 would be 1,306
    expect(dayBudget({ ...day, profile: { ...profile, calorieGoal: 1400 }, activeKcal: 640 }).goal).toBe(1400)
  })
})

describe('weightTrend', () => {
  it('is the slope through the weigh-ins, in pounds a week', () => {
    const weighIns = [
      { date: '2026-10-01', weight: 186 },
      { date: '2026-10-08', weight: 185.6 }, // a heavy morning barely moves it
      { date: '2026-10-15', weight: 184 },
    ]
    expect(weightTrend(weighIns, '2026-10-15')).toBeCloseTo(-1)
    expect(weightTrend(weighIns, '2026-10-15', 7)).toBeUndefined() // only Oct 15 in the last week
  })

  it('needs two weigh-ins at least a week apart', () => {
    expect(weightTrend([{ date: '2026-10-10', weight: 185 }], '2026-10-15')).toBeUndefined()
    expect(weightTrend([{ date: '2026-10-10', weight: 185 }, { date: '2026-10-13', weight: 184 }], '2026-10-15')).toBeUndefined()
    expect(weightTrend(undefined, '2026-10-15')).toBeUndefined()
  })
})

it('goalEta projects the day you reach your goal, only when heading toward it', () => {
  expect(goalEta(185, 175, -1, '2026-10-15')).toBe('2026-12-24') // 10 lb at 1 lb a week: 70 days
  expect(goalEta(170, 180, 0.5, '2026-10-15')).toBe('2027-03-04') // gaining 10 lb at half a pound: 140 days
  expect(goalEta(185, 175, 0.5, '2026-10-15')).toBeUndefined() // gaining, but the goal is lower
  expect(goalEta(185, 175, 0, '2026-10-15')).toBeUndefined()
  expect(goalEta(185, 175, -0.05, '2026-10-15')).toBeUndefined() // years away
  expect(goalEta(175.3, 175, -1, '2026-10-15')).toBe('2026-10-15') // there
})

it('calorieAdherence counts days within 10% of that day goal, protein, and the streak up to yesterday', () => {
  const plan: PlanDay[] = [{ dayOfWeek: 1, name: 'Push', createdAt: '2026-10-01T00:00:00Z', exercises: [] }] // Mondays; the rest are rest days
  const day = (date: string, calories: number, protein: number): DayTotals => ({ date, calories, protein })
  const days = [
    day('2026-10-12', 2050, 160), // Monday: 2,000 goal; on target, protein hit
    day('2026-10-13', 1850, 100), // rest day: 1,800 goal; on target, protein missed
    day('2026-10-14', 2300, 150), // over by more than 10%
    day('2026-10-15', 1790, 149),
    day('2026-10-16', 1810, 120),
    day('2026-10-17', 900, 50), // today: still going, not counted
  ]
  expect(calorieAdherence(days, profile, plan, '2026-10-17')).toEqual({ logged: 5, onTarget: 4, protein: 3, streak: 2 })
  expect(calorieAdherence([], profile, plan, '2026-10-17')).toEqual({ logged: 0, onTarget: 0, protein: 0, streak: 0 })
})

describe('adaptiveCalories', () => {
  const today = '2026-10-22'
  const eaten = (count: number, calories: number) => Array.from({ length: count }, (_, i) => ({ date: addDays(today, -(i + 1)), calories, protein: 150 }))
  // Half a pound a week down over the 3 weeks before today.
  const weighIns = [
    { date: addDays(today, -21), weight: 186 },
    { date: addDays(today, -14), weight: 185.5 },
    { date: addDays(today, -7), weight: 185 },
  ]

  it('works out maintenance from what you ate and how your weight moved, then applies your goal', () => {
    // 2,400 a day while losing 0.5 lb a week: maintenance ≈ 2,400 + 0.5 / 7 × 3,500 = 2,650; losing a pound a week: 2,150.
    expect(adaptiveCalories(eaten(21, 2400), weighIns, profile, today)).toEqual({ average: 2400, trend: expect.closeTo(-0.5), maintenance: 2650, target: 2150, suggested: 2150, leftOut: [] })
  })

  it('changes your goal by 200 kcal at most, and still says where your numbers point', () => {
    expect(adaptiveCalories(eaten(21, 2400), weighIns, { ...profile, goal: 'maintain', pace: 0 }, today)).toMatchObject({ target: 2650, suggested: 2200 })
    expect(adaptiveCalories(eaten(21, 2400), weighIns, { ...profile, calorieGoal: 2600 }, today)).toMatchObject({ target: 2150, suggested: 2400 })
  })

  it('waits for enough data, and stays quiet when your goal is already close', () => {
    expect(adaptiveCalories(eaten(13, 2400), weighIns, profile, today)).toBeUndefined() // 13 logged days
    expect(adaptiveCalories(eaten(21, 2400), weighIns.slice(2), profile, today)).toBeUndefined() // no trend
    expect(adaptiveCalories(eaten(21, 2400), weighIns, { ...profile, calorieGoal: 2100 }, today)).toBeUndefined() // 50 kcal off
  })

  it('never suggests less than the safe floor', () => {
    expect(adaptiveCalories(eaten(21, 1000), weighIns, { ...profile, calorieGoal: 1300 }, today)?.suggested).toBe(1500)
    expect(adaptiveCalories(eaten(21, 1000), weighIns, { ...profile, calorieGoal: 1000 }, today)?.suggested).toBe(1500) // not even as a step up to it
  })

  describe('days that look half logged', () => {
    // 21 days of breakfast and dinner, 2,400 kcal each, but for what's said of some of them (1 = yesterday).
    const logged = (days: Record<number, Partial<DayTotals>>): DayTotals[] => eaten(21, 2400).map((d, i) => ({ ...d, meals: ['breakfast', 'dinner'], ...days[i + 1] }))
    const breakfastOnly: Partial<DayTotals> = { calories: 500, meals: ['breakfast'] }
    const me = { ...profile, calorieGoal: 1900 }

    it('are left out of the average, until you say one counts', () => {
      const days = logged({ 3: breakfastOnly, 8: breakfastOnly })
      const advice = adaptiveCalories(days, weighIns, me, today)
      expect(advice).toMatchObject({ average: 2400, target: 2150 })
      expect(advice!.leftOut.map((d) => d.date)).toEqual([addDays(today, -3), addDays(today, -8)])
      const counted = adaptiveCalories(days, weighIns, me, today, [addDays(today, -3)])
      expect(counted!.average).toBe(2305) // 19 days of 2,400 and one of 500
      expect(counted!.leftOut.map((d) => d.date)).toEqual([addDays(today, -8)])
    })

    it('are only the low ones without a meal you usually log', () => {
      const days = logged({
        2: { calories: 1200 }, // a light day, with both your meals
        5: { calories: 2600, meals: ['dinner'] }, // no breakfast, but a big day
        9: { calories: 1500, meals: ['breakfast', 'lunch', 'dinner'] }, // lunch isn't a meal you usually log
      })
      expect(adaptiveCalories(days, weighIns, me, today)!.leftOut).toEqual([])
    })

    it("don't count toward the 14 days it needs", () => {
      const half = (count: number) => logged(Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, breakfastOnly])))
      expect(adaptiveCalories(half(7), weighIns, me, today)).toMatchObject({ average: 2400 }) // 14 left
      expect(adaptiveCalories(half(8), weighIns, me, today)).toBeUndefined() // 13
    })
  })
})

it('microTotals multiply by servings, count unknown as 0, and say how many foods had no info', () => {
  const day = microTotals([
    { fiber: 4, sugar: 1, sodium: 0, servings: 2 }, // oats
    { fiber: 3.1, sugar: 14.4, sodium: 1, servings: 1 }, // banana
    { servings: 1 }, // logged before fiber, sugar, and sodium were tracked
    { fiber: null, sugar: 5, sodium: null, servings: 1 }, // a label without fiber: still counts as having info
  ])
  expect(day.fiber).toBeCloseTo(11.1)
  expect(day.sugar).toBeCloseTo(21.4)
  expect(day.sodium).toBe(1)
  expect(day.unknown).toBe(1)
})

it('suggestedMicros scale fiber and sugar with calories', () => {
  expect(suggestedMicros(2000)).toEqual({ fiberGoal: 28, sugarLimit: 50, sodiumLimit: 2300 })
})

it('optionalNumber keeps an empty field unknown', () => {
  expect(optionalNumber('')).toBeNull()
  expect(optionalNumber('  ')).toBeNull()
  expect(optionalNumber('4.5')).toBe(4.5)
  expect(optionalNumber('0')).toBe(0)
  expect(optionalNumber('abc')).toBe(0)
})
