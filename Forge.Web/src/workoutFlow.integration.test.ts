import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { achievementStats, badgesNewestFirst, earnedBadges, newlyEarned, weeklyStreak } from './achievements'
import * as api from './api'
import { editDraft, emptyDraft, repeatDraft, routineDraft, supersetWithNext, toWorkout, type Draft, type DraftExercise, type DraftSet } from './draft'
import { addDays } from './dates'
import { at, savedFile, wipePhone } from './phone.testutil'
import { muscleSets, streak, strengthSeries, topLifts, weekStatuses } from './progress'
import { openStore } from './store'
import { fromInputText, saveUnit, toDisplay, toInputText } from './units'
import { groupSets, personalRecords, recentSessions, showWeight, suggestWeight, volume } from './workouts'

// A workout from the logger to every number worked out from it, through the phone's real store (only the Filesystem
// plugin is in memory).
vi.mock('@capacitor/core', async (real) => (await import('./phone.testutil')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./phone.testutil'))

const BENCH = 1
const ROW = 13
const SQUAT = 14
const CURL = 28
const LATERAL = 25
const TODAY = '2026-12-17' // a Thursday

type Lift = [weight: number, reps: number, kind?: DraftSet['kind']]
const lift = (exerciseId: number, sets: Lift[]): DraftExercise => ({
  exerciseId,
  sets: sets.map(([weight, reps, kind]) => ({ weight: String(weight), reps: String(reps), kind, done: true })),
})
const draftOn = (day: string, exercises: DraftExercise[], name = 'Workout'): Draft => ({ ...emptyDraft(new Date(at(day))), name, exercises })

/** What Finish does: the checked-off sets saved under the draft's ID, an hour after it started. */
async function finish(draft: Draft) {
  return api.saveWorkout(draft.id, toWorkout(draft, draft.finishedAt ?? new Date(Date.parse(draft.startedAt) + 3_600_000).toISOString()))
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at(TODAY, 18)))
  wipePhone()
  await openStore()
})
afterEach(() => vi.useRealTimers())

// Regression: past weeks were judged by today's plan, so planning a Tuesday ended a streak of three weeks, and making
// Monday a rest day took every Monday out of the planned days in a row.
it('keeps your streaks when you change your plan', async () => {
  vi.setSystemTime(new Date(at('2026-11-23', 8))) // a Monday
  const fullBody = { name: 'Full body', exercises: [] }
  for (const day of [1, 3, 5]) await api.savePlanDay(day, fullBody)
  for (const day of ['11-23', '11-25', '11-27', '11-30', '12-02', '12-04', '12-07', '12-09', '12-11', '12-14', '12-16']) await finish(draftOn(`2026-${day}`, [lift(BENCH, [[135, 8]])]))
  vi.setSystemTime(new Date(at(TODAY, 18)))
  const streaks = async () => {
    await openStore() // as at the next launch
    const [workouts, plan] = await Promise.all([api.getWorkouts(), api.getPlan()])
    return { weeks: weeklyStreak(workouts, plan, TODAY), longest: achievementStats(workouts, plan).longestStreak, days: streak(plan, workouts, TODAY) }
  }
  const kept = { weeks: 3, longest: 3, days: 11 }
  expect(await streaks()).toEqual(kept)
  await api.savePlanDay(2, fullBody)
  expect(await streaks()).toEqual(kept)
  await api.makeRestDay(1)
  expect(await streaks()).toEqual(kept)
  // Clearing the whole plan to make another: the weeks so far still count.
  for (const day of [2, 3, 5]) await api.makeRestDay(day)
  for (const day of [1, 4]) await api.savePlanDay(day, fullBody)
  expect(await streaks()).toEqual({ ...kept, weeks: 4, longest: 4 }) // two days are enough this week now, and it has them
})

