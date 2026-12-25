// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
  fireEvent.click(await screen.findByRole('button', { name: /^Greek yogurt, plain, nonfat/ }))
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

describe('an amount typed first', () => {
  const search = async (value: string) => fireEvent.change(await screen.findByRole('searchbox', { name: /Search foods/ }), { target: { value } })
  const amount = () => (screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement).value
  const searched = () => vi.mocked(searchFoods).mock.calls.at(-1)?.[0]

  it('is how many to log, where a serving is one of them: “2 eggs”', async () => {
    vi.mocked(searchFoods).mockResolvedValue([{ ...YOGURT, name: 'Egg', serving: '1 large (50 g)', grams: 50, portions: null, calories: 72 }])
    await openApp('/calories/add?meal=lunch')
    await search('2 eggs')
    const row = await screen.findByRole('button', { name: /^Egg/ })
    expect(searched()).toBe('eggs')
    expect(row.textContent).toMatch(/2 × 1 large \(50 g\)144 kcal$/)
    fireEvent.click(row)
    expect(amount()).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('heading', { name: 'Lunch · 144 kcal' })).toBeTruthy()
    expect(get('foodLog')).toEqual([expect.objectContaining({ name: 'Egg', serving: '1 large (50 g)', servings: 2 })])
  })

  it('is what the + logs, and the keyboard makes way for what it says', async () => {
    vi.mocked(searchFoods).mockResolvedValue([{ ...YOGURT, name: 'Egg', serving: '1 large (50 g)', grams: 50, portions: null, calories: 72 }])
    await openApp('/calories/add?meal=lunch')
    await search('2 eggs')
    screen.getByRole('searchbox').focus()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Egg' }))
    expect(await screen.findByText('Added Egg to Lunch · 144 kcal.')).toBeTruthy()
    expect(document.activeElement).toBe(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(get('foodLog')).toEqual([expect.objectContaining({ date: '2026-12-18', meal: 'lunch', name: 'Egg', servings: 2, source: 'search' })])
  })

  it("isn't 10 cups for “10 grapes”", async () => {
    vi.mocked(searchFoods).mockResolvedValue([{ ...YOGURT, name: 'Grapes', serving: '1 cup (151 g)', grams: 151, portions: null, calories: 104 }])
    await openApp('/calories/add?meal=lunch')
    await search('10 grapes')
    fireEvent.click(await screen.findByRole('button', { name: /^Grapes.*1 cup \(151 g\)104 kcal$/ }))
    expect(searched()).toBe('grapes')
    expect(amount()).toBe('1')
  })

  it('stays in the search when it may be a name: “7 up”', async () => {
    await openApp('/calories/add?meal=lunch')
    await search('7 up')
    expect(await screen.findByText('Nothing found for “7 up”.')).toBeTruthy()
    expect(searched()).toBe('7 up')
  })
})

it('hides the scan tiles while you type a search, but not for a barcode', async () => {
  await openApp('/calories/add?meal=lunch')
  const box = await screen.findByRole('searchbox', { name: /Search foods/ })
  const type = (value: string) => fireEvent.change(box, { target: { value } })
  const tile = () => screen.queryByText('Scan a Label')
  expect(tile()).toBeTruthy()
  type('greek')
  expect(tile()).toBeNull()
  type('0689544083016') // if nobody has it, scanning its label is what's left
  expect(tile()).toBeTruthy()
  type('greek')
  fireEvent.click(screen.getByRole('radio', { name: 'Recent' }))
  expect(tile()).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Search' }))
  fireEvent.change(screen.getByRole('searchbox', { name: /Search foods/ }), { target: { value: '' } })
  expect(tile()).toBeTruthy()
})

it.each(['0', 'abc', ''])("doesn't log an amount of %j", async (amount) => {
  await openApp('/calories/add?meal=lunch')
  fireEvent.change(await screen.findByRole('searchbox', { name: /Search foods/ }), { target: { value: 'greek yogurt' } })
  fireEvent.click(await screen.findByRole('button', { name: /^Greek yogurt, plain, nonfat/ }))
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
  fireEvent.click(await screen.findByRole('button', { name: /^Greek yogurt, plain, nonfat/ }))
  const sheet = screen.getByRole('dialog', { name: 'Add Food' })
  fireEvent.change(within(sheet).getByRole('textbox', { name: 'Amount' }), { target: { value: '1,5' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }))
  expect(await screen.findByRole('heading', { name: 'Lunch · 150 kcal' })).toBeTruthy()
  expect(get('foodLog')).toEqual([expect.objectContaining({ serving: '1 container (170 g)', servings: 1.5 })])
})

it('keeps the brand: two brands of a food are two foods, and typing one finds it', async () => {
  const search = async (text: string) => fireEvent.change(await screen.findByRole('searchbox'), { target: { value: text } })
  const yogurt = (brand: string, calories: number) => ({ ...YOGURT, name: 'Greek Yogurt', brand, verified: false, serving: '1 cup', grams: null, portions: null, calories })
  vi.mocked(searchFoods).mockResolvedValue([yogurt('Chobani', 90), yogurt('FAGE', 70)])
  await openApp('/calories/add?meal=snack')
  await search('greek yogurt')
  fireEvent.click((await screen.findAllByRole('button', { name: 'Add Greek Yogurt' }))[0])
  expect(await screen.findByText('Added Greek Yogurt to Snacks · 90 kcal.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Greek YogurtFAGE/ }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Add Food' })).getByRole('button', { name: 'Add' }))

  expect(await screen.findByRole('heading', { name: 'Snacks · 160 kcal' })).toBeTruthy()
  expect(get('foodLog').map((f) => [f.name, f.brand, f.calories])).toEqual([['Greek Yogurt', 'Chobani', 90], ['Greek Yogurt', 'FAGE', 70]])
  expect(screen.getByRole('button', { name: /^Greek Yogurt1 cup · \d+ g protein · Chobani90 kcal$/ })).toBeTruthy() // the brand last: a long line is cut there

  fireEvent.click(screen.getAllByRole('link', { name: 'Add Food' })[3])
  await search('fage')
  const yours = (await screen.findByRole('heading', { name: 'Your foods' })).parentElement!
  expect(within(yours).getAllByRole('button', { name: /kcal$/ }).map((row) => row.textContent)).toEqual([expect.stringContaining('FAGE · 1 cup')])
})
