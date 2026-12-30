import { describe, expect, it } from 'vitest'
import type { Routine, SetKind, Workout, WorkoutSet } from './api'
import {
  builderToPlanExercises,
  builderToRoutineSets,
  builderToSets,
  editDraft,
  emptyDraft,
  hasEmptySet,
  hasSetWithoutReps,
  leaveSuperset,
  planExercisesToBuilder,
  planExerciseToBuilder,
  repeatDraft,
  replaceExercise,
  restsAfter,
  routineDraft,
  routineToBuilder,
  routineUpdate,
  sameName,
  separateFromNext,
  supersetWithNext,
  toWorkout,
  withSet,
  withCorrections,
  withSetCount,
  withNormalSets,
  workoutName,
  type Draft,
  type DraftExercise,
} from './draft'
import { fromInput, toDisplay } from './units'

const RUNNING = 36

// Bench (a warm-up first) and lateral raises as a superset, then bench again for a drop set.
const saved: Workout = {
  id: 'w1',
  name: 'Push day',
  startedAt: '2026-10-08T21:00:00.000Z',
  finishedAt: '2026-10-08T22:00:00.000Z',
  sets: [
    { exerciseId: 1, weight: 95, reps: 10, kind: 'warmup', superset: 1 },
    { exerciseId: 1, weight: 135, reps: 8, kind: null, superset: 1 },
    { exerciseId: 25, weight: 20, reps: 12, kind: 'failure', superset: 1 },
    { exerciseId: 1, weight: 115, reps: 10, kind: 'drop', superset: null },
  ],
}

it('workoutName follows the time of day', () => {
  expect(workoutName(new Date(2026, 9, 10, 7))).toBe('Morning Workout')
  expect(workoutName(new Date(2026, 9, 10, 13))).toBe('Afternoon Workout')
  expect(workoutName(new Date(2026, 9, 10, 19))).toBe('Evening Workout')
})

it('emptyDraft gets a new ID each time', () => {
  expect(emptyDraft().id).not.toBe(emptyDraft().id)
})

it('repeatDraft copies the exercises, kinds, supersets, and values with nothing checked off, under a new ID', () => {
  const now = new Date(2026, 9, 10, 7)
  const draft = repeatDraft(saved, [saved], now)

  expect(draft.id).not.toBe(saved.id)
  expect(draft.name).toBe('Push day') // a chosen name carries over
  expect(draft.startedAt).toBe(now.toISOString())
  // The API's nulls (a normal set, no superset) leave the draft without them.
  expect(draft.exercises).toEqual([
    {
      exerciseId: 1,
      superset: 1,
      sets: [
        { weight: '95', reps: '10', kind: 'warmup', done: false },
        { weight: '135', reps: '8', done: false },
      ],
    },
    { exerciseId: 25, superset: 1, sets: [{ weight: '20', reps: '12', kind: 'failure', done: false }] },
    { exerciseId: 1, sets: [{ weight: '115', reps: '10', kind: 'drop', done: false }] },
  ])
  expect(repeatDraft({ ...saved, name: 'Evening Workout' }, [], now).name).toBe('Morning Workout')
})

