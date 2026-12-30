import { useNavigate } from 'react-router'
import { readJson, write } from './cache'
import { randomId, type PlanDay, type PlanExercise, type Routine, type SetKind, type Workout, type WorkoutInput, type WorkoutSet } from './api'
import { atLastWeights, formatClock, groupSets, isCardioSet, parseDuration, role } from './workouts'

/**
 * The workout in progress. It lives in localStorage until Finish saves it to your workouts, so a reload or a closed
 * app loses nothing.
 */
export interface Draft {
  id: string // the workout's ID: Finish, a retry, or an edit all save to the same workout
  name: string
  startedAt: string // ISO
  startedLocal?: string // when editing, the saved workout's
  finishedAt?: string // set by the first Finish, so a retry later keeps the real end time; kept when editing
  editing?: boolean // a saved workout opened from History
  routineId?: string // started from this routine: the finished workout offers to update it
  exercises: DraftExercise[]
  restEndsAt?: number // the rest timer, ms since epoch
  restTotal?: number // its length in seconds
}

export interface DraftExercise {
  exerciseId: number
  superset?: number // exercises done back to back as a superset share this group number
  sets: DraftSet[]
}

export interface DraftSet {
  weight: string // text while typing, so a field can be empty
  reps: string
  distance?: string // cardio: miles
  time?: string // cardio: "27:30", or minutes
  kind?: SetKind // lifting only; none = a normal set, as in drafts saved before set kinds
  done: boolean // checked off; only these are saved
}

const KEY = 'forge.activeWorkout'

export const loadDraft = () => readJson<Draft>(KEY)

/** Keeps the workout in progress on this device; undefined once it's saved or discarded. */
export const saveDraft = (draft: Draft | undefined) => write(KEY, draft ? JSON.stringify(draft) : null)

/**
 * Opens a new workout in the logger, which holds one at a time: with one already in progress it opens nothing and
 * returns the message to show instead.
 */
export function useStartWorkout() {
  const navigate = useNavigate()
  return (draft: Draft): string | undefined => {
    if (loadDraft()) return 'Finish or discard the workout in progress first.'
    saveDraft(draft)
    navigate('/workouts/active')
  }
}

/** "Morning Workout", "Afternoon Workout", or "Evening Workout", like Strong. */
export function workoutName(now: Date): string {
  const hour = now.getHours()
  return `${hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening'} Workout`
}

/** A name Forge gave a workout ("Workout" is for one saved without a name), not one you chose. */
const isAutomatic = (name: string) => /^((Morning|Afternoon|Evening) )?Workout$/.test(name.trim())

/**
 * The workouts with this name, whose weights to go by: a heavy and a light day each have their own. None for an automatic
 * name, as one evening's workout may be nothing like the last.
 */
export const sameName = (workouts: Workout[], name: string) => (isAutomatic(name) ? [] : workouts.filter((w) => w.name.trim().toLowerCase() === name.trim().toLowerCase()))

export const emptyDraft = (now = new Date()): Draft => ({ id: randomId(), name: workoutName(now), startedAt: now.toISOString(), exercises: [] })

const draftExercises = (workout: Pick<Workout, 'sets'>, done: boolean): DraftExercise[] =>
  groupSets(workout.sets).map(({ exerciseId, sets }) => ({
    exerciseId,
    superset: sets[0].superset ?? undefined,
    sets: sets.map((s) =>
      isCardioSet(s)
        ? { weight: '', reps: '', distance: s.distance ? String(s.distance) : '', time: s.durationSeconds ? formatClock(s.durationSeconds * 1000) : '', done }
        : { weight: String(s.weight), reps: String(s.reps), kind: s.kind ?? undefined, done },
    ),
  }))

/**
 * A new workout with the same exercises and sets as `workout`, values filled in, nothing checked off yet: the weights of
 * the last one with its name (`workouts`: yours, newest first), each aiming for the most reps done at it.
 */
export const repeatDraft = (workout: Pick<Workout, 'name' | 'sets'>, workouts: Workout[], now = new Date()): Draft => ({
  ...emptyDraft(now),
  // A name you chose ("Push day") carries over; an automatic one follows the time of day.
  name: isAutomatic(workout.name) ? workoutName(now) : workout.name,
  exercises: draftExercises({ sets: atLastWeights(workout.sets, sameName(workouts, workout.name), true) }, false),
})

