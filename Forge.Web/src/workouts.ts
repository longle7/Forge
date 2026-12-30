import type { SetKind, Workout, WorkoutSet } from './api'
import { workoutDay } from './dates'
import { fromInput, LOAD_STEP, loadUnit, toDisplay, unitLabel, weightStep, type Unit } from './units'

/**
 * A workout's sets, one group for each exercise as it was done. Sets are saved exercise by exercise (see toWorkout), so
 * a group ends where the exercise or its superset changes, and an exercise done twice shows twice.
 */
export function groupSets(sets: WorkoutSet[]): { exerciseId: number; sets: WorkoutSet[] }[] {
  const groups: { exerciseId: number; sets: WorkoutSet[] }[] = []
  for (const set of sets) {
    const group = groups.at(-1)
    // null (from the API) and missing (made in the app) both mean "not in a superset".
    if (group?.exerciseId === set.exerciseId && (group.sets[0].superset ?? null) === (set.superset ?? null)) group.sets.push(set)
    else groups.push({ exerciseId: set.exerciseId, sets: [set] })
  }
  return groups
}

/** Each exercise in `sets` once, by name, in the order first done. */
export const exerciseNames = (sets: WorkoutSet[], names: Map<number, string>) => [...new Set(sets.map((s) => s.exerciseId))].map((id) => names.get(id) ?? 'Exercise')

/** Estimated one-rep max (Epley): what 8 reps at 135 lb says you could lift once (171 lb). */
export const oneRepMax = (weight: number, reps: number) => (reps === 1 ? weight : weight * (1 + reps / 30))

/** A cardio set: a distance and/or a time instead of weight and reps. */
export const isCardioSet = (set: WorkoutSet) => set.distance != null || set.durationSeconds != null

/** A warm-up set: it only gets you ready, so PRs, maxes, and totals leave it out. */
export const isWarmup = (set: Pick<WorkoutSet, 'kind'>) => set.kind === 'warmup'

/** What a set is for: warm-ups and drop sets have lighter weights of their own; every other set is a working set. */
export const role = (set: Pick<WorkoutSet, 'kind'>) => (set.kind === 'warmup' || set.kind === 'drop' ? set.kind : 'working')

/** A set to estimate a 1-rep max from: weighted, not cardio, and not a warm-up. */
export const isLift = (set: WorkoutSet) => set.weight > 0 && !isCardioSet(set) && !isWarmup(set)

/**
 * How a set ranks for records: its estimated 1RM, its reps for a bodyweight set, or for cardio its distance, so a cardio
 * PR is your longest one. Cardio without a distance goes by its time, below 0 and so below any with one.
 * ponytail: bodyweight sets score by reps, so mixing those with weighted sets of one exercise can mislabel PRs.
 */
const score = (set: WorkoutSet) =>
  isCardioSet(set) ? set.distance || -1 / (set.durationSeconds || 1) : set.weight > 0 ? oneRepMax(set.weight, set.reps) : set.reps

/** Whether a score beats the best before it. A first distance doesn't: there were only times. */
const isRecord = (value: number, best: number | undefined) => best !== undefined && value > best && (value > 0) === (best > 0)

/** A copy, oldest first. Each start is read once, not on every comparison. */
export function oldestFirst(workouts: Workout[]): Workout[] {
  const start = new Map(workouts.map((w) => [w, Date.parse(w.startedAt)]))
  return [...workouts].sort((a, b) => start.get(a)! - start.get(b)!)
}

/**
 * Each workout's PRs (the set objects themselves): for every exercise, the workout's best set when it beats all
 * earlier workouts. The first time you do an exercise isn't a PR (there's nothing to beat).
 */
export function personalRecords(workouts: Workout[]): Map<string, Set<WorkoutSet>> {
  const best = new Map<number, number>() // exerciseId → best score so far
  const records = new Map<string, Set<WorkoutSet>>()
  for (const workout of oldestFirst(workouts)) {
    const top = new Map<number, number>() // exerciseId → index of this workout's best set
    workout.sets.forEach((set, i) => {
      const t = top.get(set.exerciseId)
      if (!isWarmup(set) && (t === undefined || score(set) > score(workout.sets[t]))) top.set(set.exerciseId, i)
    })
    const prs = new Set<WorkoutSet>()
    for (const [exerciseId, i] of top) {
      const previous = best.get(exerciseId)
      const value = score(workout.sets[i])
      if (isRecord(value, previous)) prs.add(workout.sets[i])
      if (previous === undefined || value > previous) best.set(exerciseId, value)
    }
    records.set(workout.id, prs)
  }
  return records
}

