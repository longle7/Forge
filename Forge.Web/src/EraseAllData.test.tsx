// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { get } from './store'
import { Health, newPhone, phone, putData } from './testPhone'
import { openApp } from './testUi'

// Settings → Erase All Data in the iPhone app. (SettingsPage.test.tsx checks every collection and setting, on the website.)
vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./testPhone'))
vi.mock('@capacitor/local-notifications', () => import('./testPhone'))

const workout = { id: 'w1', name: 'Push', startedAt: '2026-12-18T17:00:00.000Z', finishedAt: '2026-12-18T18:00:00.000Z', sets: [] }
const habit = { id: 'h1', name: 'Stretch', emoji: '🧘', dailyTarget: 1, days: 127, archived: false, createdAt: '2026-12-01T12:00:00.000Z', checks: [] }
const later = { title: '', body: '', schedule: { at: new Date(2099, 0, 1) } }

const erase = async () => fireEvent.click(await screen.findByRole('button', { name: 'Erase All Data' }))
const chosen = (name: RegExp) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true'

beforeEach(() => {
  newPhone()
  vi.stubGlobal('confirm', () => true)
})

function seed() {
  putData({ workouts: [workout], habits: [habit] })
  phone.key = 'sk-ant-test-1234'
  phone.activity = true
  localStorage.setItem('forge.activeWorkout', JSON.stringify({ id: 'd1', name: 'Legs', startedAt: workout.startedAt, exercises: [] }))
  phone.reminders.set(1, { id: 1, ...later }) // "Rest is up"
  phone.reminders.set(5000, { id: 5000, ...later }) // the habit's
  for (const [key, value] of Object.entries({ units: '"kg"', equipment: '["bodyweight"]', healthConnected: '1', habitReminders: '{"h1":"08:00"}' })) localStorage.setItem(`forge.${key}`, value)
}

// Regression: Settings kept showing the old key, units, equipment, and Apple Health until you left the page.
it('Erase All Data leaves Settings as on a new phone, with no reminders waiting and no Live Activity', async () => {
  await openApp('/settings', { seed })
  expect(await screen.findByText('Saved · ends in 1234')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Sync Now' })).toBeTruthy()
  expect([chosen(/Kilograms/), chosen(/Bodyweight only/)]).toEqual([true, true])

  expect(phone.activity).toBe(true)

  await erase()
  expect(await screen.findByText('Your data was erased. Forge starts fresh on this phone.')).toBeTruthy()
  expect(phone.activity).toBe(false)
  expect(screen.queryByText(/ends in/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Connect Apple Health' })).toBeTruthy()
  expect([chosen(/Pounds/), chosen(/Full gym/)]).toEqual([true, true])
  await waitFor(() => expect(phone.reminders.size).toBe(0))
  expect(localStorage.getItem('forge.habitReminders')).toBeNull()
})

// Regression: a sync with Apple Health that was under way carried on, and a workout came back after the erase.
it('Erase All Data stops a sync with Apple Health that is under way', async () => {
  let answer: (heartRate: { points: never[] }) => void = () => {}
  await openApp('/settings', {
    seed: () => {
      seed()
      const end = Date.now() - 3_600_000
      Health.workouts.mockResolvedValue({ workouts: [{ uuid: 'run', activity: 'running', start: end - 1_800_000, end, source: 'Workout' }] })
      Health.heartRate.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    },
  })
  await waitFor(() => expect(Health.heartRate).toHaveBeenCalled())
  await erase()
  answer({ points: [] }) // Health answers while it's still erasing
  expect(await screen.findByText('Your data was erased. Forge starts fresh on this phone.')).toBeTruthy()
  expect(get('workouts')).toEqual([])
  expect(Object.keys(localStorage).filter((key) => key.startsWith('forge.health'))).toEqual([])
})