describe('the weights and goals a repeat or a routine starts with', () => {
  const lift = (exerciseId: number, ...sets: [weight: number, reps: number, kind?: SetKind][]): WorkoutSet[] => sets.map(([weight, reps, kind]) => ({ exerciseId, weight, reps, kind }))
  const did = (name: string, day: number, sets: WorkoutSet[]): Workout => ({ id: `${name} ${day}`, name, startedAt: `2026-12-${day}T17:00:00.000Z`, finishedAt: `2026-12-${day}T18:00:00.000Z`, sets })
  const starts = (draft: Draft) => draft.exercises.flatMap((e) => e.sets.map((s) => `${s.weight} × ${s.reps}`))

  it('repeatDraft aims for the most reps done at each weight, a set to failure on its own', () => {
    const push = did('Push', 10, lift(1, [225, 5], [225, 5], [225, 4], [185, 8], [185, 7], [185, 12, 'failure']))
    expect(starts(repeatDraft(push, [push]))).toEqual(['225 × 5', '225 × 5', '225 × 5', '185 × 8', '185 × 8', '185 × 12'])
  })

  it('repeatDraft takes an older workout’s weights and goals from the last one with its name', () => {
    const older = did('Push', 10, lift(1, [135, 8], [135, 8], [135, 6]))
    const last = did('Push', 15, lift(1, [140, 7], [140, 6]))
    expect(starts(repeatDraft(older, [did('Heavy', 16, lift(1, [225, 3])), last, older]))).toEqual(['140 × 7', '140 × 7', '140 × 7'])
  })

  it.each([
    { name: 'a third set goes along with the first two', own: lift(1, [135, 8], [135, 8], [135, 8]), last: lift(1, [140, 8], [140, 6]), weights: ['140', '140', '140'] },
    { name: 'a heavier set you skipped keeps its own', own: lift(1, [135, 8], [145, 6], [155, 4]), last: lift(1, [140, 8], [150, 6]), weights: ['140', '150', '155'] },
    { name: 'so does a top set you skipped, with back-off sets after it', own: lift(1, [225, 5], [185, 8], [185, 8]), last: lift(1, [190, 8], [190, 8]), weights: ['225', '190', '190'] },
    { name: 'and the first or middle set of a pyramid', own: [...lift(1, [135, 10], [185, 8], [225, 5]), ...lift(28, [20, 12], [30, 10], [40, 8])], last: [...lift(1, [185, 8], [230, 5]), ...lift(28, [20, 12], [45, 8])], weights: ['135', '185', '230', '20', '30', '45'] },
    { name: 'warm-ups and drop sets each by their place', own: lift(1, [45, 10, 'warmup'], [135, 8], [135, 8], [95, 12, 'drop']), last: lift(1, [55, 10, 'warmup'], [140, 8], [140, 8], [140, 8], [100, 12, 'drop']), weights: ['55', '140', '140', '100'] },
    { name: 'a lift that is in it twice, each by its own', own: [...lift(1, [225, 5]), ...lift(28, [30, 10]), ...lift(1, [185, 10])], last: [...lift(1, [230, 5], [230, 5]), ...lift(28, [35, 10]), ...lift(1, [190, 10])], weights: ['230', '35', '190'] },
    { name: 'a lift that is in it twice, one of them skipped: there’s no telling which', own: [...lift(1, [225, 5]), ...lift(28, [30, 10]), ...lift(1, [185, 10])], last: [...lift(28, [35, 10]), ...lift(1, [190, 10])], weights: ['225', '35', '185'] },
    { name: 'a lift you skipped last time, from the time before', own: [...lift(1, [135, 8]), ...lift(28, [30, 10])], last: lift(1, [140, 8]), weights: ['140', '20'] },
    { name: 'a set with no weight stays empty', own: lift(1, [0, 8]), last: lift(1, [140, 8]), weights: [''] },
    { name: 'a weight typed in kg stays the same pounds', own: lift(1, [135, 8]), last: lift(1, [137.79, 8]), weights: ['137.79'] },
  ])('routineDraft keeps a routine’s reps and takes the weights of its last workout: $name', ({ own, last, weights }) => {
    const workouts = [did('Heavy', 16, lift(1, [315, 1])), did(' push a', 15, last), did('Push A', 10, [...own.filter((s) => s.exerciseId === 1), ...lift(28, [20, 10])])]
    const sets = routineDraft({ id: 'r1', name: 'Push A', sets: own }, workouts).exercises.flatMap((e) => e.sets)
    expect(sets.map((s) => s.weight)).toEqual(weights)
    expect(sets.map((s) => s.reps)).toEqual(own.map((s) => String(s.reps)))
  })

  // Regression: last time's sets went to the nearest of the routine's own weights, however old, so once you'd moved up, a
  // set you skipped at the end sent the first one back to where it started months ago.
  it.each([
    { name: 'the last set of a ramp', own: lift(1, [135, 8], [155, 6], [175, 4]), before: lift(1, [145, 8], [165, 6], [185, 4]), last: lift(1, [150, 8], [170, 6]), weights: ['150', '170', '185'] },
    { name: 'the top set, when the others are at its old weight', own: lift(1, [225, 5], [185, 8], [185, 8]), before: lift(1, [275, 5], [225, 8], [225, 8]), last: lift(1, [225, 8], [225, 8]), weights: ['275', '225', '225'] },
    { name: 'one of three equal sets, which goes along', own: lift(1, [135, 8], [135, 8], [135, 8]), before: lift(1, [140, 8], [140, 8], [140, 8]), last: lift(1, [145, 8], [145, 8]), weights: ['145', '145', '145'] },
    { name: 'but not once it was lighter than they were', own: lift(1, [135, 8], [135, 8], [135, 8]), before: lift(1, [140, 8], [140, 8], [130, 8]), last: lift(1, [145, 8], [145, 8]), weights: ['145', '145', '130'] },
    { name: 'the top set, though the routine has three equal ones', own: lift(1, [135, 8], [135, 8], [135, 8]), before: lift(1, [185, 5], [165, 8], [145, 10]), last: lift(1, [165, 8], [145, 10]), weights: ['185', '165', '145'] },
    { name: 'the same set every time', own: lift(1, [135, 8], [155, 6], [175, 4]), before: lift(1, [145, 8], [165, 6]), last: lift(1, [155, 8], [175, 6]), weights: ['155', '175', '175'] },
    { name: 'the last back-off set, on a day the top set was a bit lighter', own: lift(1, [225, 5], [185, 8], [185, 8]), before: lift(1, [230, 5], [190, 8], [190, 8]), last: lift(1, [220, 5], [190, 8]), weights: ['220', '190', '190'] },
    { name: 'the last set, back from a lighter week', own: lift(1, [135, 8], [155, 6], [175, 4]), before: lift(1, [115, 8], [135, 6], [150, 4]), last: lift(1, [135, 8], [155, 6]), weights: ['135', '155', '150'] },
    { name: 'the first set of a pyramid', own: lift(1, [135, 10], [185, 8], [225, 5]), before: lift(1, [140, 10], [190, 8], [230, 5]), last: lift(1, [190, 8], [235, 5]), weights: ['140', '190', '235'] },
  ])('a set you skipped last time starts where you left it: $name', ({ own, before, last, weights }) => {
    const draft = routineDraft({ id: 'r1', name: 'Push A', sets: own }, [did('Push A', 15, last), did('Push A', 12, before)])
    expect(draft.exercises[0].sets.map((s) => s.weight)).toEqual(weights)
  })

  it('skipping any sets changes no weights when the others stayed the same', () => {
    for (const own of [lift(1, [135, 8], [155, 6], [175, 4]), lift(1, [225, 5], [205, 8], [185, 8]), lift(1, [125, 8], [150, 6], [150, 6], [125, 8]), lift(1, [45, 10, 'warmup'], [50, 8], [100, 8], [40, 12, 'drop'])]) {
      for (let which = 1; which < 2 ** own.length; which++) {
        const last = own.filter((_, i) => which & (1 << i))
        const draft = routineDraft({ id: 'r1', name: 'Push A', sets: own }, [did('Push A', 15, last)])
        expect(draft.exercises[0].sets.map((s) => Number(s.weight)), `did ${last.map((s) => s.weight)}`).toEqual(own.map((s) => s.weight))
      }
    }
  })

  // Regression: kilograms are kept as pounds, to 0.01, so a set halfway between two weights went to either of them.
  it('in kilograms, too, whatever the weight', () => {
    const ramp = (...kg: number[]) => lift(1, ...kg.map((x): [number, number] => [fromInput(x, 'kg'), 8]))
    for (let kg = 20; kg <= 140; kg += 2.5) {
      const draft = routineDraft({ id: 'r1', name: 'Push A', sets: ramp(kg, kg + 5, kg + 10) }, [did('Push A', 15, ramp(kg + 2.5, kg + 7.5))])
      expect(draft.exercises[0].sets.map((s) => toDisplay(Number(s.weight), 'kg'))).toEqual([kg + 2.5, kg + 7.5, kg + 10])
    }
  })

  it('a routine saved from a workout starts at its weights, corrected ones too, and not at an older one’s', () => {
    const typo = did('Push A', 15, lift(1, [1400, 8], [140, 8]))
    const routine: Routine = { id: 'r1', name: 'Push A', sets: typo.sets, editedAt: typo.startedAt }
    const older = did('Push A', 10, lift(1, [100, 8], [100, 8]))
    expect(starts(routineDraft(routine, [{ ...typo, sets: lift(1, [140, 8], [140, 8]) }, older]))).toEqual(['140 × 8', '140 × 8'])
    expect(starts(routineDraft(routine, [older]))).toEqual(['1400 × 8', '140 × 8']) // that workout deleted since
  })

  it('a lift that is in a routine twice goes by the last workout with both', () => {
    const twice = (heavy: number, light: number) => [...lift(1, [heavy, 5]), ...lift(28, [30, 10]), ...lift(1, [light, 10])]
    const workouts = [did('Push A', 15, twice(0, 195).slice(1)), did('Push A', 12, twice(230, 190))]
    expect(starts(routineDraft({ id: 'r1', name: 'Push A', sets: twice(225, 185) }, workouts))).toEqual(['230 × 5', '30 × 10', '190 × 10'])
  })

  it('a routine you changed keeps its own weights until you do it again', () => {
    const routine: Routine = { id: 'r1', name: 'Push A', sets: lift(1, [130, 8]), editedAt: '2026-12-12T12:00:00.000Z' }
    const before = did('Push A', 10, lift(1, [140, 8]))
    expect(starts(routineDraft(routine, [before]))).toEqual(['130 × 8'])
    expect(starts(routineDraft(routine, [did('Push A', 14, lift(1, [135, 8])), before]))).toEqual(['135 × 8'])
  })

  it.each(['Evening Workout', 'Workout'])('workouts Forge named, like %s, have only their name in common', (name) => {
    expect(sameName([did(name, 10, [])], name)).toEqual([])
  })
})