/** An exercise's best set ever (by estimated 1RM, or reps for bodyweight), and the workout it was in. */
export function bestSet(workouts: Workout[], exerciseId: number): { set: WorkoutSet; workout: Workout } | undefined {
  let best: { set: WorkoutSet; workout: Workout } | undefined
  for (const workout of workouts) {
    for (const set of workout.sets) {
      if (set.exerciseId === exerciseId && !isWarmup(set) && (!best || score(set) > score(best.set))) best = { set, workout }
    }
  }
  return best
}

/**
 * While logging: the index of the set that's a PR so far, the best of `sets` (undefined = not done) when it beats every
 * saved workout but `excludeId`. Like personalRecords, the first time you do an exercise isn't a PR.
 */
export function livePr(workouts: Workout[], exerciseId: number, sets: (WorkoutSet | undefined)[], excludeId?: string): number | undefined {
  const best = bestSet(workouts.filter((w) => w.id !== excludeId), exerciseId)
  if (!best) return undefined
  let top: number | undefined
  sets.forEach((set, i) => {
    if (set && !isWarmup(set) && isRecord(score(set), score(best.set)) && (top === undefined || score(set) > score(sets[top]!))) top = i
  })
  return top
}

/**
 * This exercise's sets in each of the last `count` workouts that have it, newest first. `workouts` are newest first, as
 * the API returns them. An exercise can be in a workout twice (heavy, then lighter): `block` is which one, 0 for the
 * first, and workouts that don't have it at least `times` times are passed over.
 */
export function recentSessions(workouts: Workout[], exerciseId: number, count: number, block = 0, times = block + 1): WorkoutSet[][] {
  const sessions: WorkoutSet[][] = []
  for (const workout of workouts) {
    if (sessions.length === count) break
    const groups = groupSets(workout.sets).filter((g) => g.exerciseId === exerciseId)
    if (groups.length >= times) sessions.push(groups[block].sets)
  }
  return sessions
}

/**
 * For each of `sets`, the one it was last time, if any: warm-ups, drop sets and working sets each by their place, as it's
 * mostly the last ones you skip. After a skipped top set, though, the lighter ones would pass for it. So when last time
 * had fewer, and their weights are all ones of `sets`, or one would be over 5% lighter or 20% heavier by its place, each
 * is the one nearest in weight that leaves room for the rest.
 * ponytail: skipping the first set of a ramp and moving up looks like skipping its last. Save which sets were skipped if
 * that matters.
 */
function matchLast(sets: WorkoutSet[], last: WorkoutSet[]): (WorkoutSet | undefined)[] {
  const then: (WorkoutSet | undefined)[] = []
  for (const kind of new Set(sets.map(role))) {
    const places = sets.flatMap((set, i) => (role(set) === kind ? [i] : []))
    const done = last.filter((set) => role(set) === kind).slice(0, places.length)
    const same = done.every((set) => places.some((place) => sets[place].weight === set.weight))
    const unlikely = done.some((set, i) => set.weight < sets[places[i]].weight * 0.95 || set.weight > sets[places[i]].weight * 1.2)
    let from = 0
    done.forEach((set, i) => {
      const open = places.slice(from, same || unlikely ? places.length - done.length + i + 1 : from + 1)
      const away = open.map((place) => Math.abs(sets[place].weight - set.weight))
      const nearest = away.indexOf(Math.min(...away))
      then[open[nearest]] = set
      from += nearest + 1
    })
  }
  return then
}

/**
 * The sets of a routine, or of a workout to repeat, each at the weight you last did it at in `workouts` (newest first).
 * One you skipped last time goes along with a set that had the same weight until then (a third set at 135, when the first
 * two went to 140), or stays as it was the time before. One with no weight stays empty.
 * `mostReps`: each also aims for the most reps done at its weight (5, 5, 4 becomes three 5s), among sets of its kind, so
 * a set to failure doesn't raise the others.
 */