describe('a workout from start to finish, then edited and deleted', () => {
  // Mon and Thu, two weeks running. The last one, today, is logged in the test.
  async function history() {
    await finish(draftOn('2026-12-07', [lift(BENCH, [[95, 10, 'warmup'], [135, 8], [135, 8], [135, 8]]), lift(SQUAT, [[185, 5], [185, 5], [185, 5]])]))
    await finish(draftOn('2026-12-10', [lift(BENCH, [[135, 8], [135, 8], [135, 8]]), lift(SQUAT, [[195, 5]])]))
    await finish(draftOn('2026-12-14', [lift(BENCH, [[140, 8], [140, 8], [140, 8]])]))
  }
  // A heavy warm-up single (left out of PRs and badges), three sets of 145, and a 225 squat single.
  const today = () => draftOn(TODAY, [lift(BENCH, [[225, 1, 'warmup'], [145, 8], [145, 8], [145, 8]]), lift(SQUAT, [[225, 1]])])
  const plan: api.PlanDay[] = [1, 4].map((dayOfWeek) => ({ dayOfWeek, name: 'Full body', createdAt: at('2026-12-07', 9), exercises: [] }))

  it('updates PRs, badges, streaks, progress and the next weight, and keeps it all after a relaunch', async () => {
    await history()
    const before = achievementStats(await api.getWorkouts(), plan)
    expect(streak(plan, await api.getWorkouts(), TODAY)).toBe(3) // today isn't missed yet

    const draft = today()
    const saved = await finish(draft)
    await openStore() // as at the next launch
    const workouts = await api.getWorkouts()
    expect(workouts.map((w) => w.id)[0]).toBe(draft.id)
    expect(savedFile<api.Workout[]>('workouts')).toHaveLength(4)

    // PRs: the first time isn't one; 145×8 beats 140×8; the 225 single (e1RM 225) doesn't beat 195×5 (227.5).
    const prs = personalRecords(workouts)
    const prIn = (id: string) => [...prs.get(id)!].map((s) => `${s.exerciseId}:${s.weight}x${s.reps}`)
    expect(workouts.map((w) => prIn(w.id)).reverse()).toEqual([[], ['14:195x5'], ['1:140x8'], ['1:145x8']])

    const after = achievementStats(workouts, plan)
    expect(after).toMatchObject({ workouts: 4, prs: 3, longestStreak: 2 })
    expect(after.heaviest.get(BENCH)).toBe(145) // not the 225 warm-up
    expect(after.heaviest.get(SQUAT)).toBe(225)
    expect(after.volume).toBe(before.volume + 145 * 8 * 3 + 225)
    expect(newlyEarned(before, after).map((b) => b.id)).toEqual(['squat-225'])
    expect(badgesNewestFirst(workouts, plan).map((b) => b.id)).toEqual(['squat-225', 'bench-135', 'workouts-1'])

    expect(streak(plan, workouts, TODAY)).toBe(4)
    expect(weeklyStreak(workouts, plan, TODAY)).toBe(2)
    expect(weekStatuses(plan, workouts, TODAY, 2).flat().map((d) => d.status).join(' ')).toBe(
      'done rest rest done rest rest rest done rest rest done rest rest rest',
    )
    expect(weekStatuses(plan, workouts, TODAY, 1)[0][3].workoutIds).toEqual([saved.id])

    expect(topLifts(workouts)).toEqual([BENCH, SQUAT])
    expect(strengthSeries(workouts, BENCH, '2026-12-01').map((p) => Math.round(p.value))).toEqual([171, 171, 177, 184])
    const exercises = await api.getExercises()
    expect(muscleSets(workouts, exercises, '2026-12-07', '2026-12-20')).toEqual(
      expect.arrayContaining([{ group: 'Chest', weeklySets: 6 }, { group: 'Legs', weeklySets: 3 }, { group: 'Back', weeklySets: 0 }]),
    )

    // Next bench session: the warm-up as last time, then 5 lb more, since every working rep was hit.
    const next = repeatDraft(saved, workouts, new Date(at('2026-12-21')))
    const bench = next.exercises[0]
    const suggest = (index: number) =>
      suggestWeight({ history: recentSessions(workouts, BENCH, 3), today: [], index, sets: bench.sets, legs: false })
    expect(suggest(0)).toMatchObject({ weight: 225, reason: 'warm-up, as last time' })
    expect(suggest(1)).toMatchObject({ weight: 150, reps: 8, reason: 'every rep last time' })
  })

  it('works everything out again when the workout is edited, then deleted', async () => {
    await history()
    const draft = today()
    await finish(draft)

    // Opened from History: the 145s were really 140s, and the squat single was 205.
    const edit = editDraft((await api.getWorkouts())[0])
    expect(edit.exercises.map((e) => e.sets.every((s) => s.done))).toEqual([true, true])
    edit.exercises[0].sets.slice(1).forEach((s) => (s.weight = '140'))
    edit.exercises[1].sets[0].weight = '205'
    await finish(edit)

    let workouts = await api.getWorkouts()
    expect(workouts).toHaveLength(4)
    expect(workouts[0]).toMatchObject({ id: draft.id, startedAt: draft.startedAt })
    expect(personalRecords(workouts).get(draft.id)!.size).toBe(0) // 140×8 only ties
    const edited = achievementStats(workouts, plan)
    expect(edited).toMatchObject({ prs: 2 })
    expect(edited.heaviest.get(SQUAT)).toBe(205)
    expect(earnedBadges(edited).map((b) => b.id)).not.toContain('squat-225')

    await api.deleteWorkout(draft.id)
    await openStore()
    workouts = await api.getWorkouts()
    expect(workouts).toHaveLength(3)
    expect(streak(plan, workouts, TODAY)).toBe(3)
    expect(weeklyStreak(workouts, plan, TODAY)).toBe(1) // this week isn't met yet; last week was
    expect(achievementStats(workouts, plan)).toMatchObject({ workouts: 3, prs: 2, longestStreak: 1 })
    expect(recentSessions(workouts, BENCH, 1)[0].map((s) => s.weight)).toEqual([140, 140, 140])
  })
})