it('editDraft keeps the ID and times, with every set checked off, and saves back the same sets', () => {
  const draft = editDraft(saved)

  expect(draft).toMatchObject({ id: 'w1', editing: true, startedAt: saved.startedAt, finishedAt: saved.finishedAt })
  // The same sets in the same order, bench twice. A normal set or no superset is left out, which the API reads as null.
  expect(toWorkout(draft, saved.finishedAt).sets).toEqual([
    { exerciseId: 1, weight: 95, reps: 10, kind: 'warmup', superset: 1 },
    { exerciseId: 1, weight: 135, reps: 8, superset: 1 },
    { exerciseId: 25, weight: 20, reps: 12, kind: 'failure', superset: 1 },
    { exerciseId: 1, weight: 115, reps: 10, kind: 'drop' },
  ])
})

it('toWorkout saves only checked-off sets with reps; an empty weight is bodyweight', () => {
  const draft: Draft = {
    ...emptyDraft(new Date('2026-10-10T21:00:00Z')),
    name: '  Legs  ',
    exercises: [
      {
        exerciseId: 14,
        sets: [
          { weight: '185', reps: '5', done: true },
          { weight: '185', reps: '5', done: false }, // not checked off
          { weight: '185', reps: '', done: true }, // no reps
        ],
      },
      { exerciseId: 8, sets: [{ weight: '', reps: '10', done: true }] },
    ],
  }

  expect(toWorkout(draft, '2026-10-10T22:00:00.000Z')).toEqual({
    name: 'Legs',
    startedAt: '2026-10-10T21:00:00.000Z',
    finishedAt: '2026-10-10T22:00:00.000Z',
    sets: [
      { exerciseId: 14, weight: 185, reps: 5 },
      { exerciseId: 8, weight: 0, reps: 10 },
    ],
  })
})

