import { Capacitor } from '@capacitor/core'
import { builtInExercises } from './builtInExercises'
import { localDate, localTime } from './dates'
import { withChanges } from './plan'
import { get, set, update } from './store'

// What Forge keeps: the shapes saved on the phone (store.ts), the same as the old server's JSON.

export interface Exercise {
  id: number
  name: string // "Bench Press (Barbell)"
  muscleGroup: string // one of MUSCLE_GROUPS
  isCustom: boolean // added by you, not built in
}

export interface WorkoutSet {
  exerciseId: number
  weight: number // pounds; 0 for bodyweight and cardio
  reps: number // 0 for cardio
  distance?: number | null // cardio only: miles
  durationSeconds?: number | null // cardio only; a cardio set has a distance, a time, or both
  kind?: SetKind | null // lifting only; null or missing = a normal set
  superset?: number | null // exercises done back to back as a superset share this group number (1, 2, …)
}

/** A set that isn't a normal one: a warm-up (left out of PRs, maxes, and totals), a drop set, or a set to failure. */
export type SetKind = 'warmup' | 'drop' | 'failure'

export interface Workout {
  id: string // made up by the app when the workout starts (see draft.ts); Apple Health's own ID for a Watch workout
  name: string
  startedAt: string // ISO, UTC
  startedLocal?: string // the same by the clock where it was done, "2026-10-10T18:05" (see workoutStart); older ones have none
  finishedAt: string
  sets: WorkoutSet[] // in the order they were done; none for a Watch strength session (the Watch doesn't record sets)
  source?: 'forge' | 'health' // 'health': brought in from Apple Health (see health.ts)
  activity?: string | null // Apple Health's kind of workout: 'running', 'strength', …
  // From Apple Health, for a Watch workout or a Forge one the Watch recorded too.
  activeCalories?: number | null
  avgHeartRate?: number | null
  maxHeartRate?: number | null
  heartRate?: HeartRatePoint[]
}

/** Heart rate `s` seconds into a workout, in beats a minute (30-second steps). */
export interface HeartRatePoint {
  s: number
  bpm: number
}

/** Apple Health's numbers for a workout: see saveWorkoutHealth. */
export type WorkoutHealth = Pick<Workout, 'activeCalories' | 'avgHeartRate' | 'maxHeartRate' | 'heartRate'>

export type WorkoutInput = Omit<Workout, 'id'>

// The API's ExercisesController.MuscleGroups, in the order the exercise list shows them.
export const MUSCLE_GROUPS = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Cardio', 'Other']

/** Cardio exercises (Running, Cycling, …) log a distance and time instead of weight and reps. */
export const isCardio = (exercise: Exercise) => exercise.muscleGroup === 'Cardio'

export type Sex = 'male' | 'female'
export type Activity = 'sedentary' | 'light' | 'active' | 'very-active'
export type Goal = 'lose' | 'maintain' | 'gain'

/** Your goals, what they were worked out from (Setup), and the Time Out unlock rules. */
export interface Profile {
  sex: Sex
  birthYear: number
  heightIn: number
  startWeight: number // pounds, when the goals were set
  activity: Activity // outside workouts
  goal: Goal
  pace: number // pounds a week
  goalWeight?: number | null // pounds; null or missing = none set
  calorieGoal: number
  proteinGoal: number // grams
  carbsGoal: number
  fatGoal: number
  fiberGoal?: number | null // at least this many grams a day; null = not tracked
  sugarLimit?: number | null // at most this many grams
  sodiumLimit?: number | null // at most this many mg
  unlockAfterWorkout: boolean
  unlockAfterMeals: number // 0 = no rule
  unlockAfterWeighIn: boolean
  unlockAfterHabits?: boolean // every habit scheduled today done
  restDayCalorieAdjust?: number // 0 or less: calories off the goal on rest days in the weekly plan, from carbs
}

/** What has to be done each day before a Time Out plan's apps unlock. */
export type UnlockRules = Pick<Profile, 'unlockAfterWorkout' | 'unlockAfterMeals' | 'unlockAfterWeighIn' | 'unlockAfterHabits'>

/**
 * A Time Out plan: apps blocked until today's goals are met, or once they've been used for the daily limit. Which apps
 * is kept by the iPhone (Apple's picker hands Forge only tokens it can't read or back up), so here it's just a count.
 */
export interface TimeOutPlan {
  id: string // made up by the app
  name: string
  goals: UnlockRules
  dailyLimitMinutes?: number | null // null or missing = no limit
  appCount: number // apps, categories, and websites chosen
}

