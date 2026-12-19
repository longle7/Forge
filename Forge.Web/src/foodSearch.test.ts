import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoodResult } from './api'

// api.ts (which foodSearch.ts uses) loads the store: its browser build wants localStorage and window.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.stubGlobal('window', new EventTarget())

// USDA and Open Food Facts faked: each answers with what a test sets (a status, or a JSON body), and every request is kept.
interface Fake {
  usda?: unknown // a search with every word required
  usdaAnyWord?: unknown // with any word
  portions?: unknown
  off?: unknown
}
let fake: Fake
let requests: { url: URL; body?: string }[]
const answer = (body: unknown) => (typeof body === 'number' ? new Response('{}', { status: body }) : Response.json(body ?? {}))
const fakeFetch = async (url: string, init?: RequestInit) => {
  const u = new URL(url)
  const body = init?.body as string | undefined
  requests.push({ url: u, body })
  if (u.host === 'api.nal.usda.gov') {
    if (!u.pathname.endsWith('/search')) return answer(fake.portions ?? [])
    return answer(body?.includes('"requireAllWords":false') && fake.usdaAnyWord ? fake.usdaAnyWord : (fake.usda ?? { foods: [] }))
  }
  return answer(fake.off ?? {})
}

// A fresh module each test: its searches are kept for as long as the app is open. The foods as last shown, once USDA's
// portions have come too: they can come after the search resolves.
const search = async (q: string) => {
  let last: FoodResult[] = []
  await (await import('./foodSearch')).searchFoods(q, undefined, (foods) => (last = foods))
  await new Promise((resolve) => setTimeout(resolve))
  return last
}

beforeEach(() => {
  vi.resetModules()
  // No everyday foods, so tests see only what USDA and Open Food Facts send (one test brings them back).
  vi.doMock('./commonFoods.json', () => ({ default: [] }))
  vi.stubGlobal('fetch', fakeFetch) // one test stubs it with a fetch that never answers
  fake = {}
  requests = []
})

// Trimmed from a real FoodData Central search: a branded food (values per 100 g, with a label serving) and Foundation
// and SR Legacy foods (per 100 g, one with energy only by Atwater factors), plus one with no calories to skip.
const USDA = {
  foods: [
    { description: 'GREEK YOGURT, PLAIN', dataType: 'Branded', brandOwner: 'FAGE USA DAIRY INDUSTRY', servingSize: 170, servingSizeUnit: 'g', householdServingFullText: '6 ONZ | ABOUT',
      foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 59 }, { nutrientNumber: '203', unitName: 'G', value: 10.3 }, { nutrientNumber: '205', unitName: 'G', value: 3.6 },
        { nutrientNumber: '204', unitName: 'G', value: 0.4 }, { nutrientNumber: '269', unitName: 'G', value: 3.2 }, { nutrientNumber: '307', unitName: 'MG', value: 36 }] },
    { fdcId: 2646170, description: 'Chicken, breast, boneless, skinless, raw', dataType: 'Foundation',
      foodNutrients: [{ nutrientNumber: '268', unitName: 'KJ', value: 500 }, { nutrientNumber: '957', unitName: 'KCAL', value: 120 },
        { nutrientNumber: '203', unitName: 'G', value: 22.5 }, { nutrientNumber: '204', unitName: 'G', value: 1.93 }] },
    { fdcId: 171515, description: 'Chicken breast tenders, breaded, uncooked', dataType: 'SR Legacy', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 200 }] },
    { fdcId: 171474, description: 'Chicken, breast, roasted', dataType: 'SR Legacy', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 100 }] },
    { description: 'Water', dataType: 'SR Legacy', foodNutrients: [] },
  ],
}

// The generic foods' household portions, first by sequenceNumber, as USDA lists them.
const PORTIONS = [
  { fdcId: 2646170, foodPortions: [{ amount: 1, gramWeight: 114, sequenceNumber: 1, measureUnit: { name: 'RACC' } }] },
  { fdcId: 171515, foodPortions: [
    { amount: 1, gramWeight: 15, modifier: 'piece', sequenceNumber: 2, measureUnit: { name: 'undetermined' } },
    { amount: 3, gramWeight: 85, modifier: 'oz', sequenceNumber: 1, measureUnit: { name: 'undetermined' } }] },
  { fdcId: 171474, foodPortions: [
    { amount: 0.5, gramWeight: 87, modifier: 'breast, bone removed (yield from 1 lb ready-to-cook chicken)', sequenceNumber: 1, measureUnit: { name: 'undetermined' } }] },
]

