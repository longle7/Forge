import type { Activity, DayTotals, FoodEntry, FoodPortion, FoodResult, Goal, Meal, Micros, Nutrition, PlanDay, Profile, Sex, WeighIn, Workout } from './api'
import { addDays, parseDate } from './dates'
import { isRestDay } from './plan'
import { isCardioSet } from './workouts'

/**
 * How active you are outside workouts. Workouts aren't part of this: their calories are added back separately
 * (Goal − Food + Exercise), so counting them here too would count them twice.
 */
export const ACTIVITY: Record<Activity, { factor: number; label: string; detail: string }> = {
  sedentary: { factor: 1.2, label: 'Mostly sitting', detail: 'Desk job, not much walking' },
  light: { factor: 1.375, label: 'Lightly active', detail: 'On your feet part of the day' },
  active: { factor: 1.55, label: 'Active', detail: 'On your feet most of the day' },
  'very-active': { factor: 1.725, label: 'Very active', detail: 'A physical job' },
}

export interface GoalInputs {
  sex: Sex
  birthYear: number
  heightIn: number
  weight: number // pounds
  activity: Activity
  goal: Goal
  pace: number // pounds a week
}

const KG_PER_LB = 0.45359237

/** Calories your body burns a day at rest: Mifflin-St Jeor, the formula most dietitians use. */
export function restingCalories(sex: Sex, weightLb: number, heightIn: number, age: number): number {
  return 10 * weightLb * KG_PER_LB + 6.25 * heightIn * 2.54 - 5 * age + (sex === 'male' ? 5 : -161)
}

/** The lowest daily goal Forge suggests: below it, getting enough nutrition is hard without a doctor's help. */
const calorieFloor = (sex: Sex) => (sex === 'male' ? 1500 : 1200)

/**
 * Daily goals: maintenance (resting × activity), then ±500 kcal for each pound a week to lose or gain, rounded to 10
 * and never below a safe floor (1,500 kcal for men, 1,200 for women). Protein 0.9 g per pound (counted up to 220 lb,
 * so it stays reasonable at higher weights), fat 30% of calories, carbs the rest.
 */
export function calculateGoals(inputs: GoalInputs, year: number): Nutrition & { maintenance: number } {
  const age = year - inputs.birthYear
  const maintenance = Math.round(restingCalories(inputs.sex, inputs.weight, inputs.heightIn, age) * ACTIVITY[inputs.activity].factor)
  const change = inputs.goal === 'maintain' ? 0 : (inputs.goal === 'lose' ? -500 : 500) * inputs.pace
  const calories = Math.max(calorieFloor(inputs.sex), Math.round((maintenance + change) / 10) * 10)
  const protein = Math.round(Math.min(inputs.weight, 220) * 0.9)
  const fat = Math.round((calories * 0.3) / 9)
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4))
  return { maintenance, calories, protein, carbs, fat }
}

/** Cardio by name: its MET at a typical pace, and that pace in mph (Compendium of Physical Activities). */
const CARDIO = [
  { match: /run|jog/i, met: 9.8, mph: 6 },
  { match: /walk|hik/i, met: 3.5, mph: 3 },
  { match: /cycl|bik|spin/i, met: 7.5, mph: 12 },
  { match: /row/i, met: 7, mph: 7.5 },
  { match: /ellip/i, met: 5, mph: 5 },
]
const OTHER_CARDIO = { met: 6, mph: 5 }

/**
 * Calories a workout burned, estimated as MET × body weight in kg × hours.
 * - Cardio sets: the activity's MET, scaled with your speed when the set has a distance and a time (at most double);
 *   a set with only a distance takes the typical pace's time.
 * - The rest of the workout: strength training at MET 3.5 (moderate, rests included), counting at most 2.5 hours.
 * On the low side on purpose, so eating them back doesn't undo a deficit. Apple Health's real numbers replace this in
 * the iPhone app.
 */
