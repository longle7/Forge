// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PlanDay } from '../api'
import { loadDraft } from '../draft'
import { get } from '../store'
import { openApp } from '../testUi'
import { addExercise, at, onPhone, saved, tap, type } from './workouts.testutil'

const BENCH = 1
const RUNNING = 36
const MONDAY: PlanDay = { dayOfWeek: 1, name: 'Pull Day', createdAt: at('2026-12-01'), exercises: [{ exerciseId: 11, sets: 3, reps: 8 }] }
const THURSDAY: PlanDay = { dayOfWeek: 4, name: 'Push Day', createdAt: at('2026-12-01'), exercises: [{ exerciseId: BENCH, sets: 3, reps: 8 }, { exerciseId: RUNNING, sets: 1, reps: 1 }] }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-17', 9))) // a Thursday
})
afterEach(() => vi.useRealTimers())

it("plans today, and today's card starts it", async () => {
  await openApp('/workouts', { seed: () => saved('plan', [MONDAY]) })
  expect(await screen.findByText('Next: Pull Day, Monday')).toBeTruthy() // today is a rest day so far
  fireEvent.click(screen.getByRole('link', { name: /^Thursday \(today\)/ }))

  fireEvent.click(await screen.findByRole('button', { name: 'Save Thursday' }))
  expect(screen.getByRole('alert').textContent).toBe('Give this day a name, like Push Day.')
  tap('button', 'Push Day') // a name to start from
  tap('button', 'Save Thursday')
  expect(screen.getByRole('alert').textContent).toBe('Add at least one exercise, or make it a rest day.')
  expect(get('plan')).toEqual([MONDAY])

  await addExercise('Bench Press (Barbell)')
  tap('button', 'More sets of Bench Press (Barbell)')
  tap('button', 'Less reps of Bench Press (Barbell)')
  tap('button', 'Less reps of Bench Press (Barbell)')
  await addExercise('Running')
  tap('button', 'Save Thursday')

  expect(await screen.findByText('Bench Press (Barbell) 4×8 · Running')).toBeTruthy() // back on Workouts
  tap('button', 'Start Push Day')
  expect(onPhone('plan')).toEqual([MONDAY, { dayOfWeek: 4, name: 'Push Day', createdAt: at('2026-12-17', 9), exercises: [{ exerciseId: BENCH, sets: 4, reps: 8 }, { exerciseId: RUNNING, sets: 1, reps: 1 }] }])
  expect(await screen.findByRole('textbox', { name: 'Set 1 distance in miles' })).toBeTruthy()
  expect(loadDraft()).toMatchObject({ name: 'Push Day', exercises: [{ exerciseId: BENCH, sets: Array(4).fill({ weight: '', reps: '8', done: false }) }, { exerciseId: RUNNING, sets: [{ distance: '', time: '' }] }] })
  expect(screen.getAllByRole('textbox', { name: /^Set \d reps$/ })).toHaveLength(4)
})

it('changes a planned day and leaves the others', async () => {
  await openApp('/workouts/plan/4', { seed: () => saved('plan', [MONDAY, THURSDAY]) })
  await screen.findByRole('button', { name: 'Remove Running' })
  type('Workout name', 'Heavy Push')
  tap('button', 'Remove Running')
  tap('button', 'Less sets of Bench Press (Barbell)')
  tap('button', 'Save Thursday')
  expect(await screen.findByRole('button', { name: 'Start Heavy Push' })).toBeTruthy()
  expect(onPhone('plan')).toEqual([MONDAY, { ...THURSDAY, name: 'Heavy Push', exercises: [{ exerciseId: BENCH, sets: 2, reps: 8 }] }])
})

it('makes a planned day a rest day only once you confirm', async () => {
  await openApp('/workouts/plan/4', { seed: () => saved('plan', [MONDAY, THURSDAY]) })
  await screen.findByRole('button', { name: 'Start Push Day' })
  const no = vi.fn(() => false)
  vi.stubGlobal('confirm', no)
  tap('button', 'Make It a Rest Day')
  expect(no).toHaveBeenCalledWith('Make Thursday a rest day? Its plan is removed.')
  expect(get('plan')).toEqual([MONDAY, THURSDAY])

  vi.stubGlobal('confirm', () => true)
  tap('button', 'Make It a Rest Day')
  expect(await screen.findByText('Rest day')).toBeTruthy()
  expect(onPhone('plan')).toEqual([MONDAY, { ...THURSDAY, exercises: [], until: '2026-12-17' }]) // kept for the weeks before
})

it('looks as it did before the first plan once every weekday is a rest day again', async () => {
  vi.stubGlobal('confirm', () => true)
  await openApp('/workouts/plan/4', { seed: () => saved('plan', [{ ...MONDAY, exercises: [], until: '2026-12-16' }, THURSDAY]) })
  await screen.findByRole('button', { name: 'Start Push Day' })
  tap('button', 'Make It a Rest Day')
  expect(await screen.findByRole('button', { name: 'Start Workout' })).toBeTruthy()
  expect(screen.queryByText('Rest day')).toBeNull()
  expect(screen.getByRole('link', { name: 'Monday' })).toBeTruthy() // it was planned, and missed

  fireEvent.click(screen.getByRole('link', { name: 'Thursday (today)' }))
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Workout name' })).value).toBe('')
  expect(screen.getByRole('button', { name: 'Keep It a Rest Day' })).toBeTruthy()
})