export function atLastWeights(sets: WorkoutSet[], workouts: Workout[], mostReps = false): WorkoutSet[] {
  const groups = groupSets(sets)
  return groups.flatMap((group) => {
    // An exercise that's in it twice goes by workouts with both: with one of them skipped, there's no telling which.
    const twice = groups.filter((g) => g.exerciseId === group.exerciseId)
    const sessions = recentSessions(workouts, group.exerciseId, Infinity, twice.indexOf(group), twice.length)
    const own = (set: WorkoutSet) => `${role(set)} ${set.weight}`
    // From the oldest on, each matched to the weights after the one before it (see matchLast), not to those of `sets`:
    // you may have come a long way since.
    const weights = sessions.reduceRight(
      (before, session) => {
        const sets = group.sets.map((set, s) => ({ ...set, weight: before[s] }))
        const then = matchLast(sets, session)
        const became = new Map(sets.map((set, s) => [own(set), then[s]?.weight] as const).filter(([, weight]) => weight)) // its new weight, by the one before
        return sets.map((set, s) => then[s]?.weight || became.get(own(set)) || set.weight)
      },
      group.sets.map((set) => set.weight),
    )
    return group.sets.map((set, s) => {
      const weight = set.weight && weights[s]
      const done = [...(sessions[0] ?? []), ...group.sets].filter((other) => other.weight === weight && (other.kind ?? null) === (set.kind ?? null))
      return { ...set, weight, reps: mostReps && done.length ? Math.max(...done.map((other) => other.reps)) : set.reps }
    })
  })
}

/**
 * Last time's set to show beside set `index` of `sets`, and to fill it in from: warm-ups match warm-ups, drop sets match
 * drop sets, and working sets match working sets, by their place among their own, or the last of those when last time had
 * fewer. When last time had none, a drop set or working set goes by its place among all sets but the warm-ups.
 */
export function previousFor(previous: WorkoutSet[], sets: Pick<WorkoutSet, 'kind'>[], index: number): WorkoutSet | undefined {
  const inPlace = (like: (set: Pick<WorkoutSet, 'kind'>) => boolean) => {
    const then = previous.filter(like)
    return then[sets.slice(0, index).filter(like).length] ?? then.at(-1)
  }
  const own = inPlace((s) => role(s) === role(sets[index]))
  return own || isWarmup(sets[index]) ? own : inPlace((s) => !isWarmup(s))
}

/** What each kind of set is called, in menus and to screen readers, and the letter that marks it in a list of sets. */
export const SET_KINDS: Record<SetKind, { name: string; letter: string }> = {
  warmup: { name: 'Warm-up', letter: 'W' },
  drop: { name: 'Drop set', letter: 'D' },
  failure: { name: 'Failure', letter: 'F' },
}

/** How each set is marked in a list: W, D, or F, or its number among the normal sets, so warm-ups don't use up numbers. */
export function setLabels(sets: Pick<WorkoutSet, 'kind'>[]): string[] {
  let normalSets = 0
  return sets.map((set) => (set.kind ? SET_KINDS[set.kind].letter : String(++normalSets)))
}

