import { Capacitor, registerPlugin } from '@capacitor/core'
import { deleteWorkout, getActivity, getExercises, getWeighIns, saveActivity, saveWeighIn, saveWorkout, saveWorkoutHealth, type Exercise, type HeartRatePoint, type WeighIn, type Workout, type WorkoutHealth, type WorkoutInput, type WorkoutSet } from './api'
import { read, readJson, write } from './cache'
import { addDays, localDate } from './dates'
import { loadDraft } from './draft'
import { get } from './store'
import { workoutLength } from './workouts'

/** A workout from Apple Health (plugins/health), recorded by the Apple Watch or another app. Times in ms since 1970. */
export interface WatchWorkout {
  uuid: string
  activity: string // 'running', 'walking', 'cycling', 'rowing', 'elliptical', 'strength', 'hiit', 'stairs', 'swimming', 'yoga', 'other'
  start: number
  end: number
  source: string // the app that recorded it, e.g. "Workout" (the Watch's) or "Strava"
  activeCalories?: number
  distanceMiles?: number
  avgHeartRate?: number
  maxHeartRate?: number
}

/** A day's reading from Apple Health: its total (steps), average (heart rate), or latest (weight). */
export interface HealthDay {
  date: string // YYYY-MM-DD, your time zone
  value: number
}

/** A stretch of sleep as Health keeps it. Times in ms since 1970; `value` is the stage (see ASLEEP). */
export interface SleepSample {
  start: number
  end: number
  value: number
}

// What `daily` can read, by HealthKit's names: active calories (kcal), steps, heart rate (bpm), heart rate variability
// (ms), and weight (lb).
type DailyType = 'activeEnergy' | 'stepCount' | 'heartRate' | 'heartRateVariabilitySDNN' | 'bodyMass'

// The native side: plugins/health. Read-only; Forge never writes to Apple Health.
const Health = registerPlugin<{
  isAvailable(): Promise<{ available: boolean }>
  requestAccess(): Promise<void>
  needsAccess(): Promise<{ needed: boolean }>
  workouts(options: { since: number }): Promise<{ workouts: WatchWorkout[] }>
  heartRate(options: { start: number; end: number }): Promise<{ points: HeartRatePoint[] }>
  daily(options: { type: DailyType; from: string; to: string; untilHour?: number }): Promise<{ days: HealthDay[] }> // with untilHour, a reading for each hour from midnight to then
  sleep(options: { from: string; to: string }): Promise<{ samples: SleepSample[] }>
}>('Health')

const CONNECTED_KEY = 'forge.healthConnected'
const SYNCED_KEY = 'forge.healthSyncedAt'
const SEEN_KEY = 'forge.healthSeen' // Apple Health workout IDs already brought in, so one you delete in Forge stays deleted
const HEART_RATE_FAILED_KEY = 'forge.healthHeartRateFailed' // the workout whose heart rate failed to read last sync
/** Home's Connect card was dismissed with Not Now (HealthSettings.tsx). */
export const HEALTH_PROMPT_KEY = 'forge.healthPromptDismissed'
const FIRST_SYNC_DAYS = 30
const EVERY_MS = 60_000

/** Apple Health is only on the iPhone app. */
export const healthSupported = () => Capacitor.getPlatform() === 'ios'
export const healthConnected = () => healthSupported() && read(CONNECTED_KEY) === '1'
export const lastHealthSync = () => Number(read(SYNCED_KEY)) || undefined

/** Shows Apple Health's permission sheet, then brings in your recent workouts. Resolves to how many came in. */
export async function connectHealth(): Promise<number> {
  if (!(await Health.isAvailable()).available) throw new Error("Apple Health isn't available on this iPhone.")
  await Health.requestAccess()
  write(CONNECTED_KEY, '1')
  return syncHealth(true)
}

/** Whether Health has something to ask you about: what Forge started reading after you connected, like sleep. */
export const healthNeedsAccess = () => Health.needsAccess().then((r) => r.needed)

/** Shows Apple Health's permission sheet for what it hasn't asked about yet. Resolves whatever you allow. */
export const requestHealthAccess = () => Health.requestAccess()