/**
 * A planned workout, ready to log: its exercises with the planned number of sets and reps filled in, and one set for
 * each cardio exercise (`cardio`: their IDs). Weights stay empty: the logger shows last time's as hints and uses them
 * when you check a set off.
 */
export const planDraft = (plan: PlanDay, cardio: Set<number>, now = new Date()): Draft => ({
  ...emptyDraft(now),
  name: plan.name,
  exercises: planExercisesToBuilder(plan.exercises, cardio),
})

/**
 * A routine at the weights it starts with: those you last did in a workout with its name (`workouts`: yours, newest
 * first), or its own when you've changed it by hand since. The workout it was saved from counts, too: you may have
 * corrected that one.
 */
export const currentRoutine = (routine: Routine, workouts: Workout[]): Routine => ({
  ...routine,
  sets: atLastWeights(routine.sets, sameName(workouts, routine.name).filter((w) => !routine.editedAt || w.startedAt >= routine.editedAt)),
})

/**
 * A routine, ready to log: its exercises, sets, reps, kinds, supersets, and each set's weight (see currentRoutine). A set
 * with no weight (left to decide in the gym) and cardio values stay empty, as in planDraft, so they come from last time
 * with the progression hint.
 */
export function routineDraft(routine: Routine, workouts: Workout[], now = new Date()): Draft {
  const exercises = routineToBuilder(currentRoutine(routine, workouts)).map((e) => ({
    ...e,
    // Only cardio sets have a distance and time.
    sets: e.sets.map((s) => (s.distance === undefined ? s : { ...s, distance: '', time: '' })),
  }))
  return { ...emptyDraft(now), name: routine.name, routineId: routine.id, exercises }
}

/** Each set's place among the warm-ups, working sets, or drop sets: "warmup 0", "working 0", "working 1". */
const places = (sets: { kind?: SetKind | null }[]) => sets.map((set, i) => `${role(set)} ${sets.slice(0, i).filter((s) => role(s) === role(set)).length}`)

/**
 * A routine's sets after today's workout (`exercises`, as you left them in the logger). The sets you did replace its own,
 * by their place; the ones you skipped stay, at the new weight if they had the same as one you did. Exercises it doesn't
 * have go at the end, and one it has twice is matched each for itself. If you took one of those out, there's no telling
 * which, so both stay. Cardio stays as it is: a routine starts it from last time's distance and time.
 *
 * A set's goal becomes the reps you did. When you fell short, it's the most you did at that weight, up to the old goal,
 * so one bad set lowers nothing. `changed` and `added` are exercises, `kept` how many of its exercises you skipped.
 * ponytail: a set you deleted in the logger, instead of leaving it unchecked, moves the ones after it up by one.
 */
export function routineUpdate(routine: WorkoutSet[], exercises: DraftExercise[]) {
  const groups = groupSets(routine)
  const times = (list: { exerciseId: number }[], id: number) => list.filter((e) => e.exerciseId === id).length
  const left = exercises.filter((e) => times(exercises, e.exerciseId) >= times(groups, e.exerciseId))
  const changed = new Set<number>()
  let kept = 0
  const sets = groups.flatMap(({ exerciseId, sets: own }) => {
    const at = left.findIndex((e) => e.exerciseId === exerciseId)
    const today = at < 0 ? [] : left.splice(at, 1)[0].sets
    const did = new Map<string, WorkoutSet>()
    places(today).forEach((place, i) => {
      const set = toSet(exerciseId, today[i])
      if (set) did.set(place, set)
    })
    if (did.size === 0) {
      kept++
      return own
    }

    const most = (set: WorkoutSet) => Math.max(...[...did.values()].filter((s) => s.weight === set.weight && s.kind === set.kind).map((s) => s.reps))
    const ownPlaces = places(own)
    const next = own.map((set, i) => {
      if (isCardioSet(set)) return set
      const now = did.get(ownPlaces[i])
      if (now) return { ...set, weight: now.weight, reps: Math.max(now.reps, Math.min(set.reps, most(now))), kind: now.kind }
      const like = ownPlaces.find((place, j) => did.has(place) && role(own[j]) === role(set) && own[j].weight === set.weight)
      return like ? { ...set, weight: did.get(like)!.weight } : set
    })
    // Sets it didn't have go after the last one like them; its first warm-ups go first.
    for (const [place, set] of did) {
      if (ownPlaces.includes(place)) continue
      const last = next.map(role).lastIndexOf(role(set))
      next.splice(last < 0 && role(set) !== 'warmup' ? next.length : last + 1, 0, { ...set, reps: most(set), superset: own[0].superset })
    }

    const values = (list: WorkoutSet[]) => String(list.map((s) => [s.weight, s.reps, s.kind ?? '']))
    if (values(next) === values(own)) return own
    changed.add(exerciseId)
    return next
  })

  // Supersets of their own, not one of the routine's.
  const highest = Math.max(0, ...routine.map((s) => s.superset ?? 0))
  const added = atLastWeights(toSets(left.map((e) => ({ ...e, superset: e.superset && e.superset + highest }))), [], true)
  return { sets: [...sets, ...added], changed: [...changed], added: [...new Set(added.map((s) => s.exerciseId))], kept }
}