/** A daily habit and its check-offs. */
export interface Habit {
  id: string // made up by the app
  name: string
  emoji: string
  dailyTarget: number // 1 = a check-off; 8 = "8 glasses"
  days: number // bitmask: bit 0 = Sunday … bit 6 = Saturday
  archived: boolean
  createdAt: string
  checks: { date: string; count: number }[]
  before?: { until: string; dailyTarget: number; days: number }[] // what it asked for before each change, oldest first, until (not on) that day
}

export type HabitInput = Pick<Habit, 'name' | 'emoji' | 'dailyTarget' | 'days' | 'archived'>

/** One weekday of the weekly plan (0 = Sunday … 6 = Saturday). A weekday without one is a rest day. */
export interface PlanDay {
  dayOfWeek: number
  name: string // "Push Day"
  createdAt: string // when it was first planned
  exercises: PlanExercise[]
  // One-off changes (Change, on today's card), as "YYYY-MM-DD" days:
  movedTo?: string[] // that do this workout instead of their own
  movedFrom?: string[] // on its weekday that don't do it
  until?: string // "YYYY-MM-DD", the day it became a rest day again: it's kept, so the weeks before keep the plan they had
}

/** On `date`, do `dayOfWeek`'s workout, or rest (null). Its own weekday puts it back to the usual plan. */
export interface PlanChange {
  date: string // YYYY-MM-DD
  dayOfWeek: number | null
}

export interface PlanExercise {
  exerciseId: number
  sets: number
  reps: number
}

export interface WeighIn {
  date: string // YYYY-MM-DD, your time zone
  weight: number // pounds
}

/** A day's active calories from Apple Health (the Move ring: workouts and all other moving), synced by health.ts. */
export interface ActiveEnergy {
  date: string // YYYY-MM-DD, your time zone
  kcal: number
}

/** A max you tested outside a logged workout: a weight for 1 to 10 reps on a day. */
export interface TestedMax {
  id: string // made up by the app
  exerciseId: number
  date: string // YYYY-MM-DD, your time zone
  weight: number // pounds
  reps: number
}

export type TestedMaxInput = Omit<TestedMax, 'id'>

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEALS: { id: Meal; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snacks' },
]

/** Nutrition per serving: kcal, then grams. */
export interface Nutrition {
  calories: number
  protein: number
  carbs: number
  fat: number
}

/** Fiber and sugar (grams) and sodium (mg) per serving: null or missing when unknown, which isn't the same as 0. */
export interface Micros {
  fiber?: number | null
  sugar?: number | null
  sodium?: number | null
}

/** Something you ate: a food, its serving, how many servings, and its nutrition per serving. */
export interface FoodEntry extends Nutrition, Micros {
  id: string // made up by the app, like a workout's
  date: string // YYYY-MM-DD it counts toward
  meal: Meal
  name: string
  brand?: string // a product's: two brands of a food are two foods
  serving: string // "1 cup (227 g)"
  servings: number
  source: 'manual' | 'search' | 'label' | 'photo' | 'voice'
  timesLogged?: Partial<Record<Meal, number>> // how often you've logged this food at each meal; only from getRecentFoods
}

export type FoodEntryInput = Omit<FoodEntry, 'id'>

/**
 * A food from search, per one serving. `grams`: grams (or ml) in that serving, when known, so it can be logged by
 * weight; `portions`: the household measures a generic food comes in, its serving first. `ai`: found by AI search, so
 * an estimate. `source`: where an AI food's numbers came from: its website, or "estimate".
 */
export interface FoodResult extends Nutrition, Micros {
  name: string
  brand: string | null
  serving: string
  verified: boolean // one of USDA's own measured foods
  grams?: number | null
  portions?: FoodPortion[] | null
  ai?: boolean
  source?: string
}

/** A household measure of a food: "1 cup", and how many grams that is. */
export interface FoodPortion {
  label: string
  grams: number
}

/** A day's calories and protein (what Progress charts), and the meals you logged something at. */
export interface DayTotals {
  date: string
  calories: number
  protein: number
  meals?: Meal[] // only from getFoodDays
}

/**
 * A failed request: an HTTP error with the API's own message (e.g. a validation error) when it sent one, or
 * status 0 when there was no answer at all (timed out, or no connection), with a message to show as is.
 */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Give up on a request after this long, so a stalled connection (weak gym signal) shows an error, not a spinner forever. */
export const REQUEST_TIMEOUT_MS = 15_000
export const TIMEOUT_MESSAGE = 'This is taking too long. Check your internet connection and try again.'