/** Stops bringing in Apple Health data on this phone. What came in stays; Health's own switch is in Health → Sharing. */
export function disconnectHealth() {
  write(CONNECTED_KEY, null)
  write(SYNCED_KEY, null)
  write(HEART_RATE_FAILED_KEY, null)
}

/**
 * After Restore from Backup: the Watch workouts the backup has count as brought in, and the next sync looks back again
 * (as far as a first sync does), so ones done since the backup was made come back.
 */
export function healthRestored(workouts: Workout[]) {
  write(SYNCED_KEY, null)
  write(SEEN_KEY, JSON.stringify(workouts.filter((w) => w.source === 'health').map((w) => w.id)))
}

/** After Erase All Data: forget everything about Apple Health on this phone, too. */
export function forgetHealth() {
  disconnectHealth()
  write(SEEN_KEY, null)
  write(HEALTH_PROMPT_KEY, null)
}

// Apple Health activities that are one of Forge's built-in cardio exercises.
const CARDIO_EXERCISE: Record<string, string> = {
  running: 'Running',
  walking: 'Walking',
  cycling: 'Cycling',
  rowing: 'Rowing (Machine)',
  elliptical: 'Elliptical (Machine)',
  stairs: 'Stair Climber (Machine)',
  swimming: 'Swimming',
}
const NAMES: Record<string, string> = {
  running: 'Run',
  walking: 'Walk',
  cycling: 'Ride',
  rowing: 'Row',
  elliptical: 'Elliptical',
  strength: 'Strength Training',
  hiit: 'HIIT',
  stairs: 'Stair Climbing',
  swimming: 'Swim',
  yoga: 'Yoga',
}

/**
 * The workout you logged in Forge that an Apple Health workout is the same session as: they overlap by at least half
 * of the shorter one. Workouts that came from Health themselves don't count.
 */
export function matchWorkout(watch: Pick<WatchWorkout, 'start' | 'end'>, workouts: Workout[]): Workout | undefined {
  let best: { workout: Workout; overlap: number } | undefined
  for (const workout of workouts) {
    if (workout.source === 'health') continue
    const [start, end] = [Date.parse(workout.startedAt), Date.parse(workout.finishedAt)]
    const overlap = Math.min(end, watch.end) - Math.max(start, watch.start)
    if (overlap > 0 && overlap >= Math.min(end - start, watch.end - watch.start) / 2 && (!best || overlap > best.overlap)) best = { workout, overlap }
  }
  return best?.workout
}

const hasWatchNumbers = (w: WorkoutHealth) => (w.activeCalories ?? w.avgHeartRate ?? w.maxHeartRate ?? undefined) !== undefined

const AMOUNTS = ['distance', 'durationSeconds'] as const
type Amount = (typeof AMOUNTS)[number]

/**
 * Whether the Watch was left running after its run, swim, …: through the rest of your workout, or for long after you
 * finished. Its time and distance aren't the run's then.
 */
function leftRunning(watch: Workout, yours: Workout): boolean {
  const length = workoutLength(yours)
  const untilYouFinished = Date.parse(yours.finishedAt) - Date.parse(watch.startedAt)
  const onlyThis = yours.sets.every((s) => s.exerciseId === watch.sets[0]?.exerciseId)
  return workoutLength(watch) > (onlyThis ? Math.max(length, untilYouFinished) / 0.8 : length * 0.9)
}

/**
 * Your sets, with the Watch's distance or time for a run, swim, … you typed only the other of, if what you typed is
 * within 20% of the Watch's. Intervals stay as they are: there's no telling how much of it each one was. So does a set
 * without a time when the Watch was left running.
 */
function fillFromWatch(yours: Workout, watch: Workout): WorkoutSet[] {
  return yours.sets.map((set) => {
    const its = watch.sets.find((s) => s.exerciseId === set.exerciseId)
    if (!its || yours.sets.filter((s) => s.exerciseId === set.exerciseId).length > 1) return set
    if (AMOUNTS.some((amount) => set[amount] && its[amount] && Math.abs(set[amount] - its[amount]) > its[amount] * 0.2)) return set
    if (!set.durationSeconds && leftRunning(watch, yours)) return set
    return { ...set, distance: set.distance ?? its.distance, durationSeconds: set.durationSeconds ?? its.durationSeconds }
  })
}

