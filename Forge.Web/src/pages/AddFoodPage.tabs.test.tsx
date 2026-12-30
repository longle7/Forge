// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedMeal } from '../api'
import { BarcodeScanner } from '../photo'
import { food, fullPhone, reopenApp, saved, settled, TODAY, YESTERDAY } from '../seed.testutil'
import { get } from '../store'
import { openApp } from '../testUi'

// Everything on Add Food but searching by name (AddFoodPage.test.tsx) and photos (ScanFlow.test.tsx). The iPhone app,
// for its barcode button; the camera plugin and the network are faked, and the search itself runs for real.
vi.mock('../api', async (original) => ({ ...(await original<typeof import('../api')>()), isNative: true }))
vi.mock('../photo', async (original) => ({ ...(await original<typeof import('../photo')>()), BarcodeScanner: { scan: vi.fn(), readText: vi.fn() } }))

const tab = async (name: string) => fireEvent.click(await screen.findByRole('radio', { name }))
const type = (name: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
const heading = (name: string) => screen.findByRole('heading', { name })
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

const offline = () => Promise.reject(new TypeError('Failed to fetch'))
beforeEach(() => void vi.mocked(fetch).mockImplementation(offline))
afterEach(() => {
  vi.mocked(fetch).mockImplementation(offline)
  vi.mocked(BarcodeScanner.scan).mockReset()
})

describe('Quick Add', () => {
  it('logs the numbers you type, at the meal and on the day you chose', async () => {
    await openApp(`/calories/add?date=${YESTERDAY}&meal=breakfast`)
    await tab('Dinner')
    await tab('Quick')
    type('Food name', ' Pad thai ')
    type('Calories (kcal)', '1,200')
    type('Protein (g)', '32,5') // the keypad's decimal comma
    type('Carbs (g)', '140')
    type('Sodium (mg)', '1800')
    click('Add')

    expect(await heading('Dinner · 1,200 kcal')).toBeTruthy()
    expect(screen.getByText('Yesterday')).toBeTruthy() // back on the day it was logged on
    expect(get('foodLog')).toEqual([
      { id: expect.any(String), date: YESTERDAY, meal: 'dinner', name: 'Pad thai', serving: '1 serving', servings: 1, calories: 1200, protein: 32.5, carbs: 140, fat: 0, fiber: null, sugar: null, sodium: 1800, source: 'manual' },
    ])
    expect(JSON.parse(localStorage.getItem('forge.data.foodLog')!)).toEqual(get('foodLog'))
  })

  it('needs calories, and names a food you left blank', async () => {
    await openApp('/calories/add?meal=snack')
    await tab('Quick')
    for (const calories of ['', '0', 'a few']) {
      type('Calories (kcal)', calories)
      click('Add')
      expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Enter the calories.')
    }
    expect(get('foodLog')).toEqual([])
    type('Calories (kcal)', '90')
    click('Add')
    expect(await heading('Snacks · 90 kcal')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Quick add/ })).toBeTruthy()
  })
})

