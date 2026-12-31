import { expect, it } from 'vitest'
import type { PlanDay, Workout } from './api'
import { addDays, dayLabel, localDate, weekday } from './dates'
import { planDraft } from './draft'
import { changeOptions, isRestDay, planFor, restChanges, undoChanges, withChanges, workedOut } from './plan'

const pushDay: PlanDay = {
  dayOfWeek: 1,
  name: 'Push Day',
  createdAt: '2026-10-01T12:00:00Z',
  exercises: [
    { exerciseId: 1, sets: 3, reps: 8 },
    { exerciseId: 10, sets: 2, reps: 12 },
  ],
}

it('dates count local days, across months', () => {
  expect(localDate(new Date(2026, 9, 5, 23, 30))).toBe('2026-10-05')
  expect(addDays('2026-10-30', 3)).toBe('2026-11-02')
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  expect(weekday('2026-10-12')).toBe(1) // a Monday
  expect(dayLabel('2026-10-09', '2026-10-10')).toBe('Yesterday')
})

it('planFor finds the weekday’s plan; other days are rest days', () => {
  expect(planFor([pushDay], '2026-10-12')).toBe(pushDay) // Monday
  expect(planFor([pushDay], '2026-10-13')).toBeUndefined()
  expect(planFor(undefined, '2026-10-12')).toBeUndefined()
})

it('a day goes by the plan as it was then', () => {
  const since = (month: number, day: number) => new Date(2026, month - 1, day, 9).toISOString()
  const ended: PlanDay = { ...pushDay, createdAt: since(10, 1), until: '2026-11-02', exercises: [] } // a Monday
  const again: PlanDay = { ...pushDay, createdAt: since(11, 30) } // another
  const on = (day: string) => [planFor([ended, again], day), isRestDay([ended, again], day)]
  expect(on('2026-09-28')).toEqual([undefined, false]) // a Monday before the plan: no plan, so no rest days
  expect(on('2026-10-26')).toEqual([ended, false])
  expect(on('2026-10-27')).toEqual([undefined, true])
  expect(on('2026-11-02')).toEqual([undefined, false]) // its only day ended, so there's no plan again
  expect(on('2026-11-30')).toEqual([again, false])
  // A backup doesn't have to say when a day was planned: then it always was.
  expect(planFor([{ ...pushDay, createdAt: undefined as unknown as string }], '2020-01-06')).toBeTruthy()
})

it('workedOut checks the local day a workout started', () => {
  const evening: Workout = { id: 'w', name: 'Push Day', startedAt: new Date(2026, 9, 12, 19).toISOString(), finishedAt: new Date(2026, 9, 12, 20).toISOString(), sets: [] }
  expect(workedOut([evening], '2026-10-12')).toBe(true)
  expect(workedOut([evening], '2026-10-13')).toBe(false)
})

it('planDraft fills in the planned sets and reps, weights left for last time’s hints', () => {
  const draft = planDraft(pushDay, new Set(), new Date(2026, 9, 12, 18))
  expect(draft.name).toBe('Push Day')
  expect(draft.exercises).toEqual([
    { exerciseId: 1, sets: Array(3).fill({ weight: '', reps: '8', done: false }) },
    { exerciseId: 10, sets: Array(2).fill({ weight: '', reps: '12', done: false }) },
  ])
})

it('planDraft gives a planned cardio exercise one set, for its distance and time', () => {
  const RUNNING = 36
  const draft = planDraft({ ...pushDay, exercises: [{ exerciseId: RUNNING, sets: 1, reps: 1 }] }, new Set([RUNNING]))
  expect(draft.exercises).toEqual([{ exerciseId: RUNNING, sets: [{ weight: '', reps: '', distance: '', time: '', done: false }] }])
})

// Push on Monday, Pull on Wednesday, Legs on Friday, in the week of Monday, October 12.
const [monday, tuesday, wednesday, friday, sunday] = ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-16', '2026-10-18']
const week: PlanDay[] = [pushDay, { ...pushDay, dayOfWeek: 3, name: 'Pull Day' }, { ...pushDay, dayOfWeek: 5, name: 'Leg Day' }]
const named = (plan: PlanDay[], ...days: string[]) => days.map((day) => planFor(plan, day)?.name)
const offers = (plan: PlanDay[], today: string) => changeOptions(plan, today).map((o) => [o.plan.name, o.swapsWith])
/** `plan` after picking `name` in Change on `today`. */
const pick = (plan: PlanDay[], today: string, name: string) => withChanges(plan, changeOptions(plan, today).find((o) => o.plan.name === name)!.changes)
const rest = (plan: PlanDay[], today: string) => withChanges(plan, restChanges(plan, today))