/**
 * Whether a Watch workout is the session you logged (`yours`, see fillFromWatch), not something else you did in the
 * middle of it. A run is, when yours has it, in one set or several, unless that's under half of its distance and its time:
 * a warm-up mile isn't the three you ran later. One without either is, when the Watch recorded lifting, maybe as "Other":
 * yoga isn't in your sets.
 *
 * Only its calories and heart rate join yours. So one that's in already (not `isNew`) goes only if yours has at least 80%
 * of both, and "Other" never does.
 */
function sameSession(watch: Workout, yours: Workout, isNew: boolean): boolean {
  if (!watch.sets.length) return watch.activity === 'strength' || watch.activity === 'hiit' || (isNew && watch.activity === 'other')
  return watch.sets.every((set) => {
    const mine = yours.sets.filter((s) => s.exerciseId === set.exerciseId)
    const logged = (amount: Amount) => mine.reduce((total, s) => total + (s[amount] ?? 0), 0)
    const has = (share: number) => (amount: Amount) => logged(amount) >= (set[amount] ?? 0) * share
    if (!isNew) return AMOUNTS.every(has(0.8))
    const inBoth = AMOUNTS.filter((amount) => set[amount] && logged(amount))
    return mine.length > 0 && (inBoth.length === 0 || inBoth.some(has(0.5)) || leftRunning(watch, yours))
  })
}

/** The workout you logged that a Watch workout, as Forge saves it, is the same session as (see matchWorkout). */
const yoursOf = (watch: Workout) => matchWorkout({ start: Date.parse(watch.startedAt), end: Date.parse(watch.finishedAt) }, get('workouts'))

/**
 * Puts a Watch workout where it belongs, so one session is one workout: its calories and heart rate go to the one you
 * logged in Forge at the same time, or else it's one of its own. One that's in already (not `isNew`) came before you
 * finished yours, and goes once it has joined it. Numbers yours has already are never written over; both stay then.
 */
function placeWatchWorkout(watch: Workout, isNew: boolean): Promise<unknown>[] {
  const match = yoursOf(watch)
  const yours = match && { ...match, sets: fillFromWatch(match, watch) }
  if (yours && !hasWatchNumbers(yours) && sameSession(watch, yours, isNew)) {
    const { activeCalories, avgHeartRate, maxHeartRate, heartRate } = watch
    const joined = saveWorkoutHealth(yours.id, { sets: yours.sets, activeCalories, avgHeartRate, maxHeartRate, heartRate })
    return isNew ? [joined] : [joined, deleteWorkout(watch.id)]
  }
  return isNew ? [saveWorkout(watch.id, watch)] : []
}

/**
 * Heart rate the API takes: 30–250 bpm, at most 600 points (every other one past that), with average and max from
 * the points when Health had no summary.
 */
export function workoutHealth(watch: WatchWorkout, points: HeartRatePoint[]): WorkoutHealth {
  let curve = points.filter((p) => p.bpm >= 30 && p.bpm <= 250)
  while (curve.length > 600) curve = curve.filter((_, i) => i % 2 === 0)
  const inRange = (bpm: number | undefined) => (bpm !== undefined && bpm >= 30 && bpm <= 250 ? Math.round(bpm) : null)
  const average = curve.length ? curve.reduce((sum, p) => sum + p.bpm, 0) / curve.length : undefined
  return {
    activeCalories: watch.activeCalories !== undefined ? Math.min(5000, Math.max(0, Math.round(watch.activeCalories))) : null,
    avgHeartRate: inRange(watch.avgHeartRate ?? average),
    maxHeartRate: inRange(watch.maxHeartRate ?? (curve.length ? Math.max(...curve.map((p) => p.bpm)) : undefined)),
    heartRate: curve,
  }
}

/**
 * An Apple Health workout as a Forge workout: a run, walk, ride, row, swim, or session on the elliptical or stairs is one
 * cardio set (its distance and time); anything else, like strength training, has no sets (the Watch doesn't record them).
 */