/** AbortSignal.timeout, which iOS has only from 16 (Forge runs on 15): aborts with a TimeoutError after `ms`. */
export function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), ms)
  return controller.signal
}

// Your data: read from and saved to this phone (store.ts). These are async like the server calls they replaced, so
// pages load them the same way (usePolling), but they answer at once and never need a connection.

// One collator for every sort, not one per comparison (localeCompare with options builds a new one each call).
const names = new Intl.Collator(undefined, { sensitivity: 'base' })
const byName = <T extends { name: string }>(list: T[]) => [...list].sort((a, b) => names.compare(a.name, b.name))

/** `list` with the item `same` picks replaced by `item` (in its place), or `item` added last. */
const upsert = <T,>(list: T[], same: (x: T) => boolean, item: T) => (list.some(same) ? list.map((x) => (same(x) ? item : x)) : [...list, item])

const notFound = () => new Error("We couldn't find that. It may have been deleted.")

// A built-in you'd already added under the same name yourself is left out: yours keeps its history, and it's one row.
export async function getExercises() {
  const yours = get('exercises')
  const named = new Set(yours.map((e) => e.name.toLowerCase()))
  return byName([...builtInExercises.filter((e) => !named.has(e.name.toLowerCase())), ...yours])
}
export async function addExercise(name: string, muscleGroup: string): Promise<Exercise> {
  const all = await getExercises()
  const trimmed = name.trim()
  if (all.some((e) => e.name.localeCompare(trimmed, undefined, { sensitivity: 'base' }) === 0)) throw new Error(`There's already an exercise called ${trimmed}.`)
  // From 10,000 up, clear of the IDs the old Forge server gave lifts you added there, which are still on phones.
  // After your own lifts only (all of them: one in an older file may lack isCustom), so the built-ins numbered from
  // 1,000,000 don't push it up.
  const exercise = { id: Math.max(9_999, ...get('exercises').map((e) => e.id)) + 1, name: trimmed, muscleGroup, isCustom: true }
  await update('exercises', (list) => [...list, exercise])
  return exercise
}

/** Newest first. */
export const getWorkouts = async () => [...get('workouts')].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
/**
 * Creates or replaces. Apple Health's numbers come only with a Health workout: editing one you logged in Forge keeps
 * any the Watch added.
 */
export async function saveWorkout(id: string, input: WorkoutInput): Promise<Workout> {
  const existing = get('workouts').find((w) => w.id === id)
  const { source, activity, activeCalories, avgHeartRate, maxHeartRate, heartRate } = input.source === 'health' || !existing ? input : existing
  const start = new Date(input.startedAt)
  // An edit keeps the one it had, wherever you are by then.
  // ponytail: a Watch workout that only comes in after a flight goes by the clock there; Health's HKTimeZone has its own.
  const startedLocal = existing?.startedAt === input.startedAt ? existing.startedLocal : `${localDate(start)}T${localTime(start)}`
  const workout: Workout = { ...input, startedLocal, id, name: input.name.trim() || 'Workout', source: source ?? 'forge', activity, activeCalories, avgHeartRate, maxHeartRate, heartRate }
  await update('workouts', (list) => upsert(list, (w) => w.id === id, workout))
  return workout
}
export const deleteWorkout = (id: string) => update('workouts', (list) => list.filter((w) => w.id !== id))
/**
 * Adds Apple Health's calories and heart rate to a workout you logged in Forge (the Watch recorded it too), and `sets`
 * with a distance or time you left out.
 */
export async function saveWorkoutHealth(id: string, health: WorkoutHealth & { sets?: WorkoutSet[] }): Promise<Workout> {
  const existing = get('workouts').find((w) => w.id === id)
  if (!existing) throw notFound()
  const workout = { ...existing, ...health }
  await update('workouts', (list) => upsert(list, (w) => w.id === id, workout))
  return workout
}

/** Your profile, or null before you've set your goals. */
export const getProfile = async () => get('profile')
export async function saveProfile(profile: Profile): Promise<Profile> {
  await set('profile', profile)
  return profile
}

