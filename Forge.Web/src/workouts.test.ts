import { describe, expect, it } from 'vitest'
import type { Workout, WorkoutSet } from './api'
import {
  bestSet,
  exerciseNames,
  filterWorkouts,
  formatCardio,
  formatClock,
  formatDuration,
  formatSet,
  groupSets,
  groupSupersets,
  livePr,
  move,
  oneRepMax,
  parseDuration,
  personalRecords,
  platesPerSide,
  previousFor,

  progressionStep,
  recentSessions,
  setKindsSummary,
  setLabels,
  setsSummary,
  suggestWeight,
  volume,
  workoutLength,
  workoutTotals,
} from './workouts'

const BENCH = 1
const SQUAT = 14
const PULL_UP = 8
const RUNNING = 36

const set = (exerciseId: number, weight: number, reps: number): WorkoutSet => ({ exerciseId, weight, reps })
const run = (distance: number | null, durationSeconds: number | null): WorkoutSet => ({ exerciseId: RUNNING, weight: 0, reps: 0, distance, durationSeconds })
const workout = (id: string, day: number, sets: WorkoutSet[]): Workout => ({
  id,
  name: 'Workout',
  startedAt: `2026-10-${String(day).padStart(2, '0')}T21:00:00Z`,
  finishedAt: `2026-10-${String(day).padStart(2, '0')}T22:00:00Z`,
  sets,
})

it.each([
  { name: 'keeps a run of one exercise together', sets: [set(BENCH, 135, 8), set(BENCH, 135, 6), set(SQUAT, 185, 5)], groups: [[BENCH, 2], [SQUAT, 1]] },
  { name: 'gives an exercise done twice a group each time', sets: [set(BENCH, 135, 8), set(SQUAT, 185, 5), set(BENCH, 135, 6)], groups: [[BENCH, 1], [SQUAT, 1], [BENCH, 1]] },
  { name: 'starts a new group where a superset ends', sets: [{ ...set(SQUAT, 185, 5), superset: 1 }, set(SQUAT, 135, 10)], groups: [[SQUAT, 1], [SQUAT, 1]] },
  { name: 'reads no superset from the API (null) and from the app (missing) alike', sets: [{ ...set(BENCH, 135, 8), superset: null }, set(BENCH, 135, 6)], groups: [[BENCH, 2]] },
])('groupSets $name', ({ sets, groups }) => {
  expect(groupSets(sets).map((g) => [g.exerciseId, g.sets.length])).toEqual(groups)
})

it('exerciseNames lists each exercise once, in the order first done, and calls an unknown one "Exercise"', () => {
  const names = new Map([
    [BENCH, 'Bench Press'],
    [SQUAT, 'Squat'],
  ])
  expect(exerciseNames([set(BENCH, 95, 10), set(SQUAT, 185, 5), set(BENCH, 135, 8), set(PULL_UP, 0, 8)], names)).toEqual(['Bench Press', 'Squat', 'Exercise'])
})