/** The sets that aren't normal ones, counted: "+2 warm-ups, 1 drop set", or "" when there are none. */
export function setKindsSummary(sets: Pick<WorkoutSet, 'kind'>[]): string {
  const counted = (Object.keys(SET_KINDS) as SetKind[])
    .map((kind) => ({ kind, count: sets.filter((s) => s.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) => plural(count, SET_KINDS[kind].name.toLowerCase()))
  return counted.length ? `+${counted.join(', ')}` : ''
}

/**
 * Exercises as they're done: the neighbours that share a superset number together, every other exercise on its own. A
 * number only counts when a neighbour shares it, so moving or removing an exercise needs no cleanup. `superset` reads
 * an exercise's number (null or undefined: none).
 */
export function groupSupersets<T>(exercises: T[], superset: (exercise: T) => number | null | undefined): T[][] {
  const groups: T[][] = []
  for (const exercise of exercises) {
    const group = groups.at(-1)
    const number = superset(exercise)
    if (group && number != null && superset(group[0]) === number) group.push(exercise)
    else groups.push([exercise])
  }
  return groups
}

/** The list with the item at `index` swapped with its neighbour: `by` -1 moves it up, 1 down (an exercise in a plan or workout). */
export function move<T>(list: T[], index: number, by: number): T[] {
  const moved = [...list]
  ;[moved[index], moved[index + by]] = [moved[index + by], moved[index]]
  return moved
}

/** The exercises in your latest workouts, most recent first, for the top of the exercise picker. */
export const recentExercises = (workouts: Workout[], count = 6) => [...new Set(workouts.flatMap((w) => w.sets.map((s) => s.exerciseId)))].slice(0, count)

/** Total pounds lifted: weight × reps over every set but warm-ups. */
export const volume = (workout: Workout) => workout.sets.filter((s) => !isWarmup(s)).reduce((sum, s) => sum + s.weight * s.reps, 0)

/**
 * What a workout added up to: "12,345 lb", "3.1 mi", and from Apple Health "312 kcal" and "128 bpm avg", or ""
 * (bodyweight and timed cardio only).
 */
export function workoutTotals(workout: Workout): string {
  const miles = workout.sets.reduce((sum, s) => sum + (s.distance ?? 0), 0)
  return [
    volume(workout) > 0 && showWeight(volume(workout)),
    miles > 0 && `${formatMiles(miles)} mi`,
    workout.activeCalories && `${Math.round(workout.activeCalories).toLocaleString()} kcal`,
    workout.avgHeartRate && `${workout.avgHeartRate} bpm avg`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** How long a workout took: start to finish, or its cardio time when that's longer (a run logged afterwards). */
export function workoutLength(workout: Workout): number {
  const cardio = workout.sets.reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0) * 1000
  return Math.max(Date.parse(workout.finishedAt) - Date.parse(workout.startedAt), cardio)
}

/** Seconds per mile, for a cardio set with both a distance and a time. */
export const pace = (set: WorkoutSet) => (set.distance && set.durationSeconds ? set.durationSeconds / set.distance : undefined)

/**
 * How much weight to add this time, in pounds: 5 lb or 2.5 kg in your unit (twice that for legs) when last time's
 * working sets all hit their target reps (this workout's reps, which a plan fills in), with at least as many sets;
 * otherwise 0, as with no weights to go on.
 */
export function progressionStep(previous: WorkoutSet[], targets: number[], legs: boolean): number {
  const workingSets = previous.filter((s) => role(s) === 'working')
  const hitEveryRep =
    targets.length > 0 && workingSets.length >= targets.length && targets.every((reps, i) => reps > 0 && workingSets[i].weight > 0 && workingSets[i].reps >= reps)
  return hitEveryRep ? loadStep(legs) : 0
}

/** One step up in weight, in pounds: 5 lb or 2.5 kg in your unit, twice that for legs. */
const loadStep = (legs: boolean) => (legs ? 2 : 1) * weightStep()

/**
 * `lb` a step heavier, in pounds. Added in your unit, so a weight taken from suggestions week after week is the same as
 * typing it (2.5 kg is 5.51 lb only to the 0.01 lb a weight is kept to, which would add up).
 */
const heavier = (lb: number, legs: boolean) => fromInput(toDisplay(lb) + (legs ? 2 : 1) * LOAD_STEP[loadUnit()])

/**
 * `lb` less `percent`%, rounded down to a weight you can load (a 5 lb or 2.5 kg step in your unit), and at least one
 * step. A weight already under one step (a 3 lb dumbbell) stays.
 */
function lighter(lb: number, percent: number): number {
  const step = LOAD_STEP[loadUnit()]
  const steps = Math.floor((toDisplay(lb) * (100 - percent)) / 100 / step)
  return Math.min(lb, fromInput(Math.max(1, steps) * step))
}

/**
 * The weight (pounds) to try for set `index` of `sets`, the reps to aim for, and why. `history` is this exercise's sets
 * in its last few workouts, newest first (recentSessions); `today` is this workout's sets, undefined until checked off.
 * The target is the set's own reps (a plan or routine fills them in), else last time's.
 * - After a working set today, from the latest one: the same weight when it came within 2 reps of the target, a step
 *   more when it beat it by 3 or more, about 5% less when it missed by 3 or more.
 * - Before any: last time's weight, a step more when you hit every rep (progressionStep), or 10% less when the last 2
 *   workouts both missed the target on this set.
 * - A warm-up or a drop set: last time's weight.
 * Undefined with nothing to go on: no history, or a bodyweight or cardio set.
 */
export function suggestWeight({ history, today, index, sets, legs }: {
  history: WorkoutSet[][]
  today: (WorkoutSet | undefined)[]
  index: number
  sets: { kind?: SetKind; reps: string }[]
  legs: boolean
}): { weight: number; reps: number; reason: string } | undefined {
  const lastTime = previousFor(history[0] ?? [], sets, index)
  if (!lastTime || !(lastTime.weight > 0)) return undefined
  const reps = Number(sets[index].reps) || lastTime.reps
  if (role(sets[index]) !== 'working') return { weight: lastTime.weight, reps, reason: isWarmup(sets[index]) ? 'warm-up, as last time' : 'as last time' }

  const latest = today.slice(0, index).findLast((s) => s && isLift(s) && role(s) === 'working')
  if (latest) {
    const result = `${latest.reps}/${reps} last set`
    if (latest.reps >= reps + 3) return { weight: heavier(latest.weight, legs), reps, reason: `hit ${result}` }
    if (latest.reps <= reps - 3) return { weight: lighter(latest.weight, 5), reps, reason: `missed reps: ${result}` }
    return { weight: latest.weight, reps, reason: `${latest.reps >= reps ? 'hit' : 'got'} ${result}` }
  }

  const timeBefore = previousFor(history[1] ?? [], sets, index)
  const deload = lighter(lastTime.weight, 10)
  if (lastTime.reps < reps && timeBefore && timeBefore.reps < reps && deload < lastTime.weight) return { weight: deload, reps, reason: 'missed reps twice: deload' }
  const step = progressionStep(history[0], sets.filter((s) => role(s) === 'working').map((s) => Number(s.reps)), legs)
  return { weight: step ? heavier(lastTime.weight, legs) : lastTime.weight, reps, reason: step ? 'every rep last time' : 'as last time' }
}

/** A standard bar and its plates, in each unit. */
export const BARBELL: Record<Unit, { bar: number; plates: number[] }> = {
  lb: { bar: 45, plates: [45, 35, 25, 10, 5, 2.5] },
  kg: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] },
}

/**
 * The plates for each side of the bar, heaviest first, and the total they make (less when it can't be exact). `total`
 * and the plates are in `unit`.
 */
export function platesPerSide(total: number, unit = loadUnit()): { plates: number[]; loaded: number } {
  const { bar, plates: sizes } = BARBELL[unit]
  const plates: number[] = []
  let side = (total - bar) / 2
  for (const plate of sizes) {
    while (side >= plate) {
      plates.push(plate)
      side -= plate
    }
  }
  return { plates, loaded: bar + 2 * plates.reduce((sum, p) => sum + p, 0) }
}

/** "1 exercise", "3 exercises" */
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

const decimals = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

/** "135", "137.5", "12,345" */
export const formatWeight = (weight: number) => decimals.format(weight)

/** A weight in pounds, in your unit (Settings): "137.5 lb", "62.4 kg"; `whole` rounds it, for an estimate. */
export function showWeight(lb: number, whole = false): string {
  const weight = toDisplay(lb)
  return `${formatWeight(whole ? Math.round(weight) : weight)} ${unitLabel()}`
}

/** "3.1", "26.22" */
export const formatMiles = (miles: number) => decimals.format(miles)

/** "135 lb × 8", "12 reps" for a bodyweight set, or "3.1 mi · 27:00 · 8:42 /mi" for cardio. */
export function formatSet(set: WorkoutSet): string {
  if (!isCardioSet(set)) return set.weight > 0 ? `${showWeight(set.weight)} × ${set.reps}` : `${set.reps} reps`
  const perMile = pace(set)
  return [set.distance && `${formatMiles(set.distance)} mi`, set.durationSeconds && formatClock(set.durationSeconds * 1000), perMile && `${formatClock(perMile * 1000)} /mi`]
    .filter(Boolean)
    .join(' · ')
}

/** One exercise's sets in a routine: "3 sets · 10, 8, 8 reps", or for cardio only how many ("1 set"). */
export const setsSummary = (sets: WorkoutSet[]) =>
  isCardioSet(sets[0]) ? plural(sets.length, 'set') : `${plural(sets.length, 'set')} · ${sets.map((s) => s.reps).join(', ')} reps`

/** A cardio set in short: "3.1 mi", or its time ("30:00") when it has no distance. */
export const formatCardio = (set: WorkoutSet) => (set.distance ? `${formatMiles(set.distance)} mi` : formatClock((set.durationSeconds ?? 0) * 1000))

/** "4:05", "1:02:03" */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

/** Seconds from "27:30" or "1:05:00", or from minutes as a number ("27", "27.5"). NaN when it isn't a time. */
export function parseDuration(text: string): number {
  const parts = text.trim().split(':')
  if (parts.length === 1) return parts[0] ? Math.round(Number(parts[0]) * 60) : NaN
  return parts.length <= 3 && parts.every((p) => /^\d+$/.test(p)) ? parts.reduce((total, p) => total * 60 + Number(p), 0) : NaN
}

/** "48m", "1h 5m"; "<1m" for a few seconds. */
export function formatDuration(ms: number): string {
  if (ms < 30_000) return '<1m'
  const minutes = Math.round(ms / 60_000)
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
}

/** "Sat, Oct 10" */
export const formatDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

/** "6:05 PM" */
export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** Which workouts History shows: all, the ones you logged in Forge, or the ones brought in from Apple Health. */
export type WorkoutFilter = 'all' | 'logged' | 'watch'

/**
 * Workouts from Apple Health (the Watch or another app) count as `watch`; ones logged in Forge stay `logged`, even
 * with Watch heart rate added to them. `day` (YYYY-MM-DD, your time zone) keeps just that day's.
 */
export function filterWorkouts(workouts: Workout[], show: WorkoutFilter, day?: string): Workout[] {
  return workouts.filter((w) => (show === 'all' || (w.source === 'health') === (show === 'watch')) && (!day || workoutDay(w) === day))
}
