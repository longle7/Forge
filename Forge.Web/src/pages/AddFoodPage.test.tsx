// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FoodResult } from '../api'
import { searchFoods } from '../foodSearch'
import { get } from '../store'
import { openApp } from '../testUi'

vi.mock('../foodSearch', async (original) => ({ ...(await original<typeof import('../foodSearch')>()), searchFoods: vi.fn() }))

// As USDA answers for "greek yogurt": per 170 g container, with a cup among its portions.
const YOGURT: FoodResult = {
  name: 'Greek yogurt, plain, nonfat',
  brand: null,
  serving: '1 container (170 g)',
  grams: 170,
  portions: [{ label: '1 cup', grams: 245 }],
  calories: 100,
  protein: 17,
  carbs: 6,
  fat: 0.7,
  sugar: 5,
  sodium: 61,
  verified: true,
}

beforeEach(() => {
  // Noon on Dec 18, wherever the test runs: the food goes on that day. Only Date: the page's timers stay real.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 12, 0))
  vi.mocked(searchFoods).mockImplementation(async (query) => (/yogurt/i.test(query) ? [YOGURT] : []))
})
afterEach(() => vi.useRealTimers())

it('searches, measures a food in another portion, logs it, and the Calories page shows it', async () => {
  await openApp('/calories/add?meal=lunch')
  fireEvent.change(await screen.findByRole('searchbox', { name: /Search foods/ }), { target: { value: 'greek yogurt' } })
  fireEvent.click(await screen.findByRole('button', { name: /Greek yogurt, plain, nonfat/ }))
  expect(vi.mocked(searchFoods).mock.calls.at(-1)?.[0]).toBe('greek yogurt')

  const sheet = screen.getByRole('dialog', { name: 'Add Food' })
  // 2 cups: 490 g of a food that's 100 kcal per 170 g.
  fireEvent.change(within(sheet).getByRole('combobox', { name: 'Unit' }), { target: { value: '1 cup' } })
  fireEvent.change(within(sheet).getByRole('textbox', { name: 'Amount' }), { target: { value: '2' } })
  expect(within(sheet).getByText('288')).toBeTruthy() // calories shown before logging: 2 × 144.1, rounded
  fireEvent.click(within(sheet).getByRole('radio', { name: 'Dinner' }))
  fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }))

  // Back on Calories, under Dinner (the meal chosen in the sheet).
  expect(await screen.findByRole('heading', { level: 1, name: 'Calories' })).toBeTruthy()
  expect(await screen.findByRole('heading', { name: 'Dinner · 288 kcal' })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Greek yogurt, plain, nonfat.*288 kcal/ })).toBeTruthy()

  expect(get('foodLog')).toEqual([
    expect.objectContaining({ date: '2026-12-18', meal: 'dinner', name: YOGURT.name, serving: '1 cup (245 g)', servings: 2, calories: 144.1, protein: 24.5, source: 'search' }),
  ])
})

it.each(['0', 'abc', ''])("doesn't log an amount of %j", async (amount) => {
  await openApp('/calories/add?meal=lunch')
  fireEvent.change(await screen.findByRole('searchbox', { name: /Search foods/ }), { target: { value: 'greek yogurt' } })
  fireEvent.click(await screen.findByRole('button', { name: /Greek yogurt, plain, nonfat/ }))
  const sheet = screen.getByRole('dialog', { name: 'Add Food' })
  fireEvent.change(within(sheet).getByRole('textbox', { name: 'Amount' }), { target: { value: amount } })
  expect((within(sheet).getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog', { name: 'Add Food' })).toBeNull()
  expect(get('foodLog')).toEqual([])
})

it('logs 1.5 servings typed with a decimal comma, as the keypad does in comma regions', async () => {
  await openApp('/calories/add?meal=lunch')
  fireEvent.change(await screen.findByRole('searchbox', { name: /Search foods/ }), { target: { value: 'greek yogurt' } })
  fireEvent.click(await screen.findByRole('button', { name: /Greek yogurt, plain, nonfat/ }))
  const sheet = screen.getByRole('dialog', { name: 'Add Food' })
  fireEvent.change(within(sheet).getByRole('textbox', { name: 'Amount' }), { target: { value: '1,5' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }))
  expect(await screen.findByRole('heading', { name: 'Lunch · 150 kcal' })).toBeTruthy()
  expect(get('foodLog')).toEqual([expect.objectContaining({ serving: '1 container (170 g)', servings: 1.5 })])
})
