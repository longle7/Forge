// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { addDays, parseDate } from './dates'
import type { HealthDay, SleepSample } from './health'
import { expectNoBadNumbers, saved, setClock, settled, TODAY } from './seed.testutil'
import type { Data } from './store'
import { openApp } from './testUi'

// Progress's two Apple Health cards (RecoveryCard, SleepAndStepsCard), on an iPhone whose Health plugin answers from `health`.
interface FakeHealth {
  daily: Partial<Record<string, HealthDay[]>>
  sleep: SleepSample[]
  needsAccess: boolean
  requestAccess: () => void
}
const health = vi.hoisted(() => ({}) as FakeHealth)
vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>()
  const inRange = (from: string, to: string) => (day: HealthDay) => day.date >= from && day.date <= to
  const plugin = {
    needsAccess: async () => ({ needed: health.needsAccess }),
    requestAccess: async () => health.requestAccess(),
    workouts: async () => ({ workouts: [] }),
    daily: async ({ type, from, to }: { type: string; from: string; to: string }) => ({ days: (health.daily[type] ?? []).filter(inRange(from, to)) }),
    sleep: async () => ({ samples: health.sleep }),
  }
  return {
    ...real,
    Capacitor: { ...real.Capacitor, getPlatform: () => 'ios' },
    registerPlugin: (name: string) => (name === 'Health' ? plugin : real.registerPlugin(name)),
  }
})
beforeEach(() => Object.assign(health, { daily: {}, sleep: [], needsAccess: false, requestAccess: vi.fn() } satisfies FakeHealth))

const back = (count: number) => Array.from({ length: count }, (_, i) => addDays(TODAY, -i)) // today first
const every = (count: number, value: (i: number) => number): HealthDay[] => back(count).map((date, i) => ({ date, value: value(i) }))
/** Asleep from 11 PM the night before `day` for so many hours. */
const night = (day: string, hours: number): SleepSample => {
  const start = parseDate(addDays(day, -1)).setHours(23)
  return { start, end: start + hours * 3_600_000, value: 3 }
}

async function open({ connected = true, data = {} }: { connected?: boolean; data?: Partial<Data> } = {}) {
  await openApp('/progress', {
    seed: () => {
      if (connected) localStorage.setItem('forge.healthConnected', '1')
      saved(data)()
    },
  })
  await screen.findByText('No workouts yet')
  await settled()
}
const sleepCard = () => screen.getByRole('heading', { name: 'Sleep and steps' }).parentElement!.parentElement!
const average = (label: string) => within(sleepCard()).getByText(label).nextElementSibling?.textContent
const rows = (name: string) => within(screen.getByRole('table', { name, hidden: true })).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent))

it('says how recovered you are today against your usual, with last night and your steps', async () => {
  health.daily = {
    heartRateVariabilitySDNN: every(31, (i) => (i === 0 ? 30 : i % 2 ? 55 : 45)), // well under the usual
    heartRate: every(31, (i) => (i === 0 ? 58 : 60)),
    stepCount: every(2, (i) => (i ? 9000 : 6543.4)),
  }
  health.sleep = [night(TODAY, 7.5)]
  await open()
  expect(await screen.findByText('Take it easy')).toBeTruthy()
  expect(screen.getByText('HRV overnight 30 ms, usual 45–55')).toBeTruthy()
  expect(screen.getByText('Heart rate overnight 58 bpm, usual 58–62')).toBeTruthy()
  expect(screen.getByText('Slept 7h 30m · 6,543 steps today')).toBeTruthy()
  expectNoBadNumbers()
})

// Regression: the start of today was compared with whole days, so an hour awake after midnight read "Take it easy".
it("compares last night once it's over: until 6 AM, the night before is the last one", async () => {
  setClock(TODAY, 1)
  health.daily = { heartRate: every(32, (i) => [75, 57][i] ?? 60) } // 75 so far, still up
  await open()
  expect(await screen.findByText('Ready')).toBeTruthy()
  expect(screen.getByText('Heart rate overnight 57 bpm, usual 58–62')).toBeTruthy()
})

it('waits for two weeks of readings before it judges, and shows nothing made up until then', async () => {
  health.daily = { heartRateVariabilitySDNN: every(5, () => 50), heartRate: every(1, () => 60) }
  await open()
  expect(await screen.findByText(/after 2 weeks, Forge compares each night, midnight to 6 AM, with your usual/)).toBeTruthy()
  expect(screen.queryByText(/usual \d|steps today|Slept/)).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Sleep and steps' })).toBeNull() // neither yet
  expectNoBadNumbers()
})

it('averages sleep and steps over the days that have them, in each range', async () => {
  health.daily = { stepCount: every(100, (i) => (i < 28 ? 8000 : 4000)) }
  health.sleep = [night(TODAY, 7), night(addDays(TODAY, -1), 8)]
  await open()
  expect(await screen.findByRole('heading', { name: 'Sleep and steps' })).toBeTruthy()
  expect([average('Average sleep'), average('Average steps')]).toEqual(['7h 30m', '8,000'])
  expect(rows('Sleep')).toEqual([['Dec 18', '7h 0m'], ['Dec 17', '8h 0m']])
  expect(rows('Steps')).toHaveLength(28)
  expectNoBadNumbers()

  fireEvent.click(screen.getByRole('radio', { name: '3 Months' }))
  await waitFor(() => expect(average('Average steps')).toBe('5,231')) // 28 days at 8,000 and 63 at 4,000
  expect(rows('Sleep')).toEqual([['Dec 14', '7h 30m']]) // one week's bar
  expectNoBadNumbers()

  fireEvent.click(screen.getByRole('radio', { name: 'Year' }))
  await waitFor(() => expect(average('Average steps')).toBe('5,120'))
  expect(rows('Steps').map(([month]) => month)).toEqual(['Dec', 'Nov', 'Oct', 'Sep'])
  expectNoBadNumbers()
})

it('asks for what it could not read yet, then both cards read it', async () => {
  health.needsAccess = true
  health.requestAccess = vi.fn(() => {
    health.daily = { stepCount: every(1, () => 1200) }
  })
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Allow Sleep, Steps & Recovery' }))
  expect(await screen.findByText('1,200 steps today')).toBeTruthy()
  expect(await screen.findByRole('heading', { name: 'Sleep and steps' })).toBeTruthy()
  expect(average('Average steps')).toBe('1,200')
  expect(health.requestAccess).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: /^Allow/ })).toBeNull()
})

it('shows neither card until Apple Health is connected', async () => {
  health.daily = { stepCount: every(5, () => 8000) }
  await open({ connected: false })
  expect(screen.queryByText('Recovery')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Sleep and steps' })).toBeNull()
})