it('toWorkout saves cardio as distance and time, and repeating one shows its time as m:ss', () => {
  const draft: Draft = {
    ...emptyDraft(new Date('2026-10-10T21:00:00Z')),
    exercises: [
      {
        exerciseId: RUNNING,
        sets: [
          { weight: '', reps: '', distance: '3.1', time: '27:00', done: true },
          { weight: '', reps: '', distance: '', time: '10', kind: 'warmup', done: true }, // minutes; cardio has no kinds
          { weight: '', reps: '', distance: '', time: '', done: true }, // nothing to save
          { weight: '', reps: '', distance: '1', time: '', done: false }, // not checked off
        ],
      },
    ],
  }

  const sets = toWorkout(draft, '2026-10-10T21:30:00.000Z').sets

  expect(sets).toEqual([
    { exerciseId: RUNNING, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1620 },
    { exerciseId: RUNNING, weight: 0, reps: 0, distance: null, durationSeconds: 600 },
  ])
  expect(repeatDraft({ ...saved, sets }, []).exercises[0].sets).toEqual([
    { weight: '', reps: '', distance: '3.1', time: '27:00', done: false },
    { weight: '', reps: '', distance: '', time: '10:00', done: false },
  ])
})

it('routineDraft keeps the sets, reps, kinds, supersets, and each set’s weight, and leaves the rest for last time to fill', () => {
  const routine: Routine = {
    id: 'r1',
    name: 'Evening Workout', // a routine keeps its name, even one that reads like an automatic one
    sets: [
      ...saved.sets,
      { exerciseId: 1, weight: 0, reps: 5 }, // no weight: decided in the gym
      { exerciseId: RUNNING, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1620 },
    ],
  }
  const now = new Date(2026, 9, 10, 7)
  const draft = routineDraft(routine, [], now)

  expect(draft).toMatchObject({ name: 'Evening Workout', routineId: 'r1', startedAt: now.toISOString() })
  expect(draft.exercises).toEqual([
    {
      exerciseId: 1,
      superset: 1,
      sets: [
        { weight: '95', reps: '10', kind: 'warmup', done: false },
        { weight: '135', reps: '8', done: false },
      ],
    },
    { exerciseId: 25, superset: 1, sets: [{ weight: '20', reps: '12', kind: 'failure', done: false }] },
    {
      exerciseId: 1,
      sets: [
        { weight: '115', reps: '10', kind: 'drop', done: false },
        { weight: '', reps: '5', done: false },
      ],
    },
    { exerciseId: RUNNING, sets: [{ weight: '', reps: '', distance: '', time: '', done: false }] },
  ])
})

