// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { openApp } from '../testUi'
import { saved, set, tap, workout } from './workouts.testutil'

const BENCH = 1
const RUNNING = 36
const stat = (label: string) => screen.getByText(label).parentElement!.textContent!.slice(label.length)

it("shows a lift's best set, estimated max, rep maxes and history, warm-ups marked and left out of the bests", async () => {
  await openApp(`/workouts/exercises/${BENCH}`, {
    seed: () =>
      saved('workouts', [
        workout('w1', '2026-12-08', 'Push Day', [set(BENCH, 315, 1, 'warmup'), set(BENCH, 150, 6), set(28, 30, 10)]),
        workout('w2', '2026-12-15', 'Push Day', [set(BENCH, 135, 12), set(BENCH, 160, 1)]),
        workout('w3', '2026-12-16', 'Leg Day', [set(14, 225, 5)]),
      ]),
  })
  await screen.findByText('Best set')
  expect(stat('Best set')).toBe('135 lb × 12Tue, Dec 15') // 189 lb for one rep; 150 × 6 is 180
  expect(stat('Est. 1-rep max')).toBe('189 lbfrom your best set')
  expect(['1RM', '3RM', '5RM', '10RM'].map(stat)).toEqual(['160Dec 15', '150Dec 8', '150Dec 8', '135Dec 15'])

  const recent = within(screen.getByRole('heading', { name: 'Recent' }).parentElement!)
  expect(recent.getAllByRole('link').map((row) => row.textContent)).toEqual(['Tue, Dec 15135 lb × 12, 160 lb × 1', 'Tue, Dec 8W 315 lb × 1, 150 lb × 6'])
  tap('link', /^Tue, Dec 8/)
  expect(await screen.findByText('30 lb × 10')).toBeTruthy() // the whole workout
  expect(window.location.pathname).toBe('/workouts/history/w1')
})

it.each([
  { name: 'a barbell lift', id: BENCH, columns: ['%', 'Weight', 'Each side'] },
  { name: 'a dumbbell lift', id: 28, columns: ['%', 'Weight'] },
])('shows percentages of the max of $name, with plates only for a bar', async ({ id, columns }) => {
  await openApp(`/workouts/exercises/${id}`, { seed: () => saved('workouts', [workout('w1', '2026-12-15', 'Push Day', [set(id, 100, 5)])]) })
  const table = (await screen.findByText(/^Percentages of/)).closest('details')!
  expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(columns)
  expect(new Set([...table.querySelectorAll('tbody tr')].map((row) => row.children.length))).toEqual(new Set([columns.length]))
})

it("shows a run's longest and best pace, and no maxes", async () => {
  const run = (distance: number, durationSeconds: number) => ({ exerciseId: RUNNING, weight: 0, reps: 0, distance, durationSeconds })
  await openApp(`/workouts/exercises/${RUNNING}`, { seed: () => saved('workouts', [workout('w1', '2026-12-08', 'Long run', [run(6.2, 3720)]), workout('w2', '2026-12-15', 'Fast run', [run(3, 1350)])]) })
  await screen.findByText('Longest')
  expect(stat('Longest')).toBe('6.2 miTue, Dec 8')
  expect(stat('Best pace')).toBe('7:30 /miminutes per mile')
  expect(screen.queryByText('Est. 1-rep max')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Add Tested Max' })).toBeNull()
})