/** A saved workout opened for editing: the same ID and times, every set checked off. */
export const editDraft = (workout: Workout): Draft => ({
  id: workout.id,
  name: workout.name,
  startedAt: workout.startedAt,
  startedLocal: workout.startedLocal,
  finishedAt: workout.finishedAt,
  editing: true,
  exercises: draftExercises(workout, true),
})

/**
 * A finished workout's exercises as you left them in the logger (`logged`), with the sets you skipped, and the ones you
 * did as they're saved now, as you may have corrected them since. Once you've added, moved, or removed any, or changed a
 * superset, they're the saved exercises, each with the sets you skipped while it has as many as you did.
 */
export function withCorrections(logged: DraftExercise[], workout: Workout): DraftExercise[] {
  const { exercises } = editDraft(workout)
  const order = (sets: WorkoutSet[]) => String(sets.map((s) => [s.exerciseId, s.superset]))
  const withSkipped = (was: DraftExercise, did: DraftSet[]) => was.sets.map((s) => (toSet(was.exerciseId, s) ? did.shift()! : s))
  if (order(toSets(logged)) === order(workout.sets)) {
    const did = exercises.flatMap((e) => e.sets)
    return logged.map((e) => ({ ...e, sets: withSkipped(e, did) }))
  }

  const sameLift = (list: DraftExercise[], e: DraftExercise) => list.filter((other) => other.exerciseId === e.exerciseId && toSets([other]).length > 0)
  return exercises.map((e) => {
    const was = sameLift(logged, e)[sameLift(exercises, e).indexOf(e)]
    return was && toSets([was]).length === e.sets.length ? { ...e, sets: withSkipped(was, [...e.sets]) } : e
  })
}

/**
 * What Finish saves: the checked-off sets, exercise by exercise, that have reps (an empty weight counts as 0, bodyweight)
 * or, for cardio, a distance or time. Each set carries its exercise's superset.
 */
export function toWorkout(draft: Draft, finishedAt: string): WorkoutInput {
  return { name: draft.name.trim(), startedAt: draft.startedAt, finishedAt, sets: toSets(draft.exercises) }
}

/** The checked-off sets of `exercises`, as they're saved. */
const toSets = (exercises: DraftExercise[]) =>
  exercises.flatMap(({ exerciseId, superset, sets }) => sets.flatMap((s) => toSet(exerciseId, s) ?? []).map((set) => ({ ...set, superset })))

/** A checked-off set as it will be saved, or undefined when it isn't done or has nothing in it. */
export function toSet(exerciseId: number, s: DraftSet): WorkoutSet | undefined {
  if (!s.done) return undefined
  const distance = Number(s.distance) || 0
  const seconds = parseDuration(s.time ?? '')
  if (distance > 0 || seconds > 0) return { exerciseId, weight: 0, reps: 0, distance: distance > 0 ? distance : null, durationSeconds: seconds > 0 ? seconds : null }
  const reps = Math.round(Number(s.reps))
  return reps > 0 ? { exerciseId, weight: Number(s.weight) || 0, reps, kind: s.kind } : undefined
}

