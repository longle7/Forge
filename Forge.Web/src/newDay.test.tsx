// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { get } from './store'
import { openApp } from './testUi'

afterEach(() => vi.useRealTimers())

// Regression: iOS stops the clock's timer while Forge is in the background, so for up to a minute after it came back
// the next morning, every page still showed yesterday, and a tap counted for yesterday.
it('is on the new day as soon as Forge comes back, so a habit tapped then counts for today', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 23, 30))
  const habit = { id: 'h1', name: 'Stretch', emoji: '🧘', dailyTarget: 1, days: 127, archived: false, createdAt: new Date(2026, 11, 1).toISOString(), checks: [{ date: '2026-12-18', count: 1 }] }
  await openApp('/timeout', { seed: () => localStorage.setItem('forge.data.habits', JSON.stringify([habit])) })
  expect(await screen.findByRole('button', { name: /^Stretch: done/ })).toBeTruthy()

  vi.setSystemTime(new Date(2026, 11, 19, 7))
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  fireEvent.click(screen.getByRole('button', { name: /^Stretch: not done/ }))
  expect(await screen.findByRole('button', { name: /^Stretch: done/ })).toBeTruthy()
  expect(get('habits')[0].checks).toEqual([{ date: '2026-12-18', count: 1 }, { date: '2026-12-19', count: 1 }])
})

it('says that Add Food is for yesterday now, when it was left open overnight', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 23, 30))
  await openApp('/calories/add?date=2026-12-18&meal=snack')
  fireEvent.click(await screen.findByRole('radio', { name: 'Recent' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Add Food' })).toBeTruthy()

  vi.setSystemTime(new Date(2026, 11, 19, 7))
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  expect(screen.getByRole('heading', { level: 1, name: 'Add Food · Yesterday' })).toBeTruthy()
})