describe('routineUpdate, with today’s sets', () => {
  const [BENCH, ROW, FLY, CURL] = [1, 13, 5, 28]
  type Lift = [weight: number, reps: number, kind?: SetKind]
  const lift = (exerciseId: number, ...sets: Lift[]): WorkoutSet[] => sets.map(([weight, reps, kind]) => ({ exerciseId, weight, reps, kind }))
  /** An exercise as you left it in the logger; null: a set not checked off. */
  const did = (exerciseId: number, ...sets: (Lift | null)[]): DraftExercise => ({
    exerciseId,
    sets: sets.map((set) => ({ weight: String(set?.[0] ?? 100), reps: String(set?.[1] ?? 5), kind: set?.[2], done: !!set })),
  })
  const text = (sets: WorkoutSet[]) => sets.map((s) => `${s.exerciseId}: ${s.kind ?? ''}${s.weight} × ${s.reps}`)
  const [W, D] = ['warmup', 'drop'] as const

  it.each([
    { name: 'one bad set lowers nothing', routine: lift(BENCH, [135, 8], [135, 8], [135, 8]), today: [did(BENCH, [135, 8], [135, 8], [135, 6])] },
    { name: 'exactly the routine', routine: lift(BENCH, [135, 10], [135, 8], [135, 6]), today: [did(BENCH, [135, 10], [135, 8], [135, 6])] },
    { name: 'nothing but skipped sets', routine: lift(BENCH, [135, 8], [135, 8]), today: [did(BENCH, [135, 8], null)] },
    { name: 'another distance and time: a routine starts cardio from last time’s', routine: [{ exerciseId: RUNNING, weight: 0, reps: 0, distance: 3, durationSeconds: null }], today: [{ exerciseId: RUNNING, sets: [{ weight: '', reps: '', distance: '3.1', time: '27:00', done: true }] }] },
  ])('changes nothing after $name', ({ routine, today }) => {
    const { sets, changed, added } = routineUpdate(routine, today)
    expect([changed, added, sets]).toEqual([[], [], routine])
  })

  it.each([
    { name: 'goals go down only to the most you did at that weight', routine: lift(BENCH, [135, 8], [135, 8], [135, 8]), today: did(BENCH, [135, 6], [135, 6], [135, 5]), expected: lift(BENCH, [135, 6], [135, 6], [135, 6]) },
    { name: 'a new weight keeps the goals you met in another set', routine: lift(BENCH, [135, 8], [135, 8]), today: did(BENCH, [140, 8], [140, 6]), expected: lift(BENCH, [140, 8], [140, 8]) },
    { name: 'a set you skipped goes along with the others', routine: lift(BENCH, [135, 8], [135, 8]), today: did(BENCH, [140, 8], null), expected: lift(BENCH, [140, 8], [140, 8]) },
    { name: 'a set of another weight you skipped stays, in its place', routine: lift(BENCH, [135, 8], [145, 6], [155, 4]), today: did(BENCH, [135, 8], null, [160, 4]), expected: lift(BENCH, [135, 8], [145, 6], [160, 4]) },
    { name: 'a set more goes after the others like it', routine: lift(BENCH, [135, 8], [95, 12, D]), today: did(BENCH, [45, 10, W], [135, 8], [135, 7], [95, 12, D]), expected: lift(BENCH, [45, 10, W], [135, 8], [135, 8], [95, 12, D]) },
  ])('$name', ({ routine, today, expected }) => {
    const { sets, changed } = routineUpdate(routine, [today])
    expect(text(sets)).toEqual(text(expected))
    expect(changed).toEqual([BENCH])
  })

  it('keeps the exercises you skipped, a lift that is in it twice each for itself, and adds new ones at the end', () => {
    const routine = [...lift(BENCH, [225, 5]), ...lift(ROW, [135, 8]).map((s) => ({ ...s, superset: 1 })), ...lift(CURL, [30, 12]).map((s) => ({ ...s, superset: 1 })), ...lift(BENCH, [185, 10])]
    const pair = [did(FLY, [30, 12], [30, 10]), did(RUNNING - 1, [50, 15])].map((e) => ({ ...e, superset: 1 }))
    const { sets, changed, added, kept } = routineUpdate(routine, [did(BENCH, null), { ...did(ROW, null), superset: 1 }, did(BENCH, [190, 10]), ...pair, did(CURL + 1, null)])

    expect(text(sets)).toEqual(['1: 225 × 5', '13: 135 × 8', '28: 30 × 12', '1: 190 × 10', '5: 30 × 12', '5: 30 × 12', '35: 50 × 15'])
    expect({ changed, added, kept }).toEqual({ changed: [BENCH], added: [FLY, 35], kept: 3 })
    expect(sets.map((s) => s.superset)).toEqual([undefined, 1, 1, undefined, 2, 2, 2]) // a superset of its own, not the routine's
  })
})