describe('previousFor', () => {
  const warmup = (weight: number, reps: number): WorkoutSet => ({ ...set(BENCH, weight, reps), kind: 'warmup' })
  const lastTime = [warmup(45, 10), warmup(95, 5), set(BENCH, 135, 8), set(BENCH, 135, 7)]
  const W = { kind: 'warmup' as const }
  const D = { kind: 'drop' as const }
  const N = {}
  const drop: WorkoutSet = { ...set(BENCH, 95, 12), kind: 'drop' }

  it.each([
    { name: 'a warm-up matches the warm-up in its place', sets: [W, W, N], index: 1, expected: warmup(95, 5) },
    { name: 'a working set matches by its place among working sets', sets: [W, N, N], index: 2, expected: set(BENCH, 135, 7) },
    { name: 'a set to failure is a working set', sets: [N, { kind: 'failure' as const }], index: 1, expected: set(BENCH, 135, 7) },
    { name: 'a drop set matches a drop set', sets: [N, D], index: 1, previous: [set(BENCH, 135, 8), set(BENCH, 135, 7), drop], expected: drop },
    { name: 'a drop set goes by its place among the working sets when last time had none', sets: [N, D], index: 1, expected: set(BENCH, 135, 7) },
    { name: 'a working set doesn’t match a drop set', sets: [N, N, N], index: 2, previous: [set(BENCH, 135, 8), set(BENCH, 135, 7), drop], expected: set(BENCH, 135, 7) },
    { name: 'past last time’s sets, the last of its kind', sets: [N, N, N], index: 2, expected: set(BENCH, 135, 7) },
    { name: 'a warm-up never matches a working set', sets: [W], index: 0, previous: [set(BENCH, 135, 8)], expected: undefined },
    { name: 'nothing last time', sets: [N], index: 0, previous: [], expected: undefined },
  ])('$name', ({ sets, index, previous = lastTime, expected }) => {
    expect(previousFor(previous, sets, index)).toEqual(expected)
  })
})

it.each([
  { name: 'numbers normal sets', kinds: [undefined, undefined, undefined], labels: ['1', '2', '3'] },
  { name: 'warm-ups don’t use up numbers', kinds: ['warmup', 'warmup', undefined, undefined], labels: ['W', 'W', '1', '2'] },
  { name: 'marks drop and failure sets', kinds: [undefined, 'drop', undefined, 'failure'], labels: ['1', 'D', '2', 'F'] },
  { name: 'reads the API’s null as a normal set', kinds: [null], labels: ['1'] },
] as const)('setLabels $name', ({ kinds, labels }) => {
  expect(setLabels(kinds.map((kind) => ({ kind })))).toEqual(labels)
})

it.each([
  { kinds: [undefined, null], summary: '' },
  { kinds: ['drop', 'warmup', undefined, 'warmup'], summary: '+2 warm-ups, 1 drop set' },
  { kinds: ['failure', undefined, 'failure'], summary: '+2 failures' },
] as const)('setKindsSummary($kinds) is "$summary"', ({ kinds, summary }) => {
  expect(setKindsSummary(kinds.map((kind) => ({ kind })))).toBe(summary)
})

it.each([
  { name: 'keeps neighbours with one number together', supersets: [undefined, 1, 1, undefined], groups: [[0], [1, 2], [3]] },
  { name: 'a number no neighbour shares is no superset', supersets: [1, undefined, 1], groups: [[0], [1], [2]] },
  { name: 'two supersets side by side stay apart', supersets: [1, 1, 2, 2], groups: [[0, 1], [2, 3]] },
  { name: 'reads null as no superset', supersets: [null, null], groups: [[0], [1]] },
])('groupSupersets $name', ({ supersets, groups }) => {
  expect(groupSupersets([...supersets.keys()], (i) => supersets[i])).toEqual(groups)
})

it.each([
  { by: -1, expected: ['b', 'a', 'c'] },
  { by: 1, expected: ['a', 'c', 'b'] },
])('move by $by swaps with that neighbour', ({ by, expected }) => {
  expect(move(['a', 'b', 'c'], 1, by)).toEqual(expected)
})

it('oneRepMax uses Epley, and a single rep is the weight itself', () => {
  expect(oneRepMax(135, 8)).toBeCloseTo(171)
  expect(oneRepMax(225, 1)).toBe(225)
})

describe('livePr', () => {
  const saved = [workout('a', 1, [set(BENCH, 135, 8)])]

  it('marks the best done set once it beats every saved workout', () => {
    expect(livePr(saved, BENCH, [set(BENCH, 135, 8), undefined, set(BENCH, 145, 8), set(BENCH, 140, 8)])).toBe(2)
    expect(livePr(saved, BENCH, [set(BENCH, 135, 8), undefined])).toBeUndefined() // a tie isn't a PR
  })

  it('never on the first try, and not against the workout being edited', () => {
    expect(livePr(saved, SQUAT, [set(SQUAT, 225, 5)])).toBeUndefined()
    expect(livePr(saved, BENCH, [set(BENCH, 135, 8)], 'a')).toBeUndefined()
  })
})