export function toForgeWorkout(watch: WatchWorkout, exercises: Exercise[], points: HeartRatePoint[]): WorkoutInput {
  const cardio = exercises.find((e) => !e.isCustom && e.name === CARDIO_EXERCISE[watch.activity])
  const seconds = Math.round((watch.end - watch.start) / 1000)
  const miles = watch.distanceMiles && watch.distanceMiles > 0 ? Math.min(1000, Math.round(watch.distanceMiles * 100) / 100) : null
  return {
    name: NAMES[watch.activity] ?? 'Workout',
    startedAt: new Date(watch.start).toISOString(),
    finishedAt: new Date(watch.end).toISOString(),
    sets: cardio && seconds > 0 ? [{ exerciseId: cardio.id, weight: 0, reps: 0, distance: miles, durationSeconds: Math.min(86_400, seconds) }] : [],
    source: 'health',
    activity: watch.activity,
    ...workoutHealth(watch, points),
  }
}

// The sleep stages that are sleep: 1 asleep (from apps and Watches that don't record stages), 3 core, 4 deep, 5 REM; not
// 0 in bed or 2 awake. Health's raw numbers, so the plugin needs no checks for iOS 16, which added the stages.
const ASLEEP = new Set([1, 3, 4, 5])

/**
 * Minutes asleep each night, by the day you woke up, oldest first. The Watch, the iPhone, and other apps can each record
 * the same night, so overlapping stretches are merged before they're added up. A night runs from 6 PM to 6 PM, so sleep
 * before a wake-up before midnight still counts toward the morning after.
 * ponytail: naps count as sleep (after 6 PM, toward the next morning); split them out by time of day if that misleads.
 */
export function sleepByNight(samples: SleepSample[]): HealthDay[] {
  const asleep = samples.filter((s) => ASLEEP.has(s.value) && s.end > s.start).sort((a, b) => a.start - b.start) // an app can write an end before its start
  const merged: { start: number; end: number }[] = []
  for (const { start, end } of asleep) {
    const last = merged.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else merged.push({ start, end })
  }
  const minutes = new Map<string, number>()
  for (const { start, end } of merged) {
    const night = localDate(new Date(end + 6 * 3_600_000))
    minutes.set(night, (minutes.get(night) ?? 0) + (end - start) / 60_000)
  }
  return [...minutes].map(([date, value]) => ({ date, value }))
}

/** A recovery measure today against your usual: the average of the 30 days before it, ± 1 standard deviation. */
export interface RecoveryReading {
  today: number
  low: number
  average: number
  high: number
}

/** Today's recovery verdict and the readings behind it. */
export interface Recovery {
  verdict?: 'Ready' | 'Normal' | 'Take it easy' // none without either reading
  hrv?: RecoveryReading // heart rate variability, ms
  heartRate?: RecoveryReading // bpm
}

/**
 * How recovered you look today, from last night's heart rate variability (HRV, higher is better) and heart rate (lower
 * is better), each against your usual (see healthNights). "Take it easy" when either is outside your usual on the bad
 * side, "Ready" when both are at least as good as average, otherwise "Normal". Either one alone is enough.
 * ponytail: a heuristic, not a medical score; compare a 3-day average instead of today if the label flips too often.
 */
export function recovery(days: { hrv: HealthDay[]; heartRate: HealthDay[] }, today: string): Recovery {
  const hrv = recoveryReading(days.hrv, today, { log: true, minDeviation: 0.05 })
  const heartRate = recoveryReading(days.heartRate, today, { minDeviation: 2 })
  if (!hrv && !heartRate) return {}
  const takeItEasy = (hrv && hrv.today < hrv.low) || (heartRate && heartRate.today > heartRate.high)
  const ready = (!hrv || hrv.today >= hrv.average) && (!heartRate || heartRate.today <= heartRate.average)
  return { verdict: takeItEasy ? 'Take it easy' : ready ? 'Ready' : 'Normal', hrv, heartRate }
}

/**
 * Today's reading against the 30 days before it, which need at least 14 readings: their average ± 1 standard deviation,
 * worked out in log space with `log` (HRV is skewed: good days run further above average than bad days fall below), and
 * never narrower than ± `minDeviation` there, so a very steady month doesn't make an ordinary day look unusual.
 */