describe('foods you log again', () => {
  const eggs = { name: 'Eggs', serving: '1 large', servings: 2, calories: 70, protein: 6 }
  const foodLog = [
    food('e1', { ...eggs, date: '2026-12-15' }),
    food('e2', { ...eggs, date: '2026-12-16' }),
    food('oats', { date: YESTERDAY }),
    food('soup', { date: YESTERDAY, meal: 'lunch', name: 'Tomato soup', calories: 180 }),
  ]

  it('logs a recent food again as you last had it, on today', async () => {
    await openApp('/calories/add?meal=snack', { seed: saved({ foodLog }) })
    await tab('Recent')
    // Each food once, the latest first.
    await screen.findByRole('button', { name: /^Tomato soup/ })
    expect(screen.getAllByRole('button', { name: /kcal$/ }).map((row) => row.textContent)).toEqual([
      expect.stringContaining('Tomato soup'), expect.stringContaining('Oats'), expect.stringMatching(/Eggs2 × 1 large140 kcal/),
    ])
    click(/^Eggs/)
    click('Add')

    expect(await heading('Snacks · 140 kcal')).toBeTruthy()
    expect(get('foodLog').slice(0, 4)).toEqual(foodLog)
    // A new entry, with nothing on it but what's logged (not how often you've had it).
    expect(get('foodLog')[4]).toEqual({ ...foodLog[1], id: expect.any(String), date: TODAY, meal: 'snack' })
    expect(get('foodLog')[4].id).not.toBe('e2')

    // Next time it opens where you left off.
    await reopenApp('/calories/add?meal=snack')
    expect((await screen.findByRole('radio', { name: 'Recent' })).getAttribute('aria-checked')).toBe('true')
  })

  it('suggests what you have most at each meal, before you type', async () => {
    // Coffee is what you have most, but mostly as a snack.
    const coffee = (['breakfast', 'snack', 'snack', 'snack'] as const).map((meal, i) => food(`c${i}`, { date: '2026-12-14', meal, name: 'Coffee', calories: 5 }))
    await openApp('/calories/add?meal=breakfast', { seed: saved({ foodLog: [...coffee, ...foodLog] }) })
    const often = (await screen.findByRole('heading', { name: 'Often at Breakfast' })).parentElement!
    expect(within(often).getAllByRole('button', { name: /kcal$/ }).map((row) => row.textContent)).toEqual([expect.stringContaining('Eggs'), expect.stringContaining('Oats'), expect.stringContaining('Coffee')])

    await tab('Lunch')
    expect(within(await heading('Often at Lunch').then((h) => h.parentElement!)).getAllByRole('button', { name: /kcal$/ })).toHaveLength(1)
    await tab('Dinner') // nothing yet
    expect(screen.queryByRole('heading', { name: /^Often/ })).toBeNull()

    await tab('Lunch')
    click(/^Tomato soup/)
    click('Add')
    expect(await heading('Lunch · 180 kcal')).toBeTruthy()
  })

  it('adds several in one visit, each with its +, and undoes the last', async () => {
    await openApp('/calories/add?meal=breakfast', { seed: saved({ foodLog }) })
    await heading('Often at Breakfast')
    const rows = () => screen.getAllByRole('button', { name: /kcal$/ }).map((row) => row.textContent)
    const before = rows()
    const note = () => screen.queryByRole('status')?.textContent
    const today = () => get('foodLog').slice(foodLog.length)

    click('Add Oats')
    await waitFor(() => expect(note()).toBe('Added Oats to Breakfast · 300 kcal.Undo'))
    click('Add Eggs')
    await waitFor(() => expect(note()).toBe('Added Eggs to Breakfast · 140 kcal.Undo'))
    // Still here, with every row where it was, so the next tap hits the food you see.
    expect(screen.getByRole('heading', { level: 1, name: 'Add Food' })).toBeTruthy()
    expect(rows()).toEqual(before)
    expect(today()).toEqual([
      { ...foodLog[2], id: expect.any(String), date: TODAY },
      { ...foodLog[1], id: expect.any(String), date: TODAY }, // two, as last time
    ])
    expect(new Set(get('foodLog').map((f) => f.id)).size).toBe(6)

    click('Undo')
    await waitFor(() => expect(note()).toBeUndefined())
    expect(today().map((f) => f.name)).toEqual(['Oats'])
    expect(JSON.parse(localStorage.getItem('forge.data.foodLog')!)).toEqual(get('foodLog'))
  })

  // Regression: your own food comes up first, and its + logged what you had last time, whatever you typed.
  it('logs as many of it as you type, or as you last had when its serving can’t tell', async () => {
    const grapes = food('grapes', { date: YESTERDAY, name: 'Grapes', serving: '1 cup', servings: 2, calories: 100 })
    await openApp('/calories/add?meal=breakfast', { seed: saved({ foodLog: [...foodLog, grapes] }) })
    const yours = async (typed: string) => {
      fireEvent.change(await screen.findByRole('searchbox', { name: /Search foods/ }), { target: { value: typed } })
      return within((await heading('Your foods')).parentElement!).getAllByRole('button', { name: /kcal$/ }).map((row) => row.textContent)
    }
    expect(await yours('10 grapes')).toEqual([expect.stringMatching(/2 × 1 cup200 kcal$/)])
    expect(await yours('eggs')).toEqual([expect.stringMatching(/2 × 1 large140 kcal$/)])
    expect(await yours('3 eggs')).toEqual([expect.stringMatching(/3 × 1 large210 kcal$/)])
    fireEvent.click(within((await heading('Your foods')).parentElement!).getByRole('button', { name: 'Add Eggs' }))
    await settled()
    expect(get('foodLog').at(-1)).toMatchObject({ name: 'Eggs', servings: 3, calories: 70 })
  })

  it('logs each food you tap quickly, while the one before is still being saved', async () => {
    await openApp('/calories/add?meal=breakfast', { seed: saved({ foodLog }) })
    await heading('Often at Breakfast')
    click('Add Oats')
    click('Add Eggs')
    click('Add Eggs') // again, before it's saved: still one
    await settled()
    expect(get('foodLog').slice(foodLog.length).map((f) => f.name)).toEqual(['Oats', 'Eggs'])
    expect(screen.getByRole('status').textContent).toMatch(/^Added Eggs to Breakfast/)
    click('Add Eggs') // once it's saved, it's a second one, and it says so: this could be a double tap
    await settled()
    expect(get('foodLog').slice(foodLog.length).map((f) => f.name)).toEqual(['Oats', 'Eggs', 'Eggs'])
    expect(screen.getByRole('status').textContent).toMatch(/^Added Eggs again to Breakfast/)
  })

  it('keeps a food logged with its + when you open the next one before it is saved', async () => {
    await openApp('/calories/add?meal=breakfast', { seed: saved({ foodLog }) })
    await tab('Recent')
    await screen.findByRole('button', { name: 'Add Oats' })
    click('Add Oats')
    click(/^Tomato soup/)
    click('Add') // in its sheet
    await settled()
    expect(get('foodLog').slice(foodLog.length).map((f) => f.name)).toEqual(['Oats', 'Tomato soup'])
  })

  it("says which day it's for when that isn't today, on the food you open too", async () => {
    await openApp(`/calories/add?date=${YESTERDAY}&meal=breakfast`, { seed: saved({ foodLog }) })
    await heading('Add Food · Yesterday')
    await heading('Often at Breakfast')
    click(/^Oats/)
    expect(screen.getByRole('dialog', { name: 'Add Food · Yesterday' })).toBeTruthy()
  })

  it('says what goes here before you have logged anything', async () => {
    await openApp('/calories/add')
    await tab('Recent')
    expect(await screen.findByText(/Foods you log show up here/)).toBeTruthy()
    await tab('Meals')
    expect(await screen.findByText(/Save a meal you eat often from the Calories tab/)).toBeTruthy()
  })
})