/** The planned weekdays, Sunday first, with those made rest days since. plan.ts says which count on a day. */
export const getPlan = async () => [...get('plan')].sort((a, b) => a.dayOfWeek - b.dayOfWeek)
export async function savePlanDay(day: number, plan: { name: string; exercises: PlanExercise[] }): Promise<PlanDay> {
  const planned = (d: PlanDay) => d.dayOfWeek === day && !d.until
  const existing = get('plan').find(planned)
  const planDay = { ...existing, dayOfWeek: day, name: plan.name.trim(), exercises: plan.exercises, createdAt: existing?.createdAt ?? new Date().toISOString() }
  await update('plan', (list) => upsert(list, planned, planDay))
  return planDay
}
/** Changes single days, all in one save, and leaves the weekly plan alone. */
export const changePlan = (changes: PlanChange[]) => update('plan', (list) => withChanges(list, changes))
/** Ends a weekday's plan today, leaving the weeks before as they were. One planned only today just goes. */
export const makeRestDay = (day: number) => {
  const today = localDate(new Date())
  return update('plan', (list) =>
    list
      .map((d) => (d.dayOfWeek === day && !d.until ? { ...d, exercises: [], until: today } : d))
      .filter((d) => d.until !== localDate(new Date(d.createdAt))),
  )
}

/** Every habit, archived ones too, in the order they were added. */
export const getHabits = async () => [...get('habits')].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
/** Creates the habit or updates it; its check-offs stay, and the days so far go by the target and weekdays they had. */
export async function saveHabit(id: string, input: HabitInput): Promise<Habit> {
  const existing = get('habits').find((h) => h.id === id)
  const today = localDate(new Date())
  let before = existing?.before
  // Changed again the same day, the first change says all there is to: what it asked for until today.
  if (existing && (existing.dailyTarget !== input.dailyTarget || existing.days !== input.days) && before?.at(-1)?.until !== today)
    before = [...(before ?? []), { until: today, dailyTarget: existing.dailyTarget, days: existing.days }]
  const habit = { ...(existing ?? { id, createdAt: new Date().toISOString(), checks: [] }), ...input, name: input.name.trim(), emoji: input.emoji.trim(), before }
  await update('habits', (list) => upsert(list, (h) => h.id === id, habit))
  return habit
}
export const deleteHabit = (id: string) => update('habits', (list) => list.filter((h) => h.id !== id))
/** How many times a habit was done on a day; 0 clears the day. */
export const checkHabit = (id: string, date: string, count: number) =>
  update('habits', (list) =>
    list.map((h) => {
      if (h.id !== id) return h
      const others = h.checks.filter((c) => c.date !== date)
      return { ...h, checks: (count > 0 ? [...others, { date, count }] : others).sort((a, b) => a.date.localeCompare(b.date)) }
    }),
  )

/** Screen Time watches at most about 20 schedules for an app, and each plan uses one. */
export const MAX_TIMEOUT_PLANS = 10
/** In the order they were made. */
export const getTimeOutPlans = async () => get('timeoutPlans')
export async function saveTimeOutPlan(plan: TimeOutPlan): Promise<TimeOutPlan> {
  const plans = get('timeoutPlans')
  if (plans.length >= MAX_TIMEOUT_PLANS && !plans.some((p) => p.id === plan.id)) throw new Error(`You can have up to ${MAX_TIMEOUT_PLANS} plans.`)
  const saved = { ...plan, name: plan.name.trim() || 'Time Out' }
  await update('timeoutPlans', (list) => upsert(list, (p) => p.id === plan.id, saved))
  return saved
}
export const deleteTimeOutPlan = (id: string) => update('timeoutPlans', (list) => list.filter((p) => p.id !== id))

/** Oldest first, ready to chart. */
export const getWeighIns = async () => [...get('weighIns')].sort((a, b) => a.date.localeCompare(b.date))
/** That day's weight (adds it, or replaces it). */
export const saveWeighIn = (date: string, weight: number) => update('weighIns', (list) => upsert(list, (w) => w.date === date, { date, weight }))