// toEqual counts an undefined key as missing: portions are checked on their own.
const withoutPortions = <T,>(food: T) => ({ ...food, portions: undefined })

describe('food search', () => {
  it('turns USDA foods into one serving each, best match first, and asks USDA once', async () => {
    fake = { usda: USDA, portions: PORTIONS }
    const foods = await search('greek yogurt')

    expect(foods.map(withoutPortions)).toEqual([
      // A label serving, tidied. No fiber listed: unknown, not zero. Branded: not verified.
      { name: 'Greek Yogurt, Plain', brand: 'Fage Usa Dairy Industry', serving: '6 oz (170 g)', calories: 100, protein: 17.5, carbs: 6.1, fat: 0.7, fiber: null, sugar: 5.4, sodium: 61, verified: false, grams: 170 },
      // Generic foods, each per its first household portion, with USDA's measuring note left out. Verified.
      { name: 'Chicken, breast, roasted', brand: null, serving: '0.5 breast, bone removed (87 g)', calories: 87, protein: 0, carbs: 0, fat: 0, fiber: null, sugar: null, sodium: null, verified: true, grams: 87 },
      { name: 'Chicken, breast, boneless, skinless, raw', brand: null, serving: '1 serving (114 g)', calories: 137, protein: 25.7, carbs: 0, fat: 2.2, fiber: null, sugar: null, sodium: null, verified: true, grams: 114 },
      { name: 'Chicken breast tenders, breaded, uncooked', brand: null, serving: '3 oz (85 g)', calories: 170, protein: 0, carbs: 0, fat: 0, fiber: null, sugar: null, sodium: null, verified: true, grams: 85 },
    ])
    expect(foods[3].portions).toEqual([{ label: '3 oz', grams: 85 }, { label: '1 piece', grams: 15 }])
    expect(foods[0].portions).toBeUndefined() // a label has only its serving
    // A POST with the search in its body (USDA sporadically turns the same GET away).
    const [usda, portions] = requests.filter((r) => r.url.host === 'api.nal.usda.gov')
    expect(usda.body).toBe('{"query":"greek yogurt","pageSize":50,"dataType":["Foundation","SR Legacy","Survey (FNDDS)","Branded"],"requireAllWords":true}')
    expect(usda.url.searchParams.get('api_key')).toBe('DEMO_KEY')
    expect(portions.url.searchParams.get('fdcIds')).toBe('171474,2646170,171515') // in the order search shows them

    const asked = requests.length
    await search('Greek Yogurt ') // same search, other case and spacing
    expect(requests.length).toBe(asked)
  })

  it('finds survey dishes with their whole-named portions, verified', async () => {
    fake = {
      usda: { foods: [{ fdcId: 2708321, description: 'Burrito with chicken', dataType: 'Survey (FNDDS)', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 190 }, { nutrientNumber: '203', unitName: 'G', value: 10 }] }] },
      portions: [{ fdcId: 2708321, foodPortions: [
        { gramWeight: 219, modifier: '90000', portionDescription: 'Quantity not specified', sequenceNumber: 2, measureUnit: { name: 'undetermined' } },
        { gramWeight: 180, modifier: '10205', portionDescription: '1 small burrito', sequenceNumber: 1, measureUnit: { name: 'undetermined' } }] }],
    }
    const [burrito] = await search('chicken burrito')
    expect([burrito.serving, burrito.calories, burrito.protein, burrito.verified]).toEqual(['1 small burrito (180 g)', 342, 18, true])
    expect(burrito.portions).toEqual([{ label: '1 small burrito', grams: 180 }, { label: '1 serving', grams: 219 }])
  })

  it('asks for any word when every word finds nothing', async () => {
    fake = { usdaAnyWord: USDA, portions: PORTIONS }
    expect(await search('greek yoghurt')).toHaveLength(4)
  })

  it('stays per 100 g when portions fail', async () => {
    fake = { usda: USDA, portions: 500 }
    const chicken = (await search('chicken')).find((f) => f.name === 'Chicken, breast, boneless, skinless, raw')
    expect([chicken?.serving, chicken?.grams]).toEqual(['100 g', 100])
  })

  it('merges USDA and Open Food Facts, best name match first, one copy of each food', async () => {
    fake = {
      usda: USDA,
      portions: PORTIONS,
      off: { hits: [
        { product_name: 'Chicken breast', brands: ['xx:kirkland'], serving_size: '4 ounces (112 grams)', serving_quantity: 112,
          nutriments: { 'energy-kcal_100g': 98.2, proteins_100g: 21.4, carbohydrates_100g: 0, fat_100g: 0.893, fiber_100g: 0, sugars_100g: 0, sodium_100g: 0.067 } },
        { product_name: 'Chicken breast tenders, breaded', brands: ['xx:tyson'], nutriments: { 'energy-kcal_100g': 250 } },
        { product_name: 'CHICKEN, BREAST, ROASTED', nutriments: { 'energy-kcal_100g': 150 } }, // USDA's generic one stands in for it
        { product_name: '', nutriments: { 'energy-kcal_100g': 100 } },
        { product_name: 'Chicken Breast Kiev', brands: ['xx:Steggles'], nutriments: {} },
      ] },
    }
    const foods = await search('chicken breast')

    // Names with every word first: USDA's generic foods, then branded ones, the whole name before one starting with it.
    expect(foods.map((f) => f.name)).toEqual([
      'Chicken, breast, roasted', 'Chicken, breast, boneless, skinless, raw', 'Chicken breast tenders, breaded, uncooked',
      'Chicken breast', 'Chicken breast tenders, breaded',
      'Greek Yogurt, Plain',
    ])
    expect(foods[3]).toEqual({ name: 'Chicken breast', brand: 'Kirkland', serving: '4 ounces (112 grams)', calories: 110, protein: 24, carbs: 0, fat: 1, fiber: 0, sugar: 0, sodium: 75, verified: false, grams: 112 })
    const off = requests.find((r) => r.url.host === 'search.openfoodfacts.org')
    expect(off?.url.searchParams.get('q')).toBe('chicken breast')
  })

  it('lists Open Food Facts products sold in the US first among equal matches', async () => {
    fake = { off: { hits: [
      { product_name: 'Peanut butter', brands: ['xx:calve'], countries_tags: ['en:netherlands'], nutriments: { 'energy-kcal_100g': 600 } },
      { product_name: 'Peanut butter', brands: ['xx:jif'], countries_tags: ['en:canada', 'en:united-states'], nutriments: { 'energy-kcal_100g': 590 } },
      { product_name: 'Peanut butter', brands: ['xx:skippy'], countries_tags: ['en:united-states'], nutriments: { 'energy-kcal_100g': 590 } },
      { product_name: 'Peanut butter', brands: ['xx:duerrs'], nutriments: { 'energy-kcal_100g': 600 } },
    ] } }
    expect((await search('peanut butter')).map((f) => f.brand)).toEqual(['Jif', 'Skippy', 'Calve', 'Duerrs'])
  })

  it('finds Open Food Facts foods when USDA is down', async () => {
    fake = { usda: 429, off: { hits: [{ product_name: 'Oat Bran', nutriments: { 'energy-kcal_100g': 246, proteins_100g: 17.3 } }] } }
    expect(await search('oat bran')).toEqual([{ name: 'Oat Bran', brand: null, serving: '100 g', calories: 246, protein: 17.3, carbs: 0, fat: 0, fiber: null, sugar: null, sodium: null, verified: false, grams: 100 }])
  })

  it('says calmly that online search needs the internet when neither answers', async () => {
    fake = { usda: 429, off: 503 }
    await expect(search('oats')).rejects.toThrow('Online search needs the internet')
  })

  it('puts everyday foods first, without USDA’s copy of them, and finds them with no connection', async () => {
    vi.doUnmock('./commonFoods.json')
    fake = { usda: { foods: [
      { fdcId: 173944, description: 'Bananas, raw', dataType: 'SR Legacy', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 89 }] },
      { description: 'BANANA CHIPS', dataType: 'Branded', brandOwner: 'SNACKS INC', servingSize: 30, servingSizeUnit: 'g', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 520 }] },
    ] } }
    const foods = await search('banana')
    expect([foods[0].name, foods[0].serving, foods[0].calories, foods[0].grams, foods[0].verified]).toEqual(['Banana', '1 medium (118 g)', 105, 118, true])
    expect(foods[0].portions).toContainEqual({ label: '1 large', grams: 136 })
    expect(foods.map((f) => f.name)).not.toContain('Bananas, raw')
    expect(foods.map((f) => f.name)).toContain('Banana Chips')

    fake = { usda: 429, off: 503 }
    expect((await search('eggs'))[0]).toMatchObject({ name: 'Egg', serving: '1 large (50 g)' })
  })

  it('shows everyday foods before USDA or Open Food Facts answer', async () => {
    vi.doUnmock('./commonFoods.json')
    vi.stubGlobal('fetch', () => new Promise(() => {})) // never answers
    const updates: FoodResult[][] = []
    void (await import('./foodSearch')).searchFoods('banana', undefined, (foods) => updates.push(foods))
    expect(updates[0]?.[0]).toMatchObject({ name: 'Banana', serving: '1 medium (118 g)' })
  })

  it('sends nothing more once a search is given up', async () => {
    fake = { usda: USDA, portions: PORTIONS }
    let answer!: () => void
    const held = new Promise<void>((resolve) => (answer = resolve))
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (await held, fakeFetch(url, init))) // ignores the abort
    const updates: FoodResult[][] = []
    const controller = new AbortController()
    const searching = (await import('./foodSearch')).searchFoods('chicken', controller.signal, (foods) => updates.push(foods))
    controller.abort()
    answer()
    await expect(searching).rejects.toThrow()
    await new Promise((resolve) => setTimeout(resolve))
    expect(updates).toHaveLength(1) // only the everyday foods' (none here), from before the search was given up
  })

  it('shows at most 200 foods', async () => {
    fake = { usda: { foods: Array.from({ length: 250 }, (_, i) => ({ description: `Snack ${i}`, dataType: 'Branded', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 100 }] })) } }
    expect(await search('snack')).toHaveLength(200)
  })
})