function recoveryReading(days: HealthDay[], today: string, { log = false, minDeviation }: { log?: boolean; minDeviation: number }): RecoveryReading | undefined {
  const reading = days.find((d) => d.date === today)
  const month = days.filter((d) => d.date >= addDays(today, -30) && d.date < today).map((d) => (log ? Math.log(d.value) : d.value))
  if (!reading || month.length < 14) return undefined
  const average = month.reduce((sum, v) => sum + v, 0) / month.length
  const deviation = Math.max(minDeviation, Math.sqrt(month.reduce((sum, v) => sum + (v - average) ** 2, 0) / month.length))
  const unlog = (v: number) => (log ? Math.exp(v) : v)
  return { today: reading.value, low: unlog(average - deviation), average: unlog(average), high: unlog(average + deviation) }
}

/**
 * Weights from Health (a smart scale, or typed into Health) for days without a weigh-in in Forge, rounded to 0.1 lb
 * like one you type, and only 50 to 1,000 lb, as the API takes. A weight you typed in Forge is never replaced, and
 * bringing them in again adds nothing.
 */
export function newWeighIns(scale: HealthDay[], saved: WeighIn[]): WeighIn[] {
  const weighed = new Set(saved.map((w) => w.date))
  return scale
    .filter((day) => !weighed.has(day.date))
    .map((day) => ({ date: day.date, weight: Math.round(day.value * 10) / 10 }))
    .filter((w) => w.weight >= 50 && w.weight <= 1000)
}

let syncing: Promise<number> | undefined

/**
 * Brings in Apple Health workouts since the last sync (the last 30 days the first time): one that's the same session
 * as a workout you logged in Forge adds its calories and heart rate to it; any other becomes a workout of its own,
 * saved under Apple Health's ID so it's never added twice (see placeWatchWorkout). Then the last week's active calories,
 * for the calorie budget (see dayBudget), and the last 30 days' weights from a smart scale, as weigh-ins on days without
 * one. Runs when the app opens or comes back (at most once a minute: a Watch workout can be what unlocks Time Out), and with `force` once you've saved a workout and
 * from Settings → Sync Now. Resolves to how many workouts came in or got Watch data.
 */
export function syncHealth(force = false): Promise<number> {
  if (!healthConnected()) return Promise.resolve(0)
  if (!force && Date.now() - (lastHealthSync() ?? 0) < EVERY_MS) return Promise.resolve(syncing ?? 0)
  syncing ??= sync().finally(() => (syncing = undefined))
  return syncing
}