describe('saved meals', () => {
  it('saves a meal from Calories, then logs all of it again another day', async () => {
    const foodLog = [food('oats', { date: YESTERDAY, brand: 'Quaker', fiber: 8 }), food('milk', { date: YESTERDAY, name: 'Milk', servings: 0.5, calories: 120 }), food('soup', { date: YESTERDAY, meal: 'lunch', name: 'Soup' })]
    await openApp(`/calories?date=${YESTERDAY}`, { seed: saved({ foodLog }) })
    fireEvent.click((await screen.findAllByRole('button', { name: 'Save as Meal' }))[0])
    const sheet = screen.getByRole('dialog', { name: 'Save as Meal' })
    expect(within(sheet).getByText('Oats, Milk · 360 kcal')).toBeTruthy()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(within(sheet).getByRole('alert').textContent).toBe('Give it a name, like Usual breakfast.')
    expect(get('savedMeals')).toEqual([])
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Meal name' }), { target: { value: ' Usual breakfast ' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved Usual breakfast. Log it again from Add Food → Meals.')).toBeTruthy()
    expect(get('savedMeals')).toMatchObject([{ name: 'Usual breakfast', items: [{ name: 'Oats', servings: 1, fiber: 8 }, { name: 'Milk', servings: 0.5, calories: 120 }] }])

    await reopenApp('/calories/add?meal=snack')
    await tab('Meals')
    fireEvent.click(await screen.findByRole('button', { name: /^Usual breakfastOats, Milk360 kcal/ }))
    expect(await heading('Snacks · 360 kcal')).toBeTruthy()
    expect(get('foodLog').slice(3)).toEqual([
      { ...foodLog[0], id: expect.any(String), date: TODAY, meal: 'snack', source: 'manual' },
      { ...foodLog[1], id: expect.any(String), date: TODAY, meal: 'snack', source: 'manual' },
    ])
    expect(new Set(get('foodLog').map((f) => f.id)).size).toBe(5)
  })

  it('deletes a saved meal only once you agree, and keeps what you logged from it', async () => {
    const meal = (id: string, name: string): SavedMeal => ({ id, name, items: [{ name: 'Oats', serving: '1 cup', servings: 1, calories: 300, protein: 10, carbs: 54, fat: 5 }] })
    const foodLog = [food('oats')]
    await openApp('/calories/add', { seed: saved({ foodLog, savedMeals: [meal('m1', 'Usual breakfast'), meal('m2', 'Post-gym')] }) })
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    await tab('Meals')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Usual breakfast' }))
    expect(ask).toHaveBeenCalledWith('Delete Usual breakfast? Foods you logged from it stay logged.')
    expect(get('savedMeals')).toHaveLength(2)

    ask.mockReturnValue(true)
    click('Delete Usual breakfast')
    await waitFor(() => expect(screen.queryByRole('button', { name: /Usual breakfast/ })).toBeNull())
    expect(screen.getByRole('button', { name: /^Post-gym/ })).toBeTruthy()
    expect(get('savedMeals').map((m) => m.id)).toEqual(['m2'])
    expect(get('foodLog')).toEqual(foodLog)
  })
})