export function exerciseCalories(workout: Workout, weightLb: number, names: Map<number, string>): number {
  const kg = weightLb * KG_PER_LB
  let cardioHours = 0
  let cardio = 0
  for (const set of workout.sets.filter(isCardioSet)) {
    const { met, mph } = CARDIO.find((c) => c.match.test(names.get(set.exerciseId) ?? '')) ?? OTHER_CARDIO
    const hours = set.durationSeconds ? set.durationSeconds / 3600 : (set.distance ?? 0) / mph
    const speed = set.distance && set.durationSeconds ? set.distance / hours : mph
    cardio += (1 + (met - 1) * Math.min(2, speed / mph)) * kg * hours
    cardioHours += hours
  }
  const hours = Math.min(2.5, Math.max(0, Date.parse(workout.finishedAt) - Date.parse(workout.startedAt)) / 3_600_000)
  return Math.round(cardio + 3.5 * kg * Math.max(0, hours - cardioHours))
}

/**
 * A day's goals: your goals, less your rest-day calories on a rest day in your weekly plan. They come off carbs;
 * protein and fat stay.
 */
export function dayGoals(profile: Profile, restDay: boolean): Nutrition {
  const adjust = restDay ? (profile.restDayCalorieAdjust ?? 0) : 0
  return { calories: profile.calorieGoal + adjust, protein: profile.proteinGoal, carbs: Math.max(0, profile.carbsGoal + Math.round(adjust / 4)), fat: profile.fatGoal }
}

/**
 * A day's calorie goal and what moving adds back to it (Goal − Food + Exercise).
 * - No Apple Watch data that day: the day's goal, plus its workouts' estimates (`workoutEstimate`, see exerciseCalories).
 * - With it: the Watch's active calories, which already count every workout and all your other moving. So the goal
 *   leaves out the daily activity it was set with (maintenance less resting × 1.1, the 10% being digesting food),
 *   rounded to 10, so it isn't counted twice. It never goes below the safe floor (or below your own goal, if lower).
 * ponytail: Watch calories can run high; the adaptive calorie check (adaptiveCalories) corrects the goal over weeks.
 */
export function dayBudget({ profile, restDay, weightLb, year, activeKcal, workoutEstimate }: {
  profile: Profile
  restDay: boolean
  weightLb: number
  year: number
  activeKcal: number | undefined
  workoutEstimate: number
}): { goal: number; exercise: number; label: 'Active' | 'Exercise' } {
  const goal = dayGoals(profile, restDay).calories
  if (activeKcal === undefined) return { goal, exercise: workoutEstimate, label: 'Exercise' }
  const resting = restingCalories(profile.sex, weightLb, profile.heightIn, year - profile.birthYear)
  const allowance = resting * (ACTIVITY[profile.activity].factor - 1.1)
  return { goal: Math.max(Math.min(goal, calorieFloor(profile.sex)), Math.round((goal - allowance) / 10) * 10), exercise: activeKcal, label: 'Active' }
}

/** Your weight on a day: the latest weigh-in on or before it, else `fallback` (the weight you set your goals with). */
export function weightOn(weighIns: WeighIn[] | undefined, day: string, fallback: number): number {
  let weight = fallback
  for (const w of weighIns ?? []) if (w.date <= day) weight = w.weight // oldest first, so the last match is the latest
  return weight
}

/**
 * Change from a week before your latest weigh-in (to the latest one on or before that day), rounded to 0.1 lb; undefined
 * without one that old.
 */
export function weekChange(weighIns: WeighIn[] | undefined): number | undefined {
  const latest = weighIns?.at(-1)
  if (!latest) return undefined
  const before = weighIns!.findLast((w) => w.date <= addDays(latest.date, -7))
  return before && Math.round((latest.weight - before.weight) * 10) / 10
}

