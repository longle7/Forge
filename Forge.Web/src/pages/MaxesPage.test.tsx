// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openApp } from '../testUi'
import { at, saved, set, workout } from './workouts.testutil'

const [BENCH, DEADLIFT, SQUAT] = [1, 7, 14]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-17', 12)))
})
afterEach(() => vi.useRealTimers())

it('totals your big three against your bodyweight, and lists each lift now and at its best', async () => {
  await openApp('/workouts/maxes', {
    seed: () => {
      saved('workouts', [workout('old', '2026-06-01', 'Strong', [set(BENCH, 300, 1), set(28, 40, 1)]), workout('new', '2026-12-15', 'Full Body', [set(BENCH, 200, 1), set(SQUAT, 300, 1)])])
      saved('maxes', [{ id: 'meet', exerciseId: DEADLIFT, date: '2026-12-01', weight: 400, reps: 1 }])
      saved('weighIns', [{ date: '2026-12-10', weight: 180 }])
    },
  })
  expect(await screen.findByText('900 lb total')).toBeTruthy()
  expect(await screen.findByText('Your total is 5.00× bodyweight (180 lb).')).toBeTruthy()
  expect(await screen.findByRole('link', { name: /^Deadlift\s*400\s*2.22× bodyweight/ })).toBeTruthy()
  // More than 90 days ago isn't "now".
  expect(await screen.findByRole('link', { name: /^Bench Press \(Barbell\)\s*200 lb · best 300 lb/ })).toBeTruthy()
  expect(await screen.findByRole('link', { name: /^Bicep Curl \(Dumbbell\)\s*None in 90 days · best 40 lb/ })).toBeTruthy()
})

it('sends you to choose an exercise when there are none, and opens a lift', async () => {
  await openApp('/workouts/maxes')
  expect(await screen.findByText('No maxes yet')).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: 'Choose an Exercise' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Exercises' })).toBeTruthy()
})