describe('barcode lookup', () => {
  it('asks USDA for every way of writing it and keeps only that food', async () => {
    fake = { usda: { foods: [
      { description: 'OTHER YOGURT 689544083016', gtinUpc: '00012345678905', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 80 }] },
      { description: 'FAGE TOTAL 0%', gtinUpc: '00689544083016', servingSize: 170, servingSizeUnit: 'g', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 54 }] },
    ] } }
    // The iPhone reads a UPC-A as 13 digits, with a leading zero.
    expect((await search('0689544083016')).map((f) => f.name)).toEqual(['Fage Total 0%'])
    const body = JSON.parse(requests.find((r) => r.url.host === 'api.nal.usda.gov')!.body!)
    expect(body).toMatchObject({ query: '689544083016 OR 0689544083016 OR 00689544083016', dataType: ['Branded'], requireAllWords: false })
  })

  it('also asks for the UPC-A a UPC-E stands for', async () => {
    await search('04963406') // a can of Coca-Cola: UPC-A 049000006346
    expect(requests.find((r) => r.url.host === 'api.nal.usda.gov')!.body).toContain('049000006346')
  })

  it('finds what USDA doesn’t have on Open Food Facts', async () => {
    fake = { off: { code: '0689544083016', status: 1, product: { product_name: 'Total 0% Milkfat', brands_tags: ['fage'], serving_size: '170.0g', serving_quantity: 170,
      nutriments: { 'energy-kcal_100g': 52.94, proteins_100g: 10.59, sugars_100g: 2.35, sodium_100g: 0.036 } } } }
    expect(await search('0689544083016')).toEqual([{ name: 'Total 0% Milkfat', brand: 'Fage', serving: '170 g', calories: 90, protein: 18, carbs: 0, fat: 0, fiber: null, sugar: 4, sodium: 61, verified: false, grams: 170 }])
    expect(requests.find((r) => r.url.host === 'world.openfoodfacts.org')?.url.pathname).toBe('/api/v2/product/0689544083016.json')
  })
})

