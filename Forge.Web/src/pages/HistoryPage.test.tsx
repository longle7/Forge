// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openApp } from '../testUi'
import { at, saved, set, tap, workout } from './workouts.testutil'

const BENCH = 1
const RUNNING = 36
const run = (id: string, day: string) => workout(id, day, 'Outdoor Run', [{ exerciseId: RUNNING, weight: 0, reps: 0, distance: 3, durationSeconds: 1500 }], { source: 'health', activity: 'running' })

const WORKOUTS = [
  workout('dec-am', '2026-12-15', 'Morning Bench', [set(BENCH, 155, 5)], { startedAt: at('2026-12-15', 7), finishedAt: at('2026-12-15', 8) }),
  workout('dec-pm', '2026-12-15', 'Evening Bench', [set(BENCH, 135, 5)]),
  run('dec-run', '2026-12-15'),
  // The last minute of the day before, and the first of the day after.
  workout('before', '2026-12-14', 'Late Bench', [set(BENCH, 145, 5)], { startedAt: at('2026-12-14', 23, 59), finishedAt: at('2026-12-15', 0, 30) }),
  workout('after', '2026-12-16', 'Midnight Bench', [set(BENCH, 135, 5)], { startedAt: at('2026-12-16', 0), finishedAt: at('2026-12-16', 0, 30) }),
  run('nov-run', '2026-11-20'),
  workout('last-year', '2025-12-15', 'Old Bench', [set(BENCH, 95, 5)]),
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-17', 12)))
})
afterEach(() => vi.useRealTimers())

const open = (search = '', workouts = WORKOUTS) => openApp(`/workouts/history${search}`, { seed: () => saved('workouts', workouts) })
/** The months on the page, each with the names of its workouts. */
const months = () =>
  Object.fromEntries(screen.getAllByRole('heading', { level: 2 }).map((title) => [title.textContent, within(title.parentElement!).getAllByRole('link').map((row) => row.querySelector('.font-medium')!.textContent)]))
const chosen = () => screen.getByRole('radio', { checked: true }).textContent

it('shows every workout, newest first by month, then only the kind you choose', async () => {
  await open()
  await screen.findByRole('link', { name: /^Old Bench/ })
  const december = ['Midnight Bench', 'Evening Bench', 'Outdoor Run', 'Morning Bench', 'Late Bench']
  expect(chosen()).toBe('All')
  expect(months()).toEqual({ December: december, November: ['Outdoor Run'], 'December 2025': ['Old Bench'] })

  tap('radio', 'Logged')
  expect(months()).toEqual({ December: december.filter((name) => name !== 'Outdoor Run'), 'December 2025': ['Old Bench'] })
  expect(window.location.search).toBe('?show=logged')
  tap('radio', 'Apple Watch')
  expect(months()).toEqual({ December: ['Outdoor Run'], November: ['Outdoor Run'] })
  expect(window.location.search).toBe('?show=watch')
  tap('radio', 'All')
  expect(months().December).toEqual(december)
  expect(window.location.search).toBe('')
})

it("keeps to one day's workouts for ?day=, whatever kind you choose, with PRs still against all of them", async () => {
  await open('?day=2026-12-15')
  expect(await screen.findByRole('heading', { level: 1, name: 'Tuesday, December 15' })).toBeTruthy()
  await screen.findByRole('link', { name: /^Morning Bench/ })
  expect(months()).toEqual({ December: ['Evening Bench', 'Outdoor Run', 'Morning Bench'] })
  // The morning beat the night before; the evening didn't beat the morning.
  expect(within(screen.getByRole('link', { name: /^Morning Bench/ })).getByText(/^PR/)).toBeTruthy()
  expect(within(screen.getByRole('link', { name: /^Evening Bench/ })).queryByText(/^PR/)).toBeNull()

  tap('radio', 'Logged')
  expect(months()).toEqual({ December: ['Evening Bench', 'Morning Bench'] })
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Tuesday, December 15')
  expect(new URLSearchParams(window.location.search).get('day')).toBe('2026-12-15')
})

it.each(['garbage', '2026-02-31'])('shows all days for a link with a day that is not real (%s)', async (day) => {
  await open(`?day=${day}`)
  expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeTruthy()
  expect(await screen.findByRole('link', { name: /^Old Bench/ })).toBeTruthy()
})

it('opens at the filter in the link, and says why a list is empty', async () => {
  await open('?show=watch', WORKOUTS.filter((w) => w.source === 'forge'))
  expect(await screen.findByText('No Apple Watch workouts yet. Connect Apple Health in Settings to bring them in.')).toBeTruthy()
  expect(chosen()).toBe('Apple Watch')
  expect(screen.queryByRole('link', { name: /Bench/ })).toBeNull()
})
