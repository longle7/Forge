// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { COLLECTIONS, get, openStore } from './store'
import { newPhone, phone, putData, saved } from './testPhone'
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
  phone.reminders.set(1, { id: 1, ...later }) // "Rest is up"
  phone.reminders.set(5000, { id: 5000, ...later }) // the habit's
  for (const [key, value] of Object.entries({ units: '"kg"', equipment: '["bodyweight"]', healthConnected: '1', habitReminders: '{"h1":"08:00"}' })) localStorage.setItem(`forge.${key}`, value)
}

describe('Erase All Data', () => {
  // Regression: Settings kept showing the old key, units, equipment, and Apple Health until you left the page.
  it('leaves Settings as on a new phone, and no reminders waiting', async () => {
    await openApp('/settings', { seed })
    expect(await screen.findByText('Saved · ends in 1234')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sync Now' })).toBeTruthy()
    expect([chosen(/Kilograms/), chosen(/Bodyweight only/)]).toEqual([true, true])

    await erase()
    expect(await screen.findByText('Your data was erased. Forge starts fresh on this phone.')).toBeTruthy()
    expect(screen.queryByText(/ends in/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Connect Apple Health' })).toBeTruthy()
    expect([chosen(/Pounds/), chosen(/Full gym/)]).toEqual([true, true])
    await waitFor(() => expect(phone.reminders.size).toBe(0))
    expect(localStorage.getItem('forge.habitReminders')).toBeNull()
  })

  it("says when it couldn't finish, keeps showing what's left, and finishes on the next try", async () => {
    await openApp('/settings', { seed })
    phone.full = 'workouts'
    await erase()
    expect((await screen.findByText(/^Erasing didn't finish, so some of your data is still on this phone\. Tap Erase All Data to try again\./)).textContent).toContain('No space left on device')
    expect(screen.queryByText(/was erased/)).toBeNull()
    expect(get('workouts')).toEqual([workout])
    expect(saved('workouts')).toEqual([workout])

    phone.full = undefined
    await erase()
    expect(await screen.findByText('Your data was erased. Forge starts fresh on this phone.')).toBeTruthy()
    await openStore() // as at the next launch
    for (const name of COLLECTIONS) expect(get(name), name).toEqual(name === 'profile' ? null : [])
  })
})