describe('when the phone is too full to save', () => {
  const FULL = /^Couldn't save/

  it('says so and keeps what you typed, and trying again logs it once', async () => {
    await openApp('/calories/add?meal=snack')
    await tab('Quick')
    type('Calories (kcal)', '90')
    const free = fullPhone('foodLog')
    click('Add')
    expect((await screen.findByRole('alert')).textContent).toMatch(FULL)
    expect((screen.getByRole('textbox', { name: 'Calories (kcal)' }) as HTMLInputElement).value).toBe('90')
    free()
    click('Add')
    expect(await heading('Snacks · 90 kcal')).toBeTruthy()
    expect(get('foodLog')).toHaveLength(1)

    // The next food logged is its own entry, not the first one again.
    fireEvent.click(screen.getAllByRole('link', { name: 'Add Food' }).find((link) => link.getAttribute('href')!.includes('meal=snack'))!)
    await tab('Quick')
    type('Calories (kcal)', '120')
    click('Add')
    expect(await heading('Snacks · 210 kcal')).toBeTruthy()
    expect(get('foodLog').map((f) => f.calories)).toEqual([90, 120])
    expect(new Set(get('foodLog').map((f) => f.id)).size).toBe(2)
  })

  it('logs a food once when you tap its + again', async () => {
    await openApp('/calories/add?meal=breakfast', { seed: saved({ foodLog: [food('oats', { date: YESTERDAY })] }) })
    await tab('Recent')
    await screen.findByRole('button', { name: 'Add Oats' })
    const free = fullPhone('foodLog')
    click('Add Oats')
    expect((await screen.findByRole('alert')).textContent).toMatch(FULL)
    free()
    click('Add Oats')
    expect((await screen.findByRole('status')).textContent).toMatch(/^Added Oats/)
    expect(get('foodLog').map((f) => f.date)).toEqual([YESTERDAY, TODAY])
  })

  it('logs a saved meal once when you add another food before you try it again', async () => {
    const item = { serving: '1 cup', servings: 1, calories: 100, protein: 5, carbs: 10, fat: 2 }
    const savedMeals = [{ id: 'm', name: 'Usual', items: [{ ...item, name: 'Oats' }, { ...item, name: 'Milk' }] }]
    await openApp('/calories/add?meal=snack', { seed: saved({ savedMeals, foodLog: [food('rice', { date: YESTERDAY, name: 'Rice' })] }) })
    await tab('Meals')
    // Room for its first food only.
    const setItem = Storage.prototype.setItem
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'forge.data.foodLog' && value.includes('Milk')) throw new DOMException('Full', 'QuotaExceededError')
      setItem.call(this, key, value)
    })
    fireEvent.click(await screen.findByRole('button', { name: /^UsualOats/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(FULL)
    await tab('Recent')
    fireEvent.click(await screen.findByRole('button', { name: 'Add Rice' }))
    await screen.findByText(/^Added Rice/)
    full.mockRestore()
    await tab('Meals')
    fireEvent.click(await screen.findByRole('button', { name: /^UsualOats/ }))
    expect(await heading('Snacks · 500 kcal')).toBeTruthy()
    expect(get('foodLog').map((f) => f.name)).toEqual(['Rice', 'Oats', 'Rice', 'Milk'])
  })

  it('logs a saved meal once, too', async () => {
    const item = { serving: '1 cup', servings: 1, calories: 100, protein: 5, carbs: 10, fat: 2 }
    await openApp('/calories/add?meal=snack', { seed: saved({ savedMeals: [{ id: 'm', name: 'Usual', items: [{ ...item, name: 'Oats' }, { ...item, name: 'Milk' }] }] }) })
    await tab('Meals')
    const free = fullPhone('foodLog')
    fireEvent.click(await screen.findByRole('button', { name: /^UsualOats/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(FULL)
    free()
    click(/^UsualOats/)
    expect(await heading('Snacks · 200 kcal')).toBeTruthy()
    expect(get('foodLog').map((f) => f.name)).toEqual(['Oats', 'Milk'])
  })

  it('saves a meal once from Calories, too', async () => {
    await openApp('/calories', { seed: saved({ foodLog: [food('oats')] }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Save as Meal' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Meal name' }), { target: { value: 'Usual' } })
    const free = fullPhone('savedMeals')
    click('Save')
    expect((await screen.findByRole('alert')).textContent).toMatch(FULL)
    free()
    click('Save')
    expect(await screen.findByText(/^Saved Usual\./)).toBeTruthy()
    expect(get('savedMeals')).toHaveLength(1)
  })
})

describe('scanning a barcode', () => {
  const CODE = '0689544083016'
  // As USDA answers for it: per 100 g, with the label's serving.
  const FAGE = {
    foods: [{ description: 'FAGE TOTAL 0%', dataType: 'Branded', brandOwner: 'FAGE', gtinUpc: '00689544083016', servingSize: 170, servingSizeUnit: 'g',
      foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 54 }, { nutrientNumber: '203', unitName: 'G', value: 10 }] }],
  }
  // Open Food Facts doesn't have it.
  const online = (usda: unknown) =>
    vi.mocked(fetch).mockImplementation(async (url) => (String(url).includes('api.nal.usda.gov') ? Response.json(usda) : Response.json({ status: 0 })))
  const scan = async (code = CODE) => {
    vi.mocked(BarcodeScanner.scan).mockResolvedValueOnce({ code })
    fireEvent.click(await screen.findByRole('button', { name: 'Scan a barcode' }))
  }

  it('opens the food it finds, to log', async () => {
    online(FAGE)
    await openApp('/calories/add?meal=snack')
    await scan()
    const sheet = await screen.findByRole('dialog', { name: 'Add Food' })
    expect(within(sheet).getByText('Fage Total 0%')).toBeTruthy()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }))
    expect(await heading('Snacks · 92 kcal')).toBeTruthy()
    expect(get('foodLog')).toEqual([expect.objectContaining({ name: 'Fage Total 0%', serving: '170 g', servings: 1, calories: 92, protein: 17, source: 'search', date: TODAY })])
  })

  it('opens the food again when you scan it again after Cancel', async () => {
    online(FAGE)
    await openApp('/calories/add?meal=snack')
    await scan()
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Add Food' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    const askedUsda = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('api.nal.usda.gov')).length
    const asked = askedUsda()
    await scan()
    expect(await screen.findByRole('dialog', { name: 'Add Food' })).toBeTruthy()
    await settled()
    expect(askedUsda()).toBe(asked) // its first answer is used again: USDA isn't asked twice
  })

  it("says when nobody has the barcode, and what to do instead", async () => {
    online({ foods: [] })
    await openApp('/calories/add?meal=snack')
    await scan('0000012345670')
    expect(await screen.findByText('No food with barcode 0000012345670 in USDA or Open Food Facts. Search by its name, or Scan a Label.')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says why the camera would not open, but nothing when you cancel', async () => {
    await openApp('/calories/add?meal=snack')
    vi.mocked(BarcodeScanner.scan).mockRejectedValueOnce(new Error('Allow the camera for Forge in Settings.'))
    fireEvent.click(await screen.findByRole('button', { name: 'Scan a barcode' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Allow the camera for Forge in Settings.')

    vi.mocked(BarcodeScanner.scan).mockRejectedValueOnce(Object.assign(new Error('Canceled'), { code: 'CANCELED' }))
    click('Scan a barcode')
    await settled()
    expect(BarcodeScanner.scan).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('looks the barcode up when you scan it again once back online', async () => {
    await openApp('/calories/add?meal=snack')
    await scan('0689544083023')
    expect(await screen.findByText(/^Online search needs the internet/)).toBeTruthy()
    online({ foods: [{ ...FAGE.foods[0], gtinUpc: '689544083023' }] })
    await scan('0689544083023')
    expect(await screen.findByRole('dialog', { name: 'Add Food' })).toBeTruthy()
  })
})

describe('a search that fails', () => {
  const search = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: /Search foods/ }), { target: { value } })

  it('says so, and your own foods still log', async () => {
    await openApp('/calories/add?meal=snack', { seed: saved({ foodLog: [food('stew', { date: YESTERDAY, name: "Grandma's zurek", calories: 410 })] }) })
    await heading('Add Food')
    search('zurek')
    expect((await screen.findByText('Online search needs the internet. Your foods still show here, and Quick Add works offline.')).getAttribute('role')).toBe('status')
    expect(screen.queryByText(/Nothing found/)).toBeNull() // not the same as no such food
    fireEvent.click(within(screen.getByRole('heading', { name: 'Your foods' }).parentElement!).getByRole('button', { name: /zurek.*kcal$/ }))
    click('Add')
    expect(await heading('Snacks · 410 kcal')).toBeTruthy()
  })

  it('offers Quick Add when there is no such food', async () => {
    vi.mocked(fetch).mockImplementation(async () => Response.json({}))
    await openApp('/calories/add?meal=snack')
    await heading('Add Food')
    search('zzgrub')
    expect(await screen.findByText('Nothing found for “zzgrub”.')).toBeTruthy()
    click('Use Quick Add')
    expect(screen.getByRole('textbox', { name: 'Calories (kcal)' })).toBeTruthy()
  })
})
