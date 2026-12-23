// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { PROFILE, saved } from './seed.testutil'
import { get } from './store'
import { openApp } from './testUi'
import { TIME_OUT } from './timeout'

const goals = { unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: false, unlockAfterHabits: true }
const plans = [{ id: 'social', name: 'Social', goals, appCount: 3 }]
const habit = { id: 'read', name: 'Read', emoji: '📖', dailyTarget: 1, days: 127, archived: false, createdAt: new Date(2026, 11, 1).toISOString(), checks: [] }
const open = (path: string) => openApp(path, { seed: saved({ profile: { ...PROFILE, ...goals }, habits: [habit], timeoutPlans: plans }) })

it.skipIf(TIME_OUT)('has a Habits tab in place of Time Out, and keeps the plans you saved', async () => {
  await open('/')
  fireEvent.click(await screen.findByRole('link', { name: 'Habits' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Read: not done/ }))
  expect(await screen.findByRole('button', { name: /^Read: done/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: 'Edit' }))
  expect(await screen.findByRole('heading', { name: 'Edit Habits' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Habits' }))
  expect(await screen.findByRole('button', { name: /^Read: done/ })).toBeTruthy()
  expect(get('timeoutPlans')).toEqual(plans)
})

it.skipIf(TIME_OUT).each([
  ['/', /Good afternoon/],
  ['/timeout', 'Habits'],
  ['/habits', 'Edit Habits'],
  ['/settings', 'Settings'],
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Use'],
  ['/support', 'Help & Support'],
])("doesn't mention it on %s", async (path, title) => {
  await open(path)
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
  if (path === '/') await screen.findByRole('img', { name: /^Move \d+%, Eat \d+%$/ })
  expect(document.body.textContent).not.toMatch(/Time Out|Screen Time|\bunlock|\bblocks? /i)
})
