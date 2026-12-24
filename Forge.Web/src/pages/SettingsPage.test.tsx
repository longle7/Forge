// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { COLLECTIONS, get } from '../store'
import { openApp } from '../testUi'

afterEach(() => vi.restoreAllMocks())

const workout = { id: 'w1', name: 'Push', startedAt: '2026-12-18T17:00:00.000Z', finishedAt: '2026-12-18T18:00:00.000Z', sets: [] }
const food = { id: 'f1', date: '2026-12-18', meal: 'lunch', name: 'Rice', serving: '1 cup', servings: 1, calories: 200, protein: 4, carbs: 45, fat: 0, source: 'manual' }

// What a phone that's used Forge for a while has: every collection, the settings, and what the old server version left.
function seed() {
  for (const name of COLLECTIONS) localStorage.setItem(`forge.data.${name}`, JSON.stringify(name === 'profile' ? { calorieGoal: 2200 } : [name === 'workouts' ? workout : food]))
  const kept = {
    'forge.activeWorkout': JSON.stringify({ id: 'd1', name: 'Legs', startedAt: workout.startedAt, exercises: [] }),
    'forge.rest': '{"1":120}',
    'forge.scanConsent': '1',
    'forge.foodTab': 'recent',
    'forge.foodVerifiedOnly': 'true',
    'forge.adaptiveDismissed': '2026-12-01',
    'forge.equipment': '["dumbbell"]',
    'forge.units': 'kg',
    'forge.habitReminders': '{"f1":"08:00"}',
    'forge.claudeKey': 'sk-ant-test',
    'forge.healthConnected': '1',
    'forge.healthSeen': '["hk1"]',
    'forge.healthPromptDismissed': '1',
    'forge.token': 'old-jwt',
    'forge.outbox': '[{"path":"/workouts"}]',
    'forge.userId': '42',
    'forge.cache./workouts': '[]',
    'forge.cache./food-log?date=2026-12-18': '[]',
  }
  for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value)
}

it('Erase All Data empties every collection, on disk and on screen, and removes the old forge.* keys', async () => {
  await openApp('/settings', { seed })
  expect(get('workouts')).toHaveLength(1)
  const confirm = vi.fn(() => true)
  vi.stubGlobal('confirm', confirm)

  fireEvent.click(await screen.findByRole('button', { name: 'Erase All Data' }))
  expect(await screen.findByText('Your data was erased. Forge starts fresh on this phone.')).toBeTruthy()
  expect(confirm).toHaveBeenCalledOnce()

  for (const name of COLLECTIONS) {
    const empty = name === 'profile' ? null : []
    expect(get(name), name).toEqual(empty)
    expect(JSON.parse(localStorage.getItem(`forge.data.${name}`)!), name).toEqual(empty)
  }
  const left = Object.keys(localStorage).filter((key) => key.startsWith('forge.') && !key.startsWith('forge.data.'))
  expect(left).toEqual(['forge.termsAccepted']) // agreeing to the terms isn't data you logged
  expect(screen.getByRole('link', { name: /Goals/ }).textContent).toContain('Not set')
})

it("says so when it can't erase everything, shows what's left, and finishes on the next try", async () => {
  await openApp('/settings', { seed })
  vi.stubGlobal('confirm', () => true)
  const save = Storage.prototype.setItem
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === 'forge.data.workouts') throw new Error('QuotaExceededError')
    save.call(this, key, value)
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Erase All Data' }))
  expect(await screen.findByText(/^Erasing didn't finish, so some of your data is still on this phone/)).toBeTruthy()
  expect(screen.queryByText(/Your data was erased/)).toBeNull()
  expect(get('workouts')).toEqual([workout])
  expect(JSON.parse(localStorage.getItem('forge.data.workouts')!)).toEqual([workout])
  // The rest is gone, the Claude key and the link to Apple Health with it.
  expect(get('foodLog')).toEqual([])
  for (const key of ['forge.claudeKey', 'forge.healthConnected', 'forge.token', 'forge.activeWorkout']) expect(localStorage.getItem(key), key).toBeNull()

  full.mockRestore()
  fireEvent.click(screen.getByRole('button', { name: 'Erase All Data' }))
  expect(await screen.findByText('Your data was erased. Forge starts fresh on this phone.')).toBeTruthy()
  expect(get('workouts')).toEqual([])
  expect(localStorage.getItem('forge.data.workouts')).toBe('[]')
})

it("shows the iPhone app's version", async () => {
  // Xcode's project has the one the App Store shows ("1.0"), package.json the one here ("1.0.0").
  const [, version] = readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8').match(/MARKETING_VERSION = (.+);/)!
  await openApp('/settings')
  expect((await screen.findByText('Version')).nextElementSibling!.textContent).toMatch(new RegExp(`^${version}(\\.0)?$`))
})

it("Erase All Data's Cancel keeps everything", async () => {
  await openApp('/settings', { seed })
  vi.stubGlobal('confirm', () => false)
  fireEvent.click(await screen.findByRole('button', { name: 'Erase All Data' }))
  expect(get('workouts')).toHaveLength(1)
  expect(localStorage.getItem('forge.claudeKey')).toBe('sk-ant-test')
  expect(localStorage.getItem('forge.token')).toBe('old-jwt')
})
