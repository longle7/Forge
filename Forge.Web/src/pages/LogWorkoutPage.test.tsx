// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { get } from '../store'
import { openApp } from '../testUi'
import { saveUnit } from '../units'
import { addExercise, at, input, onPhone, set, tap, type } from './workouts.testutil'

const BENCH = 1
const RUNNING = 36

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-17', 13, 5)))
})
afterEach(() => vi.useRealTimers())

const open = async (seed?: () => void) => {
  await openApp('/workouts/log', { seed })
  await screen.findByRole('heading', { level: 1, name: 'Log Past Workout' })
}
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

it('logs a past workout on its day, with each set and a run, all done', async () => {
  await open()
  pick('Day', '2026-12-14')
  pick('Start time', '06:30')
  expect(input('Workout name').value).toBe('Morning Workout') // named for the time you pick
  type('Workout name', 'Push and run')
  type('Length in minutes', '75')
  await addExercise('Bench Press (Barbell)')
  type('Bench Press (Barbell) set 1 weight in pounds', '135')
  type('Bench Press (Barbell) set 2 weight in pounds', '145')
  type('Bench Press (Barbell) set 2 reps', '6')
  await addExercise('Running')
  type('Running distance in miles', '3,1')
  type('Running time, in minutes or minutes:seconds', '27:30')
  tap('button', 'Save')

  expect(await screen.findByRole('heading', { level: 1, name: 'Push and run' })).toBeTruthy()
  expect(screen.getByText('145 lb × 6')).toBeTruthy()
  expect(screen.getByText(/^3.1 mi · 27:30/)).toBeTruthy()
  expect(onPhone('workouts')).toEqual([
    {
      id: expect.any(String),
      name: 'Push and run',
      startedAt: at('2026-12-14', 6, 30),
      startedLocal: '2026-12-14T06:30',
      finishedAt: at('2026-12-14', 7, 45),
      source: 'forge',
      sets: [set(BENCH, 135, 10), set(BENCH, 145, 6), set(BENCH, 0, 10), { exerciseId: RUNNING, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1650 }],
    },
  ])
})

it('starts at an hour that just ended', async () => {
  await open()
  await addExercise('Push Up')
  tap('button', 'Save')
  expect(await screen.findByRole('heading', { level: 1, name: 'Afternoon Workout' })).toBeTruthy()
  expect(onPhone('workouts')[0]).toMatchObject({ startedAt: at('2026-12-17', 12, 5), finishedAt: at('2026-12-17', 13, 5) })
})

it("won't save a workout with something missing, or one that ends in the future", async () => {
  await open()
  const refused = (message: string) => {
    tap('button', 'Save')
    expect(screen.getByRole('alert').textContent).toBe(message)
    expect(get('workouts')).toEqual([])
  }
  refused('Add at least one exercise.')
  await addExercise('Bench Press (Barbell)')
  type('Bench Press (Barbell) set 3 reps', '')
  refused('Enter the reps for each set.')
  type('Bench Press (Barbell) set 3 reps', '8')
  await addExercise('Running')
  refused('Enter a distance or time for each cardio exercise.')
  type('Running time, in minutes or minutes:seconds', '20')
  type('Length in minutes', '0')
  refused('Enter how many minutes it took, up to 24 hours.')
  type('Length in minutes', '90') // from 12:05: it's 1:05 now
  refused('That ends in the future. Pick an earlier start or a shorter length.')
  pick('Day', '')
  refused('Pick the day and the time it started.')

  pick('Day', '2026-12-16')
  tap('button', 'Save')
  expect(await screen.findByRole('heading', { level: 1, name: 'Afternoon Workout' })).toBeTruthy()
  expect(get('workouts')).toHaveLength(1)
})

it('keeps a weight typed in kg, and shows the same kg on the saved workout', async () => {
  await open(() => saveUnit('kg'))
  await addExercise('Bench Press (Barbell)')
  tap('button', 'Less sets of Bench Press (Barbell)')
  type('Bench Press (Barbell) set 1 weight in kilograms', '100')
  type('Bench Press (Barbell) set 2 weight in kilograms', '82,5')
  expect(input('Bench Press (Barbell) set 2 weight in kilograms').value).toBe('82,5') // as typed
  tap('button', 'Save')
  expect(await screen.findByText('100 kg × 10')).toBeTruthy()
  expect(screen.getByText('82.5 kg × 10')).toBeTruthy()
  expect(onPhone('workouts')[0].sets.map((s) => s.weight)).toEqual([220.46, 181.88])
})