describe('personalRecords', () => {
  it('marks a set that beats every earlier workout, at most one per exercise, never on the first try', () => {
    const first = workout('a', 1, [set(BENCH, 135, 8), set(SQUAT, 185, 5)])
    const second = workout('b', 3, [set(BENCH, 140, 8), set(BENCH, 145, 8), set(SQUAT, 185, 5)])
    const third = workout('c', 5, [set(BENCH, 140, 6)])

    // Newest first, as the API returns them; order doesn't matter.
    const records = personalRecords([third, second, first])

    expect(records.get('a')).toEqual(new Set()) // first time: nothing to beat
    expect(records.get('b')).toEqual(new Set([second.sets[1]])) // the 145 set, not 140 too; squat only tied
    expect(records.get('c')).toEqual(new Set())
  })

  it('ranks bodyweight sets by reps', () => {
    const b = workout('b', 2, [set(PULL_UP, 0, 10)])
    const records = personalRecords([workout('a', 1, [set(PULL_UP, 0, 8)]), b])
    expect(records.get('b')).toEqual(new Set(b.sets))
  })

  it('ranks cardio by distance: a PR is your longest', () => {
    const b = workout('b', 2, [run(3.1, 1800)])
    const records = personalRecords([workout('a', 1, [run(3, 1700)]), b, workout('c', 3, [run(2, 900)])])
    expect(records.get('b')).toEqual(new Set(b.sets))
    expect(records.get('c')).toEqual(new Set())
  })

  // Regression: minutes were compared with miles, so a short swim from the Watch, which has no distance, was a PR over a mile.
  it('ranks cardio without a distance by its time, below any with one', () => {
    const swims = [workout('first', 1, [run(null, 1200)]), workout('longer', 2, [run(null, 1800)]), workout('mile', 3, [run(1, 2700)]), workout('hour', 4, [run(null, 3600)]), workout('further', 5, [run(1.2, 3000)])]
    const records = personalRecords(swims)
    expect(swims.filter((w) => records.get(w.id)!.size > 0).map((w) => w.id)).toEqual(['longer', 'further']) // the first distance has none to beat
    expect(bestSet(swims.slice(0, 4), RUNNING)?.workout.id).toBe('mile')
    expect(livePr(swims, RUNNING, [run(null, 7200), run(1.3, 2800)])).toBe(1)
    expect(livePr(swims.slice(0, 2), RUNNING, [run(0.5, 900)])).toBeUndefined()
  })
})

it('bestSet finds the highest estimated 1RM and its workout', () => {
  const workouts = [workout('b', 3, [set(BENCH, 185, 2)]), workout('a', 1, [set(BENCH, 155, 10)])]
  // 155 × 10 ≈ 206.7 beats 185 × 2 ≈ 197.3
  expect(bestSet(workouts, BENCH)).toEqual({ set: set(BENCH, 155, 10), workout: workouts[1] })
  expect(bestSet(workouts, SQUAT)).toBeUndefined()
})


it('volume, formatSet, and formatDuration', () => {
  expect(volume(workout('a', 1, [set(BENCH, 135, 8), set(PULL_UP, 0, 10)]))).toBe(1080)
  expect(formatSet(set(BENCH, 137.5, 8))).toBe('137.5 lb × 8')
  expect(formatSet(set(PULL_UP, 0, 12))).toBe('12 reps')
  expect(formatDuration(48 * 60_000)).toBe('48m')
  expect(formatDuration(65 * 60_000)).toBe('1h 5m')
  expect(formatDuration(5_000)).toBe('<1m')
})