// Regression: after you corrected a typo, Update went by the saved sets alone. The top set you'd skipped was gone, and the
// first back-off set took its place in the routine.
describe('withCorrections, for Update after an edit', () => {
  const finished = (...sets: [weight: number, reps: number][]): Workout => ({ ...saved, sets: sets.map(([weight, reps]) => ({ exerciseId: 1, weight, reps })) })
  const logged: DraftExercise[] = [{ exerciseId: 1, sets: [['225', '5', false], ['1900', '8', true], ['185', '8', true]].map(([weight, reps, done]) => ({ weight, reps, done }) as DraftExercise['sets'][number]) }]
  const routine = [[225, 5], [185, 8], [185, 8]].map(([weight, reps]): WorkoutSet => ({ exerciseId: 1, weight, reps }))
  const updated = (workout: Workout) => routineUpdate(routine, withCorrections(logged, workout)).sets.map((s) => s.weight)

  it('takes the sets you did as they’re saved now, and leaves the ones you skipped in their places', () => {
    expect(updated(finished([190, 8], [185, 8]))).toEqual([225, 190, 185])
  })

  // Regression: any set added, moved, or removed anywhere lost the ones you'd skipped, so 190 went over the 225.
  it.each([
    { name: 'added', sets: [[1, 190], [1, 185], [28, 30], [28, 30], [28, 30]] },
    { name: 'removed', sets: [[1, 190], [1, 185], [28, 30]] },
    { name: 'moved', sets: [[28, 30], [28, 30], [1, 190], [1, 185]] },
  ])('leaves the ones you skipped in their places when another lift’s sets were $name', ({ sets }) => {
    const row: DraftExercise = { exerciseId: 28, sets: [{ weight: '30', reps: '8', done: true }, { weight: '30', reps: '8', done: true }] }
    const today = withCorrections([...logged, row], { ...saved, sets: sets.map(([exerciseId, weight]) => ({ exerciseId, weight, reps: 8 })) })
    expect(routineUpdate(routine, today).sets.filter((s) => s.exerciseId === 1).map((s) => s.weight)).toEqual([225, 190, 185])
  })

  it('takes new lifts in the order and the supersets they’re saved with', () => {
    const did = (exerciseId: number): DraftExercise => ({ exerciseId, sets: [{ weight: '30', reps: '8', done: true }] })
    const superset = (...ids: number[]): Workout => ({ ...saved, sets: ids.map((exerciseId) => ({ exerciseId, weight: 30, reps: 8, superset: 1 })) })
    const added = (workout: Workout) => routineUpdate(routine, withCorrections([did(28), did(13)], workout)).sets.slice(3).map((s) => [s.exerciseId, s.superset])
    expect(added(superset(28, 13))).toEqual([[28, 1], [13, 1]])
    expect(added(superset(13, 28))).toEqual([[13, 1], [28, 1]])
  })

  it('goes by the saved sets alone once there are more or fewer of them', () => {
    expect(withCorrections(logged, finished([225, 5], [190, 8], [185, 8]))[0].sets.map((s) => [s.weight, s.done])).toEqual([['225', true], ['190', true], ['185', true]])
  })
})

describe('routineUpdate, when a lift is in the routine twice', () => {
  it('leaves both as they are if you took one of them out: there’s no telling which', () => {
    const lift = (exerciseId: number, weight: number, reps: number): WorkoutSet => ({ exerciseId, weight, reps })
    const did = (exerciseId: number, weight: string, reps: string): DraftExercise => ({ exerciseId, sets: [{ weight, reps, done: true }] })
    const { sets, changed, added } = routineUpdate([lift(1, 225, 5), lift(13, 135, 8), lift(1, 185, 10)], [did(13, '140', '8'), did(1, '190', '10')])
    expect(sets.map((s) => s.weight)).toEqual([225, 140, 185])
    expect({ changed, added }).toEqual({ changed: [13], added: [] })
  })
})