/**
 * Where the exercise at `index` finds its own sets from last time when it's in the workout twice (heavy, then lighter):
 * `block`, which one it is (see recentSessions), and `before`, the sets ahead of its own in that block, since two in a
 * row are saved as one (groupSets).
 * ponytail: so after two in a row, a set more or fewer in the first one moves the second one's sets along by one.
 */
export function blockOf(exercises: DraftExercise[], index: number): { block: number; before: DraftSet[] } {
  let block = 0
  let before: DraftSet[] = []
  exercises.slice(0, index).forEach(({ exerciseId, superset, sets }, i) => {
    if (exerciseId !== exercises[index].exerciseId) return
    const next = exercises[i + 1]
    if (next.exerciseId === exerciseId && next.superset === superset) before = [...before, ...sets]
    else [block, before] = [block + 1, []]
  })
  return { block, before }
}

// Supersets: exercises done back to back share a number, and an exercise is in a superset only while a neighbour shares
// its number (groupSupersets). So moving, removing, or replacing an exercise needs no cleanup.

/** The superset an exercise is in: its number when a neighbour shares it, else undefined. */
function supersetOf(exercises: DraftExercise[], index: number): number | undefined {
  const { superset } = exercises[index]
  return superset !== undefined && (exercises[index - 1]?.superset === superset || exercises[index + 1]?.superset === superset) ? superset : undefined
}

/**
 * Puts an exercise in a superset with the next one: the superset either is in already (both join into one), or a new
 * one numbered one past the highest, so a number left on an exercise from an old superset is never reused.
 */
export function supersetWithNext(exercises: DraftExercise[], index: number): DraftExercise[] {
  const nextSuperset = supersetOf(exercises, index + 1)
  const number = supersetOf(exercises, index) ?? nextSuperset ?? Math.max(0, ...exercises.map((e) => e.superset ?? 0)) + 1
  // The next exercise brings the rest of its superset along.
  let last = index + 1
  while (nextSuperset !== undefined && exercises[last + 1]?.superset === nextSuperset) last++
  return exercises.map((exercise, i) => (i >= index && i <= last ? { ...exercise, superset: number } : exercise))
}

/** Takes an exercise out of its superset. */
export const leaveSuperset = (exercises: DraftExercise[], index: number) =>
  exercises.map((exercise, i) => (i === index ? { ...exercise, superset: undefined } : exercise))

/**
 * Splits a superset between an exercise and the next one: the exercises after it go on as a superset of their own,
 * under a new number (one left alone is in none).
 */
export function separateFromNext(exercises: DraftExercise[], index: number): DraftExercise[] {
  const { superset } = exercises[index]
  const number = Math.max(0, ...exercises.map((e) => e.superset ?? 0)) + 1
  let last = index + 1
  while (superset !== undefined && exercises[last + 1]?.superset === superset) last++
  return exercises.map((exercise, i) => (i > index && i <= last ? { ...exercise, superset: number } : exercise))
}

/**
 * Whether checking off a set of exercise `index` starts the rest timer: not while a later exercise in its superset
 * still has a set to do, so in a superset you rest after each round.
 */
export function restsAfter(exercises: DraftExercise[], index: number): boolean {
  const { superset } = exercises[index]
  for (let i = index + 1; superset !== undefined && exercises[i]?.superset === superset; i++) {
    if (exercises[i].sets.some((s) => !s.done)) return false
  }
  return true
}

/**
 * An exercise swapped for another (Replace): its sets keep their reps and kinds, but not the weights, which were for the
 * other exercise, and none stays checked off. A cardio exercise's sets start empty.
 */
export const replaceExercise = (exercise: DraftExercise, exerciseId: number, cardio: boolean): DraftExercise => ({
  ...exercise,
  exerciseId,
  sets: exercise.sets.map(({ reps, kind }) => (cardio ? { weight: '', reps: '', done: false } : { weight: '', reps, kind, done: false })),
})

// The workout builder (WorkoutBuilder) puts a plan day, a routine, or a past workout together as DraftExercises, so the
// logger's own changes (move, supersetWithNext) work there too. These turn each one into the builder's and back.