it('formats cardio sets with their pace, and reads times as minutes or m:ss', () => {
  expect(formatSet(run(3.1, 1620))).toBe('3.1 mi · 27:00 · 8:42 /mi')
  expect(formatSet(run(null, 1800))).toBe('30:00')
  expect(formatSet(run(2, null))).toBe('2 mi')
  expect(formatCardio(run(3.1, 1620))).toBe('3.1 mi')
  expect(formatCardio(run(null, 1800))).toBe('30:00')
  expect(formatClock(3_900_000)).toBe('1:05:00')
  expect(parseDuration('27:30')).toBe(1650)
  expect(parseDuration(' 1:05:00 ')).toBe(3900)
  expect(parseDuration('27')).toBe(1620)
  expect(parseDuration('27.5')).toBe(1650)
  expect(parseDuration('')).toBeNaN()
  expect(parseDuration('2:x')).toBeNaN()
})

it.each([
  [[set(BENCH, 135, 10), set(BENCH, 135, 8), set(BENCH, 135, 8)], '3 sets · 10, 8, 8 reps'],
  [[set(PULL_UP, 0, 12)], '1 set · 12 reps'],
  [[run(3.1, 1620)], '1 set'],
])('setsSummary(%o) is %s', (sets, expected) => {
  expect(setsSummary(sets)).toBe(expected)
})

it('workoutTotals and workoutLength count cardio', () => {
  const mixed = workout('a', 1, [set(BENCH, 100, 5), run(3.1, 1620)])
  expect(workoutTotals(mixed)).toBe('500 lb · 3.1 mi')
  expect(workoutTotals(workout('b', 1, [set(PULL_UP, 0, 10)]))).toBe('')
  expect(workoutLength(mixed)).toBe(60 * 60_000)
  // A 27-minute run logged in a 2-minute workout took 27 minutes.
  expect(workoutLength({ ...workout('c', 1, [run(3.1, 1620)]), finishedAt: '2026-10-01T21:02:00Z' })).toBe(27 * 60_000)
})

describe('progressionStep', () => {
  const last = [set(BENCH, 135, 8), set(BENCH, 135, 8), set(BENCH, 135, 9)]

  it('adds 5 lb, or 10 for legs, when every target rep was hit', () => {
    expect(progressionStep(last, [8, 8, 8], false)).toBe(5)
    expect(progressionStep(last, [8, 8], true)).toBe(10)
  })

  it('adds nothing after a missed rep or fewer sets, for bodyweight, or without targets', () => {
    expect(progressionStep([set(BENCH, 135, 8), set(BENCH, 135, 7)], [8, 8], false)).toBe(0)
    expect(progressionStep(last, [8, 8, 8, 8], false)).toBe(0)
    expect(progressionStep([set(PULL_UP, 0, 10)], [8], false)).toBe(0)
    expect(progressionStep(last, [NaN, 8, 8], false)).toBe(0) // an empty reps field
    expect(progressionStep([set(BENCH, 135, 8), set(BENCH, 135, 8), { ...set(BENCH, 95, 12), kind: 'drop' }], [8, 8, 8], false)).toBe(0) // the third was a drop set
    expect(progressionStep([], [8], false)).toBe(0)
  })
})