describe('ranking', async () => {
  const { compare, score } = await import('./foodSearch')
  const generic = (name: string) => ({ name, generic: true })

  it.each([
    ['greek', 'Yogurt, Greek, plain, nonfat', 'SMART SOUP, Greek Minestrone'], // the searched word sooner
    ['egg', 'Egg, whole, raw, fresh', 'Egg substitute, powder'], // the plain food
    ['banana', 'Bananas, raw', 'Banana peppers, raw'], // a plural is still the plain food
    ['egg', 'Egg, white, raw, fresh', 'Egg, white, dried'], // an everyday form
    ['chicken', 'Chicken, ground, raw', 'Chicken, meatless'],
    ['egg powder', 'Egg, whole, dried, powder', 'Egg, whole, raw'], // unless that's what was searched for
  ])('for “%s”, %s before %s', (query, better, worse) => {
    expect(compare(score(query, generic(better)), score(query, generic(worse)))).toBeGreaterThan(0)
  })

  it.each([
    ['chicken breast', 'Chicken, breast, roasted', 1],
    ['breast chicken', 'Chicken, breast, roasted', 1],
    ['chick', 'Chicken, breast, roasted', 1], // still typing
    ['chic breast', 'Chicken, breast, roasted', 0], // only the last word can be half typed
    ['chicken breast', 'Chicken thigh', 0],
  ])('“%s” has every word of %s: %i', (query, name, everyWord) => {
    expect(score(query, { name, generic: false })[0]).toBe(everyWord)
  })
})