describe('supersets', () => {
  // Only the superset numbers matter here.
  const exercises = (...supersets: (number | undefined)[]): DraftExercise[] => supersets.map((superset, i) => ({ exerciseId: i, superset, sets: [] }))
  const numbers = (list: DraftExercise[]) => list.map((e) => e.superset)

  it.each([
    { name: 'starts a new superset, one past the highest number', list: exercises(undefined, undefined, 3), index: 0, expected: [4, 4, 3] },
    { name: 'never reuses a number left from an old superset', list: exercises(1, undefined), index: 0, expected: [2, 2] },
    { name: 'the next exercise joins this one’s superset', list: exercises(1, 1, undefined), index: 1, expected: [1, 1, 1] },
    { name: 'this exercise joins the next one’s superset', list: exercises(undefined, 2, 2), index: 0, expected: [2, 2, 2] },
    { name: 'two supersets become one', list: exercises(1, 1, 2, 2, undefined), index: 1, expected: [1, 1, 1, 1, undefined] },
  ])('supersetWithNext $name', ({ list, index, expected }) => {
    expect(numbers(supersetWithNext(list, index))).toEqual(expected)
  })

  it('leaveSuperset takes one exercise out', () => {
    expect(numbers(leaveSuperset(exercises(1, 1, 1), 2))).toEqual([1, 1, undefined])
  })

  it.each([
    { name: 'a pair becomes two exercises on their own', list: exercises(1, 1), index: 0, expected: [1, 2] },
    { name: 'the rest of the superset goes on together', list: exercises(1, 1, 1), index: 0, expected: [1, 2, 2] },
    { name: 'splits in the middle', list: exercises(1, 1, 1, 1), index: 1, expected: [1, 1, 2, 2] },
    { name: 'leaves the next superset alone', list: exercises(1, 1, 3, 3), index: 0, expected: [1, 4, 3, 3] },
  ])('separateFromNext $name', ({ list, index, expected }) => {
    expect(numbers(separateFromNext(list, index))).toEqual(expected)
  })

  const withSets = (superset: number | undefined, ...done: boolean[]): DraftExercise => ({ exerciseId: 1, superset, sets: done.map((d) => ({ weight: '', reps: '8', done: d })) })

  it.each([
    { name: 'rests after a set of an exercise on its own', list: [withSets(undefined, true), withSets(undefined, false)], index: 0, rests: true },
    { name: 'goes on to the next exercise in the superset', list: [withSets(1, true), withSets(1, false)], index: 0, rests: false },
    { name: 'rests after the round’s last exercise', list: [withSets(1, false), withSets(1, true)], index: 1, rests: true },
    { name: 'skips a later exercise that’s all done', list: [withSets(1, true), withSets(1, true), withSets(1, false)], index: 0, rests: false },
    { name: 'rests when the rest of the superset is all done', list: [withSets(1, true), withSets(1, true)], index: 0, rests: true },
    { name: 'a number no neighbour shares is no superset', list: [withSets(1, true), withSets(undefined, false), withSets(1, false)], index: 0, rests: true },
  ])('restsAfter $name', ({ list, index, rests }) => {
    expect(restsAfter(list, index)).toBe(rests)
  })
})

it.each([
  { name: 'keeps reps, kinds, and the superset, but not weights or checks', cardio: false, sets: [{ weight: '', reps: '10', kind: 'warmup', done: false }, { weight: '', reps: '8', done: false }] },
  { name: 'gives a cardio exercise empty sets', cardio: true, sets: [{ weight: '', reps: '', done: false }, { weight: '', reps: '', done: false }] },
])('replaceExercise $name', ({ cardio, sets }) => {
  const bench: DraftExercise = { exerciseId: 1, superset: 2, sets: [{ weight: '95', reps: '10', kind: 'warmup', done: true }, { weight: '135', reps: '8', done: false }] }
  expect(replaceExercise(bench, 7, cardio)).toEqual({ exerciseId: 7, superset: 2, sets })
})