describe('suggestWeight', () => {
  const warmup: WorkoutSet = { ...set(BENCH, 95, 5), kind: 'warmup' }
  const drop: WorkoutSet = { ...set(BENCH, 120, 12), kind: 'drop' }
  const W = { kind: 'warmup' as const, reps: '' }
  const target = (reps: number) => ({ reps: String(reps) })
  const lastTime = [warmup, set(BENCH, 185, 8), set(BENCH, 185, 8)]

  it.each([
    { name: 'keeps the weight after a set that hit the target', today: [set(BENCH, 190, 8)], expected: { weight: 190, reps: 8, reason: 'hit 8/8 last set' } },
    { name: 'keeps it after a set 1 or 2 reps short', today: [set(BENCH, 190, 7)], expected: { weight: 190, reps: 8, reason: 'got 7/8 last set' } },
    { name: 'adds a step after a set 3 reps over', today: [set(BENCH, 190, 11)], expected: { weight: 195, reps: 8, reason: 'hit 11/8 last set' } },
    { name: 'adds twice that for legs', today: [set(BENCH, 190, 11)], legs: true, expected: { weight: 200, reps: 8, reason: 'hit 11/8 last set' } },
    { name: 'drops about 5% after a set 3 reps short', today: [set(BENCH, 190, 5)], expected: { weight: 180, reps: 8, reason: 'missed reps: 5/8 last set' } },
    { name: 'goes from the latest set, warm-ups aside', today: [set(BENCH, 190, 5), set(BENCH, 180, 8), warmup], index: 3, expected: { weight: 180, reps: 8, reason: 'hit 8/8 last set' } },
    { name: 'and drop sets aside', today: [set(BENCH, 190, 8), drop], index: 2, expected: { weight: 190, reps: 8, reason: 'hit 8/8 last set' } },
    { name: 'never adds weight after a miss, even under one 5 lb step', today: [set(BENCH, 3, 5)], expected: { weight: 3, reps: 8, reason: 'missed reps: 5/8 last set' } },
  ])('$name', ({ today, index = 1, legs = false, expected }) => {
    const sets = [target(8), target(8), target(8), target(8)]
    expect(suggestWeight({ history: [lastTime], today, index, sets, legs })).toEqual(expected)
  })

  it('starts from last time: a step more after every rep, the same weight after a miss', () => {
    expect(suggestWeight({ history: [lastTime], today: [], index: 0, sets: [target(8)], legs: false })).toEqual({ weight: 190, reps: 8, reason: 'every rep last time' })
    expect(suggestWeight({ history: [lastTime], today: [], index: 0, sets: [target(10)], legs: false })).toEqual({ weight: 185, reps: 10, reason: 'as last time' })
  })

  it('takes last time\'s reps as the target when the set has none', () => {
    expect(suggestWeight({ history: [lastTime], today: [set(BENCH, 190, 5)], index: 1, sets: [{ reps: '5' }, { reps: '' }], legs: false })).toMatchObject({ weight: 180, reps: 8 })
  })

  it('deloads 10% after missing the target on the set in each of the last 2 workouts', () => {
    const missed = [[set(BENCH, 200, 6)], [set(BENCH, 200, 7)]]
    expect(suggestWeight({ history: missed, today: [], index: 0, sets: [target(8)], legs: false })).toEqual({ weight: 180, reps: 8, reason: 'missed reps twice: deload' })
    expect(suggestWeight({ history: [missed[0], [set(BENCH, 200, 8)]], today: [], index: 0, sets: [target(8)], legs: false })?.weight).toBe(200)
  })

  it('keeps the weight instead when there is nothing lighter to load', () => {
    const missed = [[set(BENCH, 3, 6)], [set(BENCH, 3, 7)]]
    expect(suggestWeight({ history: missed, today: [], index: 0, sets: [target(8)], legs: false })).toEqual({ weight: 3, reps: 8, reason: 'as last time' })
  })

  it('keeps last time\'s weight for a warm-up, even after a working set', () => {
    expect(suggestWeight({ history: [lastTime], today: [set(BENCH, 190, 11)], index: 1, sets: [target(8), W], legs: false })).toEqual({ weight: 95, reps: 5, reason: 'warm-up, as last time' })
  })

  it('keeps last time\'s weight for a drop set, even after a working set', () => {
    const history = [[set(BENCH, 185, 8), set(BENCH, 185, 8), drop]]
    expect(suggestWeight({ history, today: [set(BENCH, 190, 11)], index: 1, sets: [target(8), { kind: 'drop', reps: '10' }], legs: false })).toEqual({ weight: 120, reps: 10, reason: 'as last time' })
  })

  it('has nothing to suggest with no history, or for bodyweight', () => {
    expect(suggestWeight({ history: [], today: [set(BENCH, 190, 8)], index: 1, sets: [target(8), target(8)], legs: false })).toBeUndefined()
    expect(suggestWeight({ history: [[set(PULL_UP, 0, 10)]], today: [], index: 0, sets: [target(8)], legs: false })).toBeUndefined()
  })

  it('recentSessions finds the exercise in its last workouts, newest first', () => {
    const workouts = [workout('d', 4, [set(BENCH, 195, 8)]), workout('c', 3, [set(SQUAT, 225, 5)]), workout('b', 2, [set(BENCH, 190, 8)]), workout('a', 1, [set(BENCH, 185, 8)])]
    expect(recentSessions(workouts, BENCH, 2)).toEqual([[set(BENCH, 195, 8)], [set(BENCH, 190, 8)]])
    expect(recentSessions(workouts, PULL_UP, 2)).toEqual([])
  })
})