describe('set kinds, supersets and routines', () => {
  // Bench and rows as a superset, then curls with a drop set and a set to failure.
  const push = () => {
    const exercises = supersetWithNext(
      [lift(BENCH, [[95, 10, 'warmup'], [135, 8], [135, 8]]), lift(ROW, [[60, 10], [60, 10]]), lift(CURL, [[30, 10], [20, 12, 'drop'], [20, 9, 'failure']])],
      0,
    )
    return draftOn('2026-12-14', exercises, 'Push A')
  }

  it('saves kinds and supersets as logged, and edits without changing them', async () => {
    const saved = await finish(push())
    await openStore()
    const [workout] = await api.getWorkouts()
    expect(groupSets(workout.sets).map((g) => [g.exerciseId, g.sets.length, g.sets[0].superset ?? null])).toEqual([
      [BENCH, 3, 1],
      [ROW, 2, 1],
      [CURL, 3, null],
    ])
    expect(workout.sets.map((s) => s.kind ?? '')).toEqual(['warmup', '', '', '', '', '', 'drop', 'failure'])
    expect(volume(workout)).toBe(135 * 8 * 2 + 60 * 10 * 2 + 30 * 10 + 20 * 12 + 20 * 9) // warm-up aside

    await finish(editDraft(workout)) // opened and saved again, nothing changed
    expect((await api.getWorkouts())[0]).toEqual(workout)
    expect(saved.id).toBe(workout.id)
  })

  it('turns a saved routine into a workout with the same sets, weights, kinds and supersets', async () => {
    const workout = await finish(push())
    const routine = await api.saveRoutine(api.randomId(), { name: ' Push A ', sets: workout.sets })
    await openStore()
    const [stored] = await api.getRoutines()
    expect(stored).toEqual(JSON.parse(JSON.stringify(routine)))
    expect(stored.name).toBe('Push A')

    const draft = routineDraft(stored, await api.getWorkouts(), new Date(at('2026-12-17')))
    expect(draft).toMatchObject({ name: 'Push A', routineId: routine.id })
    expect(draft.exercises.flatMap((e) => e.sets.map((s) => s.done))).not.toContain(true)
    expect(draft.exercises[2].sets.map((s) => s.weight)).toEqual(['30', '20', '20']) // each set's own weight

    draft.exercises.forEach((e) => e.sets.forEach((s) => (s.done = true)))
    const again = await finish(draft)
    expect(again.sets.map(({ exerciseId, weight, reps, kind, superset }) => ({ exerciseId, weight, reps, kind: kind ?? null, superset: superset ?? null }))).toEqual(
      workout.sets.map(({ exerciseId, weight, reps, kind, superset }) => ({ exerciseId, weight, reps, kind: kind ?? null, superset: superset ?? null })),
    )
    // The same weights as last time: no PRs.
    expect(personalRecords(await api.getWorkouts()).get(again.id)!.size).toBe(0)
  })

  it('leaves a set with no weight in a routine for the gym, and saves it as bodyweight if left empty', async () => {
    const routine = await api.saveRoutine('r', { name: 'Raises', sets: [{ exerciseId: LATERAL, weight: 0, reps: 15 }, { exerciseId: LATERAL, weight: 15, reps: 12 }] })
    const draft = routineDraft(routine, [])
    expect(draft.exercises[0].sets.map((s) => s.weight)).toEqual(['', '15'])
    draft.exercises[0].sets.forEach((s) => (s.done = true))
    expect((await finish(draft)).sets.map((s) => s.weight)).toEqual([0, 15])
  })
})