/** The days from `from` to `to` with Apple Watch data, oldest first. */
export const activityPath = (from: string, to: string) => `/activity?from=${from}&to=${to}`
export const getActivity = async (from: string, to: string) =>
  get('activity')
    .filter((a) => a.date >= from && a.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
export async function saveActivity(date: string, kcal: number): Promise<ActiveEnergy> {
  await update('activity', (list) => upsert(list, (a) => a.date === date, { date, kcal }))
  return { date, kcal }
}

/** Newest first; on the same day, the one saved last first. */
export const getMaxes = async () => [...get('maxes')].reverse().sort((a, b) => b.date.localeCompare(a.date))
export async function saveMax(id: string, input: TestedMaxInput): Promise<TestedMax> {
  const max = { ...input, id }
  await update('maxes', (list) => upsert(list, (m) => m.id === id, max))
  return max
}
export const deleteMax = (id: string) => update('maxes', (list) => list.filter((m) => m.id !== id))

// Foods you log lately, kept for one tap to log again: enough for "recent" and "most often".
const RECENT_ENTRIES = 300
const RECENT_FOODS = 100

/** A day's entries, in the order they were logged. */
export const foodLogPath = (date: string) => `/food-log?date=${date}`
export const getFoodLog = async (date: string) => get('foodLog').filter((f) => f.date === date)
/** Each day's totals from `from` to `to`, oldest first (days with nothing logged are left out). */
export const foodDaysPath = (from: string, to: string) => `/food-log/days?from=${from}&to=${to}`
export async function getFoodDays(from: string, to: string): Promise<DayTotals[]> {
  const days = new Map<string, Required<DayTotals>>()
  for (const f of get('foodLog')) {
    if (f.date < from || f.date > to) continue
    const day = days.get(f.date) ?? { date: f.date, calories: 0, protein: 0, meals: [] }
    days.set(f.date, { date: f.date, calories: day.calories + f.calories * f.servings, protein: day.protein + f.protein * f.servings, meals: [...new Set([...day.meals, f.meal])] })
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
}
/**
 * The foods you logged lately, each once, newest first: one tap to log again. Each says how many times you logged it
 * at each meal, so the ones you eat most at a meal can go first.
 */
export async function getRecentFoods(): Promise<FoodEntry[]> {
  const foods = new Map<string, FoodEntry>()
  for (const entry of get('foodLog').slice(-RECENT_ENTRIES).reverse()) {
    const key = `${entry.name}\n${entry.brand ?? ''}\n${entry.serving}`.toLowerCase()
    const food = foods.get(key) ?? (foods.size < RECENT_FOODS ? { ...entry, timesLogged: {} } : undefined)
    if (food) foods.set(key, { ...food, timesLogged: { ...food.timesLogged, [entry.meal]: (food.timesLogged?.[entry.meal] ?? 0) + 1 } })
  }
  return [...foods.values()]
}
/** Everything you've logged, oldest first (Export My Data). */
export const getAllFoodLog = async () => [...get('foodLog')].sort((a, b) => a.date.localeCompare(b.date))
/** Logs an entry, or replaces it (in its place). */
export async function saveFoodEntry(id: string, input: FoodEntryInput): Promise<FoodEntry> {
  const entry: FoodEntry = { ...input, id, name: input.name.trim(), serving: input.serving.trim() || '1 serving', source: input.source ?? 'manual' }
  await update('foodLog', (list) => upsert(list, (f) => f.id === id, entry))
  return entry
}
export const deleteFoodEntry = (id: string) => update('foodLog', (list) => list.filter((f) => f.id !== id))

/** A meal you eat often, saved to log again in one tap. */
export interface SavedMeal {
  id: string // made up by the app
  name: string // "Usual breakfast"
  items: MealItem[]
}

/** A food in a saved meal: a food log entry without its day and meal. */
export type MealItem = Pick<FoodEntry, 'name' | 'brand' | 'serving' | 'servings' | 'calories' | 'protein' | 'carbs' | 'fat' | 'fiber' | 'sugar' | 'sodium'>

/** By name. */
export const getSavedMeals = async () => byName(get('savedMeals'))
export async function saveSavedMeal(id: string, input: Omit<SavedMeal, 'id'>): Promise<SavedMeal> {
  const meal = { ...input, id, name: input.name.trim() }
  await update('savedMeals', (list) => upsert(list, (m) => m.id === id, meal))
  return meal
}
export const deleteSavedMeal = (id: string) => update('savedMeals', (list) => list.filter((m) => m.id !== id))

/** A workout you do often ("Push A"), saved from a finished one to start again in one tap. */
export interface Routine {
  id: string // made up by the app
  name: string
  sets: WorkoutSet[] // exercise by exercise, as in a workout
  editedAt?: string // ISO, when you last changed it by hand or did the workout it's from: its own weights count until you next do it (currentRoutine)
}

/** By name. */
export const getRoutines = async () => byName(get('routines'))
export async function saveRoutine(id: string, input: Omit<Routine, 'id'>): Promise<Routine> {
  const routine = { ...input, id, name: input.name.trim() }
  await update('routines', (list) => upsert(list, (r) => r.id === id, routine))
  return routine
}
/** Workouts started from it stay. */
export const deleteRoutine = (id: string) => update('routines', (list) => list.filter((r) => r.id !== id))

export const isNative = Capacitor.isNativePlatform()

// randomUUID needs HTTPS; getRandomValues also works over plain HTTP (e.g. testing on a phone over Wi-Fi).
export const randomId = () =>
  crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