describe('warm-ups never count', () => {
  // Heavier than the real sets, so it would win everywhere if it counted.
  const warmup: WorkoutSet = { ...set(BENCH, 225, 5), kind: 'warmup' }
  const lastTime = workout('a', 1, [set(BENCH, 135, 8)])

  it.each([
    { name: 'personalRecords: not a PR', value: () => personalRecords([lastTime, workout('b', 3, [warmup, set(BENCH, 135, 8)])]).get('b'), expected: new Set() },
    { name: 'personalRecords: after only warm-ups, the first real set is still the first time', value: () => personalRecords([workout('a', 1, [warmup]), workout('b', 3, [set(BENCH, 135, 8)])]).get('b'), expected: new Set() },
    { name: 'bestSet: not the best set', value: () => bestSet([workout('b', 3, [warmup]), lastTime], BENCH)?.set, expected: set(BENCH, 135, 8) },
    { name: 'livePr: not a PR while logging', value: () => livePr([lastTime], BENCH, [warmup]), expected: undefined },
    { name: 'volume: no pounds', value: () => volume(workout('b', 3, [warmup, set(BENCH, 135, 8)])), expected: 1080 },
    { name: 'progressionStep: not a target to hit', value: () => progressionStep([warmup, set(BENCH, 135, 8)], [8], false), expected: 5 },
  ])('$name', ({ value, expected }) => {
    expect(value()).toEqual(expected)
  })
})

it('platesPerSide loads the heaviest plates first, and says when it can\'t be exact', () => {
  expect(platesPerSide(225)).toEqual({ plates: [45, 45], loaded: 225 })
  expect(platesPerSide(185)).toEqual({ plates: [45, 25], loaded: 185 })
  expect(platesPerSide(140)).toEqual({ plates: [45, 2.5], loaded: 140 })
  expect(platesPerSide(137.5)).toEqual({ plates: [45], loaded: 135 })
  expect(platesPerSide(45)).toEqual({ plates: [], loaded: 45 })
})

it('filterWorkouts splits logged from Apple Watch workouts, and keeps one day', () => {
  const at = (id: string, day: number, source?: Workout['source']): Workout => ({ id, name: id, startedAt: new Date(2026, 11, day, 9).toISOString(), finishedAt: new Date(2026, 11, day, 10).toISOString(), sets: [], source })
  const workouts = [at('lift', 8), at('walk', 8, 'health'), at('run', 9, 'health'), at('push', 9, 'forge')]
  const ids = (list: Workout[]) => list.map((w) => w.id)
  expect(ids(filterWorkouts(workouts, 'all'))).toEqual(['lift', 'walk', 'run', 'push'])
  expect(ids(filterWorkouts(workouts, 'logged'))).toEqual(['lift', 'push'])
  expect(ids(filterWorkouts(workouts, 'watch'))).toEqual(['walk', 'run'])
  expect(ids(filterWorkouts(workouts, 'all', '2026-12-08'))).toEqual(['lift', 'walk'])
})