describe('kilograms, kept in pounds', () => {
  beforeEach(() => saveUnit('kg'))
  /** A set at a weight typed in kg. */
  const typed = (exerciseId: number, kg: string, reps = 5) => lift(exerciseId, [[Number(fromInputText(kg)), reps]])

  it('saves a weight typed in kg the same every time, through many edits, and never takes a repeat for a PR', async () => {
    const first = await finish(draftOn('2026-12-14', [typed(BENCH, '100')]))
    expect(first.sets[0].weight).toBe(220.46)
    expect(toDisplay(first.sets[0].weight)).toBe(100)
    expect(showWeight(first.sets[0].weight)).toBe('100 kg')

    // Opened and saved 50 times, the field retyped as shown each time.
    for (let i = 0; i < 50; i++) {
      const edit = editDraft((await api.getWorkouts())[0])
      edit.exercises[0].sets[0].weight = fromInputText(toInputText(edit.exercises[0].sets[0].weight))
      await finish(edit)
    }
    expect((await api.getWorkouts())[0].sets[0].weight).toBe(220.46)

    const repeat = await finish(draftOn('2026-12-17', [typed(BENCH, '100')]))
    expect(personalRecords(await api.getWorkouts()).get(repeat.id)!.size).toBe(0)
    const heavier = await finish(draftOn('2026-12-18', [typed(BENCH, '100.5')]))
    expect(personalRecords(await api.getWorkouts()).get(heavier.id)!.size).toBe(1)
  })

  it('settles a pound weight shown in kg after one retype, never drifting further', () => {
    let lb = '135'
    const seen = new Set<string>()
    for (let i = 0; i < 20; i++) {
      lb = fromInputText(toInputText(lb, 'kg'), 'kg')
      seen.add(lb)
    }
    expect([...seen]).toEqual(['134.92']) // 61.2 kg
    expect(toInputText(lb, 'lb')).toBe('134.92')
    expect(Math.abs(Number(lb) - 135)).toBeLessThan(0.1)
  })

  it('steps up to the same pounds as typing that kg, however many sessions in a row the suggestion is taken', async () => {
    await finish(draftOn('2026-10-19', [typed(BENCH, '100', 8)]))
    // Eight weeks of taking the hint: the weight field left empty, filled from the suggestion as the set is checked off.
    for (let week = 1; week <= 8; week++) {
      const sets: DraftSet[] = [{ weight: '', reps: '8', done: false }]
      const hint = suggestWeight({ history: recentSessions(await api.getWorkouts(), BENCH, 3), today: [], index: 0, sets, legs: false })!
      await finish(draftOn(addDays('2026-10-19', 7 * week), [{ exerciseId: BENCH, sets: [{ ...sets[0], weight: String(hint.weight), done: true }] }]))
    }
    const [latest] = await api.getWorkouts()
    expect(toDisplay(latest.sets[0].weight)).toBe(120)
    expect(latest.sets[0].weight).toBe(Number(fromInputText('120')))

    // 120 kg typed next time is the same weight, not a PR.
    const repeat = await finish(draftOn(TODAY, [typed(BENCH, '120', 8)]))
    expect(personalRecords(await api.getWorkouts()).get(repeat.id)!.size).toBe(0)
  })

  it('steps up mid-workout (3 reps over on the last set) to the same pounds as typing that kg', () => {
    const kg = (typed: string) => Number(fromInputText(typed))
    const set = (weight: number, reps: number) => ({ exerciseId: BENCH, weight, reps })
    // 22.5 kg: one where adding 2.5 kg in pounds lands 0.01 lb off typing 25.
    const hint = suggestWeight({ history: [[set(kg('22.5'), 8)]], today: [set(kg('22.5'), 11)], index: 1, sets: [{ reps: '8' }, { reps: '8' }], legs: false })!
    expect(hint.weight).toBe(kg('25'))
  })

  it('reads a decimal comma in a weight, as the keypad types it in comma regions', async () => {
    const set = (weight: string) => ({ weight, reps: '12', done: true })
    const saved = await finish(draftOn('2026-12-14', [{ exerciseId: LATERAL, sets: [set(fromInputText('12,5')), set(fromInputText('27,5', 'lb'))] }]))
    expect(saved.sets.map((s) => s.weight)).toEqual([27.56, 27.5])
  })

  it('suggests the next weight a 2.5 kg step up', async () => {
    const workout = await finish(draftOn('2026-12-14', [lift(BENCH, [60, 60, 60].map((kg) => [Number(fromInputText(String(kg))), 8]))]))
    const draft = repeatDraft(workout, [workout])
    const next = suggestWeight({ history: recentSessions(await api.getWorkouts(), BENCH, 3), today: [], index: 0, sets: draft.exercises[0].sets, legs: false })
    expect(toDisplay(next!.weight)).toBe(62.5)
  })
})