it('doing a later workout today swaps the two days, this week only, and a second swap builds on the first', () => {
  expect(offers(week, monday)).toEqual([['Pull Day', wednesday], ['Leg Day', friday]])
  const swapped = pick(week, monday, 'Pull Day')
  expect(named(swapped, monday, wednesday, friday)).toEqual(['Pull Day', 'Push Day', 'Leg Day'])
  expect(named(swapped, addDays(monday, 7), addDays(wednesday, 7))).toEqual(['Push Day', 'Pull Day'])
  expect(named(pick(swapped, monday, 'Leg Day'), monday, wednesday, friday)).toEqual(['Leg Day', 'Push Day', 'Pull Day'])
  expect(undoChanges(pick(swapped, monday, 'Push Day'), monday)).toBeUndefined() // swapped back: nothing's changed
})

it('a workout whose day has passed is only done today', () => {
  expect(offers(week, sunday)).toEqual([['Push Day', undefined], ['Pull Day', undefined], ['Leg Day', undefined]])
  expect(named(pick(week, wednesday, 'Push Day'), monday, wednesday, friday)).toEqual(['Push Day', 'Push Day', 'Leg Day'])
})

it('swapping from a rest day leaves the other day to rest', () => {
  const swapped = pick(week, tuesday, 'Pull Day')
  expect(named(swapped, tuesday, wednesday)).toEqual(['Pull Day', undefined])
  expect(isRestDay(swapped, wednesday)).toBe(true)
})

it('changing your mind never loses a workout: one left out is offered, and goes to the day of the next swap', () => {
  const rested = rest(week, monday)
  expect(isRestDay(rested, monday)).toBe(true)
  expect(offers(rested, monday)).toEqual([['Pull Day', wednesday], ['Leg Day', friday], ['Push Day', undefined]])
  expect(named(pick(rested, monday, 'Push Day'), monday)).toEqual(['Push Day'])
  expect(named(pick(rested, monday, 'Pull Day'), monday, wednesday, friday)).toEqual(['Pull Day', 'Push Day', 'Leg Day'])

  const again = pick(week, wednesday, 'Push Day') // Monday's, so Pull is left out
  expect(named(pick(again, wednesday, 'Leg Day'), wednesday, friday)).toEqual(['Leg Day', 'Pull Day'])
})

it('resting after all, or doing an earlier workout, puts back the one a swap had moved to today', () => {
  const swapped = pick(week, tuesday, 'Pull Day') // so Wednesday rests
  expect(named(rest(swapped, tuesday), tuesday, wednesday)).toEqual([undefined, 'Pull Day'])
  expect(named(pick(swapped, tuesday, 'Push Day'), tuesday, wednesday)).toEqual(['Push Day', 'Pull Day'])
})

it('a workout swapped off a day that has passed, then left out, goes to the day of the next swap', () => {
  const rested = rest(pick(week, monday, 'Pull Day'), wednesday) // Push was due on Wednesday
  expect(named(pick(rested, wednesday, 'Leg Day'), monday, wednesday, friday)).toEqual(['Pull Day', 'Leg Day', 'Push Day'])
  // One you chose to skip stays skipped.
  expect(named(pick(rest(week, monday), tuesday, 'Pull Day'), tuesday, wednesday)).toEqual(['Pull Day', undefined])
})

it('undoChanges has nothing left to undo once a changed weekday is over', () => {
  const swapped = pick(week, monday, 'Pull Day').map((p) => (p.dayOfWeek === 3 ? { ...p, until: monday } : p))
  expect(undoChanges(withChanges(swapped, undoChanges(swapped, monday)!), monday)).toBeUndefined()
})

it('undoChanges puts the rest of the week back, unless a workout would be done twice', () => {
  expect(undoChanges(week, monday)).toBeUndefined()
  const undone = withChanges(rest(week, monday), undoChanges(rest(week, monday), monday)!)
  expect(named(undone, monday, tuesday, wednesday)).toEqual(['Push Day', undefined, 'Pull Day'])
  // Pull was done on Monday, so Wednesday keeps Push.
  expect(undoChanges(pick(week, monday, 'Pull Day'), wednesday)).toBeUndefined()
})

it('a weekday that was over keeps the changes it had, and is never offered', () => {
  const ended: PlanDay = { ...pushDay, dayOfWeek: 6, name: 'Old Day', until: monday, movedTo: ['2026-10-05'] }
  expect(offers([...week, ended], monday).flat()).not.toContain('Old Day')
  expect(withChanges([ended], [{ date: monday, dayOfWeek: null }])).toEqual([ended])
})