/** A plan's exercise as sets to log or build on: `sets` × `reps`, or for cardio one set for a distance and time. */
export const planExerciseToBuilder = ({ exerciseId, sets, reps }: PlanExercise, cardio: boolean): DraftExercise => ({
  exerciseId,
  sets: cardio ? [{ weight: '', reps: '', distance: '', time: '', done: false }] : Array.from({ length: sets }, () => ({ weight: '', reps: String(reps), done: false })),
})

/** A plan day's exercises; `cardio`: the IDs of the cardio ones. */
export const planExercisesToBuilder = (exercises: PlanExercise[], cardio: Set<number>) => exercises.map((e) => planExerciseToBuilder(e, cardio.has(e.exerciseId)))

/** What a plan day saves: each exercise's sets × reps (a plan's sets all have the same reps), or 1 × 1 for cardio. */
export const builderToPlanExercises = (exercises: DraftExercise[]): PlanExercise[] =>
  exercises.map(({ exerciseId, sets }) => (sets[0].distance === undefined ? { exerciseId, sets: sets.length, reps: Number(sets[0].reps) } : { exerciseId, sets: 1, reps: 1 }))

/**
 * A routine's exercises with all of their sets: values, kinds, and supersets. A weight of 0 (none given: decided in the
 * gym, or bodyweight) is an empty field, which saves back as 0.
 */
export const routineToBuilder = (routine: Pick<Routine, 'sets'>): DraftExercise[] =>
  draftExercises(routine, false).map((e) => ({ ...e, sets: e.sets.map((s) => (s.weight === '0' ? { ...s, weight: '' } : s)) }))

/** Every set in the builder as it will be saved, all done, as in a past workout. */
export const builderToSets = (exercises: DraftExercise[]): WorkoutSet[] => toSets(exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })))

/** Whether a lift in the builder has a set with no reps, which saving would leave out. */
export const hasSetWithoutReps = (exercises: DraftExercise[]) =>
  exercises.some((e) => e.sets.some((s) => s.distance === undefined && !(Math.round(Number(s.reps)) > 0)))

/** Whether a set in the builder has nothing to save: a cardio one with no distance or time, or a lift with no reps. */
export const hasEmptySet = (exercises: DraftExercise[]) => exercises.some((e) => e.sets.some((s) => !toSet(e.exerciseId, { ...s, done: true })))

/**
 * A routine's sets. Starting a routine leaves cardio values for last time's to fill (routineDraft), so a cardio
 * exercise added in the builder has none, but the API wants a distance or time on every cardio set.
 * ponytail: so it gets a made-up 1-minute time; let the API take a routine's cardio sets without values to drop it.
 */
export const builderToRoutineSets = (exercises: DraftExercise[]) =>
  builderToSets(exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.distance === '' && !s.time ? { ...s, time: '1' } : s)) })))

/** A normal set: what the builder's steppers count and change. Warm-ups, drop sets, and sets to failure stay as they are. */
export const isNormalSet = (set: DraftSet) => !set.kind

/** The exercise with `count` normal sets: copies of the last one go in after it, or the last ones come off. */
export function withSetCount(exercise: DraftExercise, count: number): DraftExercise {
  const sets = [...exercise.sets]
  let normal = sets.filter(isNormalSet).length
  for (; normal > count; normal--) sets.splice(sets.findLastIndex(isNormalSet), 1)
  for (; normal < count; normal++) {
    const last = sets.findLastIndex(isNormalSet)
    // With none yet (only warm-ups, say), the first copies the last set as a normal one.
    if (last === -1) sets.push({ ...sets[sets.length - 1], kind: undefined })
    else sets.splice(last + 1, 0, { ...sets[last] })
  }
  return { ...exercise, sets }
}

/** The exercise with `change` (a weight or reps) made to its set at `index`. */
export const withSet = (exercise: DraftExercise, index: number, change: Partial<DraftSet>): DraftExercise => ({
  ...exercise,
  sets: exercise.sets.map((s, i) => (i === index ? { ...s, ...change } : s)),
})

/** The exercise with `change` (reps, a weight, or a distance or time) made to every normal set. */
export const withNormalSets = (exercise: DraftExercise, change: Partial<DraftSet>): DraftExercise => ({
  ...exercise,
  sets: exercise.sets.map((s) => (isNormalSet(s) ? { ...s, ...change } : s)),
})