/** Totals for food entries (each one's nutrition × its servings). */
export function totals(entries: (Nutrition & { servings: number })[]): Nutrition {
  return entries.reduce(
    (sum, e) => ({
      calories: sum.calories + e.calories * e.servings,
      protein: sum.protein + e.protein * e.servings,
      carbs: sum.carbs + e.carbs * e.servings,
      fat: sum.fat + e.fat * e.servings,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  )
}

/**
 * Calories left today: Goal − Food + Exercise (negative when over). Each part is rounded first, as it's shown, so the
 * sum on screen adds up ("1,940 − 386 + 0 = 1,554", not 1,555 from 385.5 eaten).
 */
export const remaining = (goal: number, food: number, exercise: number) => Math.round(goal) - Math.round(food) + Math.round(exercise)

const kcal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

/** "1,240" */
export const formatKcal = (calories: number) => kcal.format(Math.round(calories))

/** Whether every word typed starts a word of the name, so "chick br" finds "Chicken breast". */
export function nameMatches(name: string, query: string): boolean {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const nameWords = words(name)
  const typed = words(query)
  return typed.length > 0 && typed.every((t) => nameWords.some((w) => w.startsWith(t)))
}

/** How many times you've logged a recent food at a meal, or at any meal. */
export const timesLogged = (food: FoodEntry, meal?: Meal) =>
  meal ? (food.timesLogged?.[meal] ?? 0) : Object.values(food.timesLogged ?? {}).reduce((sum, n) => sum + n, 0)

/** Recent foods, the ones you log most (at a meal, or at all) first; ties stay newest first. */
export const mostLogged = (foods: FoodEntry[], meal?: Meal) => [...foods].sort((a, b) => timesLogged(b, meal) - timesLogged(a, meal))

/** A gram (or ml) at a time, rather than a portion. */
export const isWeight = (unit: FoodPortion) => unit.label === 'g' || unit.label === 'ml'

/**
 * What a food can be logged in, when its grams are known (else nothing: it's logged by servings): its serving, its
 * other portions, then g (ml when its serving is in ml).
 */
export function foodUnits(food: { serving: string; grams?: number | null; portions?: FoodPortion[] | null }): FoodPortion[] {
  if (!food.grams) return []
  // The serving is usually the first portion too; a label listed twice is kept once.
  const others = (food.portions ?? []).filter((p, i, all) => !(p.grams === food.grams && food.serving.startsWith(p.label)) && all.findIndex((q) => q.label === p.label) === i)
  return [{ label: food.serving, grams: food.grams }, ...others, { label: /\bml\b/.test(food.serving) ? 'ml' : 'g', grams: 1 }]
}

const tenths = (n: number) => Math.round(n * 10) / 10

/**
 * `amount` of `unit` as a food entry logs it: a serving, its nutrition, and how many. Nutrition scales by weight (per
 * gram: the serving's nutrition ÷ its grams). A weight logs as one serving of it ("150 g"), a portion as that many of
 * it (2 × "1 cup (240 g)"), and the food's own serving (or no unit) as that many servings.
 */
export function measuredFood<T extends Nutrition & Micros & { serving: string; grams?: number | null }>(food: T, unit: FoodPortion | undefined, amount: number): T & { servings: number } {
  if (!unit || !food.grams || unit.label === food.serving) return { ...food, servings: amount }
  const weight = isWeight(unit)
  const scale = (weight ? amount : unit.grams) / food.grams
  const per = (value: number) => tenths(value * scale)
  const perMicro = (value?: number | null) => (value == null ? value : per(value))
  return {
    ...food,
    serving: weight ? `${tenths(amount)} ${unit.label}` : `${unit.label} (${tenths(unit.grams)} g)`,
    servings: weight ? 1 : amount,
    calories: per(food.calories),
    protein: per(food.protein),
    carbs: per(food.carbs),
    fat: per(food.fat),
    fiber: perMicro(food.fiber),
    sugar: perMicro(food.sugar),
    sodium: perMicro(food.sodium),
  }
}

/** What a food's row says under its name: its brand, how much, and for an AI food, where its numbers came from. */
export const foodDetail = (food: Pick<FoodResult, 'serving' | 'ai' | 'source'> & { brand?: string | null; servings?: number }) =>
  [food.brand, servingLabel(food), food.ai && food.source].filter(Boolean).join(' · ')

/** "1 cup", or "2 × 1 cup" */
export const servingLabel = ({ serving, servings = 1 }: { serving: string; servings?: number }) => (servings === 1 ? serving : `${servings} × ${serving}`)

const DAY_MS = 86_400_000
const dayNumber = (day: string) => Math.round(parseDate(day).getTime() / DAY_MS)

/**
 * Your weight trend in pounds a week (negative = losing): the least-squares slope through your weigh-ins in the `days`
 * up to `today`, so one heavy morning doesn't swing it. Undefined with fewer than 2 weigh-ins, or under a week apart.
 */
export function weightTrend(weighIns: WeighIn[] | undefined, today: string, days = 28): number | undefined {
  const since = addDays(today, -(days - 1))
  const points = (weighIns ?? []).filter((w) => w.date >= since && w.date <= today).map((w) => ({ x: dayNumber(w.date), y: w.weight }))
  if (points.length < 2 || points.at(-1)!.x - points[0].x < 7) return undefined
  const mx = points.reduce((sum, p) => sum + p.x, 0) / points.length
  const my = points.reduce((sum, p) => sum + p.y, 0) / points.length
  const slope = points.reduce((sum, p) => sum + (p.x - mx) * (p.y - my), 0) / points.reduce((sum, p) => sum + (p.x - mx) ** 2, 0)
  return slope * 7
}

/** Your planned change in pounds a week from your goal and pace: −1 to lose a pound a week. */
export const plannedTrend = (profile: Profile) => (profile.goal === 'lose' ? -profile.pace : profile.goal === 'gain' ? profile.pace : 0)

/**
 * The day you'd reach `goal` from `current` at `lbPerWeek`: `today` once you're within half a pound, undefined when
 * that pace isn't heading there (or would take over two years).
 */
export function goalEta(current: number, goal: number, lbPerWeek: number | undefined, today: string): string | undefined {
  const toGo = goal - current
  if (Math.abs(toGo) < 0.5) return today
  if (!lbPerWeek || Math.sign(lbPerWeek) !== Math.sign(toGo)) return undefined
  const days = Math.ceil((toGo / lbPerWeek) * 7)
  return days <= 730 ? addDays(today, days) : undefined
}

/**
 * How well the days you logged food before `today` matched your goals: on target when calories are within 10% of
 * that day's goal (rest days have their own, see dayGoals), and protein hit at 90% of its goal or more. `streak`:
 * on-target days in a row up to yesterday. Today is still going, so it doesn't count yet.
 */
export function calorieAdherence(days: DayTotals[], profile: Profile, plan: PlanDay[] | undefined, today: string): { logged: number; onTarget: number; protein: number; streak: number } {
  const logged = days.filter((d) => d.date < today && d.calories > 0)
  const goals = (day: string) => dayGoals(profile, isRestDay(plan, day))
  const hit = (d: DayTotals) => Math.abs(d.calories - goals(d.date).calories) <= goals(d.date).calories * 0.1
  const onTarget = new Set(logged.filter(hit).map((d) => d.date))
  let streak = 0
  while (onTarget.has(addDays(today, -(streak + 1)))) streak++
  return { logged: logged.length, onTarget: onTarget.size, protein: logged.filter((d) => d.protein >= goals(d.date).protein * 0.9).length, streak }
}

const averageCalories = (days: DayTotals[]) => days.reduce((sum, d) => sum + d.calories, 0) / days.length

/** The logged days that look half logged: below your average, and without a breakfast, lunch, or dinner you log on most days. */
function halfLogged(logged: DayTotals[]): DayTotals[] {
  const average = averageCalories(logged)
  const usual = (['breakfast', 'lunch', 'dinner'] as const).filter((meal) => logged.filter((d) => d.meals?.includes(meal)).length > logged.length / 2)
  return logged.filter((d) => d.calories < average && usual.some((meal) => !d.meals?.includes(meal)))
}

/** The most one suggestion changes your goal by: 3 weeks of food and weigh-ins are a rough guide. */
const GOAL_STEP = 200

/**
 * The calorie goal your own numbers point to (`target`): over the 3 weeks before today, your maintenance is about what
 * you ate on average less your weight change (3,500 kcal a pound), then your goal's deficit or surplus is applied (500
 * kcal a day per pound a week). `suggested` is the next step there. Days that look half logged would pull the average
 * down, so they're `leftOut`, but for the ones you said count (`counted`, their dates). Undefined until you've logged
 * food on 14 other days with a weight trend, or when the target is within 75 kcal of your goal already.
 */
export function adaptiveCalories(days: DayTotals[], weighIns: WeighIn[] | undefined, profile: Profile, today: string, counted: string[] = []):
  { average: number; trend: number; maintenance: number; target: number; suggested: number; leftOut: DayTotals[] } | undefined {
  const since = addDays(today, -21)
  const all = days.filter((d) => d.date >= since && d.date < today && d.calories > 0)
  const leftOut = halfLogged(all).filter((d) => !counted.includes(d.date))
  const logged = all.filter((d) => !leftOut.includes(d))
  const trend = weightTrend(weighIns, addDays(today, -1), 21)
  if (logged.length < 14 || trend === undefined) return undefined
  const average = averageCalories(logged)
  const maintenance = Math.round((average - (trend / 7) * 3500) / 10) * 10
  const floor = calorieFloor(profile.sex)
  const target = Math.max(floor, Math.round((maintenance + plannedTrend(profile) * 500) / 10) * 10)
  if (Math.abs(target - profile.calorieGoal) < 75) return undefined
  const suggested = Math.max(floor, Math.min(profile.calorieGoal + GOAL_STEP, Math.max(profile.calorieGoal - GOAL_STEP, target)))
  return { average: Math.round(average), trend, maintenance, target, suggested, leftOut }
}

/** Fiber, sugar, and sodium: their units, and the profile setting that's a goal (fiber, at least) or a limit (at most). */
export const MICROS = [
  { key: 'fiber', label: 'Fiber', unit: 'g', setting: 'fiberGoal', limit: false },
  { key: 'sugar', label: 'Sugar', unit: 'g', setting: 'sugarLimit', limit: true },
  { key: 'sodium', label: 'Sodium', unit: 'mg', setting: 'sodiumLimit', limit: true },
] as const

/** Fiber, sugar, and sodium totals (each × servings), and how many entries didn't say (counted as 0 in the totals). */
export function microTotals(entries: (Micros & { servings: number })[]): { fiber: number; sugar: number; sodium: number; unknown: number } {
  const sum = (key: keyof Micros) => entries.reduce((total, e) => total + (e[key] ?? 0) * e.servings, 0)
  return { fiber: sum('fiber'), sugar: sum('sugar'), sodium: sum('sodium'), unknown: entries.filter((e) => e.fiber == null && e.sugar == null && e.sodium == null).length }
}

/**
 * Starting points for a calorie goal: fiber 14 g per 1,000 kcal and sugar at most 10% of calories (US Dietary
 * Guidelines), sodium at most 2,300 mg.
 */
export const suggestedMicros = (calories: number) => ({ fiberGoal: Math.round((calories / 1000) * 14), sugarLimit: Math.round((calories * 0.1) / 4), sodiumLimit: 2300 })

/** "12", or null for an empty field: a nutrient typed in, or left unknown. */
export const optionalNumber = (text: string) => (text.trim() === '' ? null : Math.max(0, Number(text) || 0))