async function sync(): Promise<number> {
  const startedAt = Date.now()
  // A week of overlap: a Watch out of the phone's reach, or out of battery, hands its workouts over days after they ended.
  const last = lastHealthSync()
  const since = last ? last - 7 * 86_400_000 : startedAt - FIRST_SYNC_DAYS * 86_400_000
  const [{ workouts: watch }, exercises] = await Promise.all([Health.workouts({ since }), getExercises()])
  const seen = new Set(readJson<string[]>(SEEN_KEY) ?? [])
  const failedBefore = read(HEART_RATE_FAILED_KEY)
  const fresh: { w: WatchWorkout; id: string; points: HeartRatePoint[] }[] = []
  for (const w of watch) {
    const id = w.uuid.toLowerCase()
    // Already in (Health can list one twice), still going, or ending before it starts (another app's mistake).
    if (seen.has(id) || w.end > startedAt || !(w.end > w.start)) continue
    seen.add(id)
    // With no sync before this one, after a restore, Health also lists those that joined yours before: they're in already.
    const joined = last ? undefined : matchWorkout(w, get('workouts'))
    if (joined && hasWatchNumbers(joined)) continue
    const points = await Health.heartRate({ start: w.start, end: w.end }).then(
      (r) => r.points,
      (error) => {
        // A heart rate that won't read fails the sync, to try again next time (the phone locked partway, say). Failing
        // again, its workout comes in without it, so one workout can't hold up every sync after it.
        if (failedBefore === id || !healthConnected()) return []
        write(HEART_RATE_FAILED_KEY, id)
        throw error
      },
    )
    fresh.push({ w, id, points })
  }
  // Disconnected, or everything erased, while this waited for Health or a save: from then on it saves nothing.
  if (!healthConnected()) return 0
  // Saving an edit puts back the sets it opened with, so what belongs to the workout you're editing waits until you have.
  const editing = loadDraft()?.id
  const waits = (w: Workout) => editing !== undefined && yoursOf(w)?.id === editing
  const incoming: Workout[] = []
  for (const { w, id, points } of fresh) {
    const workout = { id, ...toForgeWorkout(w, exercises, points) }
    if (waits(workout)) seen.delete(id)
    else incoming.push(workout)
  }
  // Watch workouts already in, from the time of one of yours that has no Watch numbers. Times are compared as they're
  // saved, as text: reading them all as dates, for each Watch workout, would hold up the app after a few years.
  const bare = get('workouts').filter((w) => w.source !== 'health' && !hasWatchNumbers(w))
  const early = get('workouts').filter((w) => w.source === 'health' && bare.some((b) => b.startedAt < w.finishedAt && b.finishedAt > w.startedAt) && !waits(w))
  // The longest first, so a cooldown doesn't take the place of the lifts before it. Saved all together, with nothing
  // awaited in between: store.ts writes changes made together as one write of the file, not one each (a first sync can
  // bring in dozens). The same for the calories and weights below.
  await Promise.all([...incoming, ...early].sort((a, b) => workoutLength(b) - workoutLength(a)).flatMap((w) => placeWatchWorkout(w, incoming.includes(w))))
  if (!healthConnected()) return 0
  write(SEEN_KEY, JSON.stringify([...seen].slice(-500))) // ponytail: the last 500 is plenty for a week of overlap
  if (incoming.length === fresh.length) write(SYNCED_KEY, String(startedAt)) // one that waits stays within reach
  write(HEART_RATE_FAILED_KEY, null)

  // Active calories for the last week: today's grows all day, and the Watch can hand over a day's calories late. Only
  // days that changed are saved.
  const to = localDate(new Date(startedAt))
  const from = addDays(to, -6)
  const [days, saved] = await Promise.all([healthActiveEnergy(from, to), getActivity(from, to)])
  if (!healthConnected()) return 0
  await Promise.all(
    days.flatMap((day) => {
      const kcal = Math.min(10_000, Math.round(day.value))
      return kcal <= 0 || saved.find((s) => s.date === day.date)?.kcal === kcal ? [] : [saveActivity(day.date, kcal)]
    }),
  )

  // Weights from the last 30 days, so a scale that syncs late, or a weigh-in from before you allowed weight, still
  // comes in.
  const [scale, weighIns] = await Promise.all([healthDaily('bodyMass', addDays(to, -29), to), getWeighIns()])
  if (!healthConnected()) return 0
  await Promise.all(newWeighIns(scale, weighIns).map((w) => saveWeighIn(w.date, w.weight)))
  return incoming.length
}

/** Each day's reading of `type` from Apple Health, `from` to `to` (YYYY-MM-DD); days without one are left out. */
export const healthDaily = (type: DailyType, from: string, to: string) => Health.daily({ type, from, to }).then((r) => r.days)

/** The hour a night's readings end. Until then last night isn't over, and there's nothing to compare it with. */
export const NIGHT_ENDS = 6

/**
 * Each night's reading of `type`, midnight to 6 AM: the middle one of its hours, so an hour up (a late night, an early
 * workout) doesn't decide it. The same hours every day, so a day that's only begun is never compared with whole ones.
 * ponytail: on night shifts those are working hours; go by Health's sleep times if someone needs that.
 */
export async function healthNights(type: DailyType, from: string, to: string): Promise<HealthDay[]> {
  const { days: hours } = await Health.daily({ type, from, to, untilHour: NIGHT_ENDS })
  const nights = new Map<string, number[]>()
  for (const { date, value } of hours) nights.set(date, [...(nights.get(date) ?? []), value])
  return [...nights].map(([date, values]) => {
    values.sort((a, b) => a - b)
    return { date, value: (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2 }
  })
}

/** Active calories (Move ring) per day from Apple Health, for `from` to `to` (YYYY-MM-DD). */
export const healthActiveEnergy = (from: string, to: string) => healthDaily('activeEnergy', from, to)

/** Minutes asleep each night from `from` to `to` (YYYY-MM-DD), by the day you woke up (see sleepByNight). */
export const healthSleep = (from: string, to: string) => Health.sleep({ from, to }).then((r) => sleepByNight(r.samples).filter((night) => night.date >= from && night.date <= to))