describe('the workout builder', () => {
  const W = { weight: '95', reps: '10', kind: 'warmup' as const, done: false }
  const D = { weight: '115', reps: '10', kind: 'drop' as const, done: false }
  const normal = (reps: string) => ({ weight: '135', reps, done: false })
  const run = (distance: number | null, durationSeconds: number | null): WorkoutSet => ({ exerciseId: RUNNING, weight: 0, reps: 0, distance, durationSeconds })

  it('turns a plan day into the builder’s exercises and back', () => {
    const plan = [
      { exerciseId: 1, sets: 3, reps: 8 },
      { exerciseId: RUNNING, sets: 1, reps: 1 },
    ]
    const exercises = planExercisesToBuilder(plan, new Set([RUNNING]))

    expect(exercises).toEqual([
      { exerciseId: 1, sets: Array(3).fill({ weight: '', reps: '8', done: false }) },
      { exerciseId: RUNNING, sets: [{ weight: '', reps: '', distance: '', time: '', done: false }] },
    ])
    expect(builderToPlanExercises(exercises)).toEqual(plan)
  })

  // The API's nulls (a normal set, no superset) are left out, as editDraft's test shows: the same to the API.
  it.each([
    { name: 'warm-ups, a superset, and a drop set', sets: toWorkout(editDraft(saved), saved.finishedAt).sets },
    { name: 'sets with different reps', sets: [8, 8, 6].map((reps): WorkoutSet => ({ exerciseId: 1, weight: 135, reps })) },
    { name: 'cardio with a distance, a time, or both, in a superset', sets: [run(3.1, null), run(null, 1620), { ...run(3.1, 1620), superset: 2 }, { exerciseId: 8, weight: 0, reps: 20, superset: 2 }] },
  ])('a routine with $name comes back from the builder as it was', ({ sets }) => {
    expect(builderToRoutineSets(routineToBuilder({ sets }))).toEqual(sets)
  })

  it('a cardio exercise added to a routine saves a 1-minute stand-in, since the API wants a distance or time', () => {
    expect(builderToRoutineSets([planExerciseToBuilder({ exerciseId: RUNNING, sets: 1, reps: 1 }, true)])).toEqual([run(null, 60)])
  })

  it('builderToSets saves every set of a past workout, done; a cardio exercise needs a distance or time', () => {
    const bench = withNormalSets(planExerciseToBuilder({ exerciseId: 1, sets: 2, reps: 8 }, false), { weight: '135' })
    const running = planExerciseToBuilder({ exerciseId: RUNNING, sets: 1, reps: 1 }, true)
    const ran = withNormalSets(running, { distance: '3.1', time: '27:00' })

    expect(hasEmptySet([bench, running])).toBe(true)
    expect(hasEmptySet([bench, ran])).toBe(false)
    expect(builderToSets([bench, ran])).toEqual([
      { exerciseId: 1, weight: 135, reps: 8 },
      { exerciseId: 1, weight: 135, reps: 8 },
      run(3.1, 1620),
    ])
  })

  it.each([
    { name: 'adds copies of the last normal set after it', sets: [W, normal('8'), normal('6'), D], count: 4, expected: [W, normal('8'), normal('6'), normal('6'), normal('6'), D] },
    { name: 'takes the last normal sets off', sets: [W, normal('8'), normal('6'), D], count: 1, expected: [W, normal('8'), D] },
    { name: 'with only warm-ups, adds a normal copy of the last one', sets: [W, W], count: 1, expected: [W, W, { ...W, kind: undefined }] },
  ])('withSetCount $name, other kinds of sets staying as they are', ({ sets, count, expected }) => {
    expect(withSetCount({ exerciseId: 1, sets }, count).sets).toEqual(expected)
  })

  it('a new set copies the weight and reps of the set before it, and each set keeps its own weight when saved', () => {
    const bench = withSetCount({ exerciseId: 1, sets: [W, { weight: '135', reps: '8', done: false }, { weight: '155', reps: '6', done: false }] }, 3)
    expect(bench.sets[3]).toEqual({ weight: '155', reps: '6', done: false })

    const heavier = withSet(withSet(bench, 1, { weight: '145' }), 3, { weight: '165', reps: '4' })
    expect(builderToSets([heavier])).toEqual([
      { exerciseId: 1, weight: 95, reps: 10, kind: 'warmup' },
      { exerciseId: 1, weight: 145, reps: 8 },
      { exerciseId: 1, weight: 155, reps: 6 },
      { exerciseId: 1, weight: 165, reps: 4 },
    ])
    expect(routineDraft({ id: 'r1', name: 'Bench', sets: builderToRoutineSets([heavier]) }, []).exercises[0].sets.map((s) => s.weight)).toEqual(['95', '145', '155', '165'])
  })

  it('a routine’s set with no weight is an empty field, saved back as 0', () => {
    const sets: WorkoutSet[] = [{ exerciseId: 1, weight: 0, reps: 8 }]
    expect(routineToBuilder({ sets })[0].sets).toEqual([{ weight: '', reps: '8', done: false }])
    expect(builderToRoutineSets(routineToBuilder({ sets }))).toEqual(sets)
  })

  it('hasSetWithoutReps finds a lift’s set with its reps cleared, not a cardio one', () => {
    const running = planExerciseToBuilder({ exerciseId: RUNNING, sets: 1, reps: 1 }, true)
    expect(hasSetWithoutReps([{ exerciseId: 1, sets: [normal('8'), normal('')] }])).toBe(true)
    expect(hasSetWithoutReps([{ exerciseId: 1, sets: [normal('8')] }, running])).toBe(false)
  })

  it('withNormalSets changes only the normal sets', () => {
    expect(withNormalSets({ exerciseId: 1, sets: [W, normal('8'), normal('6'), D] }, { reps: '5' }).sets).toEqual([W, normal('5'), normal('5'), D])
  })
})
