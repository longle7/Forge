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
      { product_name: 'Peanut butter', brands: ['xx:calve'], countries: ['en:netherlands'], nutriments: { 'energy-kcal_100g': 600 } },
      { product_name: 'Peanut butter', brands: ['xx:jif'], countries: ['en:canada', 'en:united-states'], nutriments: { 'energy-kcal_100g': 590 } },
      { product_name: 'Peanut butter', brands: ['xx:skippy'], countries: ['en:united-states'], nutriments: { 'energy-kcal_100g': 590 } },
      { product_name: 'Peanut butter', brands: ['xx:duerrs'], nutriments: { 'energy-kcal_100g': 600 } },
    ] } }
    expect((await search('peanut butter')).map((f) => f.brand)).toEqual(['Jif', 'Skippy', 'Calve', 'Duerrs'])
    // Its search sends them as `countries`; asked for `countries_tags`, it sends nothing.
    expect(requests.find((r) => r.url.host === 'search.openfoodfacts.org')!.url.searchParams.get('fields')!.split(',')).toContain('countries')
  })

  it('finds a product by its brand, and puts one named only with its brand after those that say what they are', async () => {
    const chobani = (product_name: string) => ({ product_name, brands: ['xx:chobani'], nutriments: { 'energy-kcal_100g': 60 } })
    fake = { off: { hits: [chobani('Chobani'), chobani('Greek Yogurt, Strawberry'), chobani('Chobani Flip'), { ...chobani('Skyr'), brands: ['xx:siggi-s'] }] } }
    expect((await search('chobani')).map((f) => f.name)).toEqual(['Chobani Flip', 'Greek Yogurt, Strawberry', 'Chobani', 'Skyr'])
    expect((await search('chobani greek yogurt'))[0].name).toBe('Greek Yogurt, Strawberry')
  })

  it('among equal matches, puts foods that say all their macros first, then a real serving before 100 g', async () => {
    const macros = { 'energy-kcal_100g': 257, proteins_100g: 12, carbohydrates_100g: 20, fat_100g: 15 }
    const bigMac = (brand: string, nutriments: object, serving_quantity?: number) => ({ product_name: 'Big Mac', brands: [`xx:${brand}`], nutriments, serving_quantity })
    fake = { off: { hits: [bigMac('no-fat', { ...macros, fat_100g: undefined }, 219), bigMac('per-100-g', macros), bigMac('whole', macros, 219)] } }
    expect((await search('big mac')).map((f) => [f.brand, f.serving, f.fat])).toEqual([['Whole', '219 g', 32.9], ['Per 100 G', '100 g', 15], ['No Fat', '219 g', 0]])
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
    ['bananas', 'Banana, raw', 'Banana bread'], // searched for as one, too
    ['egg', 'Egg, white, raw, fresh', 'Egg, white, dried'], // an everyday form
    ['chicken', 'Chicken, ground, raw', 'Chicken, meatless'],
    ['egg powder', 'Egg, whole, dried, powder', 'Egg, whole, raw'], // unless that's what was searched for
  ])('for “%s”, %s before %s', (query, better, worse) => {
    expect(compare(score(query, generic(better)), score(query, generic(worse)))).toBeGreaterThan(0)
  })

  it('for “chicken”, chicken before a brand with chicken in its name', () => {
    const strips = { name: 'Grilled chicken strips', brand: 'Tyson', generic: false }
    const tuna = { name: 'Tuna', brand: 'Chicken of the Sea', generic: false }
    expect(compare(score('chicken', strips), score('chicken', tuna))).toBeGreaterThan(0)
    expect(score('chicken of the sea tuna', tuna)[2]).toBe(2) // the brand and the name, exactly
  })

  it.each([
    ['chicken breast', 'Chicken, breast, roasted', 1],
    ['breast chicken', 'Chicken, breast, roasted', 1],
    ['chick', 'Chicken, breast, roasted', 1], // still typing
    ['chic breast', 'Chicken, breast, roasted', 0], // only the last word can be half typed
    ['chicken breast', 'Chicken thigh', 0],
    ['burgers', 'Burger, plain', 1], // a plural, for the thing itself
    ['chips', 'Chocolate chip cookie', 0], // not for what's made of it
  ])('“%s” has every word of %s: %i', (query, name, everyWord) => {
    expect(score(query, { name, generic: false })[0]).toBe(everyWord)
  })
})

// USDA and Open Food Facts are outside input (OFF is crowd-sourced): one odd food never hides the rest, and nothing
// odd shows as a number.
const kcal = (value: unknown, unitName = 'KCAL') => ({ nutrientNumber: '208', unitName, value })
const usdaFood = (description: unknown, over: object = {}) => ({ description, dataType: 'Branded', foodNutrients: [kcal(100)], ...over })
const offFood = (product_name: unknown, nutriments: object | null = { 'energy-kcal_100g': 100 }, over: object = {}) => ({ product_name, nutriments, ...over })

describe('odd answers', () => {

  it('one USDA food with fields of the wrong type leaves the others', async () => {
    fake = { usda: { foods: [
      usdaFood('Plain oats'),
      usdaFood(42), // a name that isn't text
      usdaFood('Oats, odd nutrients', { foodNutrients: 'none' }),
      usdaFood('Oats, text calories', { foodNutrients: [kcal('110')] }),
      usdaFood('Oats, negative calories', { foodNutrients: [kcal(-100)] }),
      usdaFood('Oats, calories in kJ only', { foodNutrients: [kcal(1500, 'kJ')] }),
      usdaFood('Oats, negative protein', { foodNutrients: [kcal(100), { nutrientNumber: '203', unitName: 'G', value: -4 }] }),
      usdaFood('Oats, odd serving', { servingSize: 'big', servingSizeUnit: 'g' }),
      usdaFood('Oats, impossible calories', { foodNutrients: [kcal(9000)] }),
      usdaFood('SALTED OATS', { servingSize: 10, servingSizeUnit: 'g', foodNutrients: [kcal(380), { nutrientNumber: '307', unitName: 'MG', value: 38_000 }] }), // sodium in mg runs high
      null,
    ] } }
    const foods = await search('oats')
    const named = (name: string) => foods.find((f) => f.name === name)!
    expect(foods.map((f) => f.name).sort()).toEqual(['Oats, negative protein', 'Oats, odd serving', 'Plain oats', 'Salted Oats'])
    expect(named('Salted Oats').sodium).toBe(3800)
    expect(named('Oats, negative protein').protein).toBe(0) // a negative amount is unknown, not taken off
    expect([named('Oats, odd serving').serving, named('Oats, odd serving').calories]).toEqual(['100 g', 100])
  })

  it('one Open Food Facts product with odd fields leaves the others', async () => {
    fake = { usda: 429, off: { hits: [
      offFood('Rolled oats', { 'energy-kcal_100g': 370, proteins_100g: 13 }, { brands: ['xx:quaker'] }),
      offFood(['Oats']), // a name that isn't text
      offFood('Oats &#99999999; flakes'), // an escape for no character
      offFood('Oats, text calories', { 'energy-kcal_100g': '370' }),
      offFood('Oats, kJ only', { 'energy-kj_100g': 1550, energy_100g: 1550 }),
      offFood('Oats, negative', { 'energy-kcal_100g': -370 }),
      offFood('Oats, impossible', { 'energy-kcal_100g': 37_000 }), // more than pure fat (900 kcal per 100 g)
      offFood('Oats, no nutriments', null),
    ] } }
    const foods = await search('oats')
    expect(foods.map((f) => f.name).sort()).toEqual(['Oats &#99999999; flakes', 'Rolled oats']) // the escape left as sent
    expect(foods.find((f) => f.name === 'Rolled oats')).toMatchObject({ brand: 'Quaker', calories: 370, protein: 13 })
  })

  it('a number too big for JSON (1e400 reads as Infinity) is unknown', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      new URL(url).host === 'api.nal.usda.gov'
        ? new Response('{"foods":[{"description":"Oats A","dataType":"Branded","foodNutrients":[{"nutrientNumber":"208","unitName":"KCAL","value":1e400}]},' +
            '{"description":"Oats B","dataType":"Branded","foodNutrients":[{"nutrientNumber":"208","unitName":"KCAL","value":380},{"nutrientNumber":"203","unitName":"G","value":1e400}]}]}')
        : new Response('{"hits":[{"product_name":"Oats C","nutriments":{"energy-kcal_100g":1e400}}]}'))
    expect((await search('oats')).map((f) => [f.name, f.calories, f.protein])).toEqual([['Oats B', 380, 0]])
  })

  // Regression: a serving of 1e400 (Infinity) passed `> 0`, and its calories came out Infinity.
  it('a serving size too big for JSON, or for one serving, stays per 100 g', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url)
      if (u.host !== 'api.nal.usda.gov') return new Response('{"hits":[{"product_name":"Oats C","nutriments":{"energy-kcal_100g":300},"serving_quantity":"1e400"},' +
        '{"product_name":"Oats D","nutriments":{"energy-kcal_100g":300},"serving_quantity":1e400},{"product_name":"Oats E","nutriments":{"energy-kcal_100g":300},"serving_quantity":1e300}]}')
      if (!u.pathname.endsWith('/search')) return new Response('[{"fdcId":2,"foodPortions":[{"amount":1,"gramWeight":1e400,"modifier":"cup","measureUnit":{"name":"undetermined"}}]}]')
      return new Response('{"foods":[{"description":"Oats A","dataType":"Branded","servingSize":1e400,"servingSizeUnit":"g","foodNutrients":[{"nutrientNumber":"208","unitName":"KCAL","value":380}]},' +
        '{"fdcId":2,"description":"Oats B","dataType":"SR Legacy","foodNutrients":[{"nutrientNumber":"208","unitName":"KCAL","value":380}]}]}')
    })
    const foods = await search('oats')
    expect(foods.map((f) => [f.name, f.serving, f.calories, f.grams]).sort()).toEqual([
      ['Oats A', '100 g', 380, 100], ['Oats B', '100 g', 380, 100], ['Oats C', '100 g', 300, 100], ['Oats D', '100 g', 300, 100], ['Oats E', '100 g', 300, 100],
    ])
    expect(foods.find((f) => f.name === 'Oats B')!.portions ?? []).toEqual([])
  })

  // Regression: a number where text goes threw, and that service's whole results were lost.
  it('one food with a number where text goes leaves the others', async () => {
    fake = {
      usda: { foods: [
        usdaFood('Plain oats'),
        usdaFood('Oats, unit 7', { servingSize: 40, servingSizeUnit: 7 }),
        usdaFood('Oats, household 5', { servingSize: 40, servingSizeUnit: 'g', householdServingFullText: 5 }),
        usdaFood('Oats, brand 9', { brandName: 9 }),
      ] },
      off: { hits: [
        offFood('Rolled oats'),
        offFood('Oats, serving 45', undefined, { serving_quantity: 45, serving_size: 45 }),
        offFood('Oats, countries 5', undefined, { countries_tags: 5 }),
        offFood('Oats, brands 7', undefined, { brands_tags: 7 }),
      ] },
    }
    const names = (await search('oats')).map((f) => f.name)
    expect(names).toEqual(expect.arrayContaining(['Plain oats', 'Rolled oats']))
  })

  it('reads a brand given as text, not a list of tags', async () => {
    fake = { usda: 429, off: { hits: [offFood('Peanut butter', undefined, { brands: 'Kirkland Signature, Costco' })] } }
    expect((await search('peanut butter'))[0].brand).toBe('Kirkland Signature')
  })

  it('a serving size that makes no sense stays per 100 g', async () => {
    fake = { usda: 429, off: { hits: [
      offFood('Granola A', undefined, { serving_quantity: 'abc', serving_size: 'a handful' }),
      offFood('Granola B', undefined, { serving_quantity: -30 }),
      offFood('Granola C', undefined, { serving_quantity: '45', serving_size: '1/2 cup (45 g)' }), // a number as text, as OFF sometimes sends
    ] } }
    const foods = await search('granola')
    expect(foods.map((f) => [f.name, f.serving, f.calories])).toEqual([['Granola C', '1/2 cup (45 g)', 45], ['Granola A', '100 g', 100], ['Granola B', '100 g', 100]])
  })

  it('USDA per 100 ml is shown in ml, and an unknown unit is per 100 g', async () => {
    fake = { usda: { foods: [
      usdaFood('ORANGE JUICE', { servingSize: 240, servingSizeUnit: 'MLT', foodNutrients: [kcal(45)] }),
      usdaFood('ORANGE SODA', { servingSize: 12, servingSizeUnit: 'OZ', foodNutrients: [kcal(50)] }),
    ] } }
    expect((await search('orange')).map((f) => [f.name, f.serving, f.calories])).toEqual([['Orange Juice', '240 ml', 108], ['Orange Soda', '100 g', 50]])
  })

  it('keeps one copy of the same food, from either service or twice from one', async () => {
    fake = {
      usda: { foods: [usdaFood('CHEERIOS', { brandOwner: 'General Mills' }), usdaFood('Cheerios', { brandOwner: 'GENERAL MILLS' })] },
      off: { hits: [offFood('Cheerios', undefined, { brands: ['General Mills'] }), offFood(' cheerios ', undefined, { brands: ['general-mills'] })] },
    }
    expect(await search('cheerios')).toHaveLength(1)
  })

  it('nothing found anywhere is an empty list, not an error', async () => {
    fake = { usda: { foods: [] }, off: { hits: [] } }
    expect(await search('zzzqqq')).toEqual([])
    fake = { usda: {}, off: {} } // no lists at all
    expect(await search('zzzqqq2')).toEqual([])
  })

  it('an answer that is not JSON counts as that service being down', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      new URL(url).host === 'api.nal.usda.gov' ? new Response('<html>Gateway Timeout</html>', { status: 200 }) : Response.json({ hits: [offFood('Rice cakes')] }))
    expect((await search('rice cakes')).map((f) => f.name)).toEqual(['Rice cakes'])
  })

  it('Open Food Facts failing leaves USDA’s foods', async () => {
    fake = { usda: { foods: [usdaFood('Brown rice')] }, off: 503 }
    expect((await search('brown rice')).map((f) => f.name)).toEqual(['Brown rice'])
  })

  it('a failed search is asked again next time, not kept', async () => {
    fake = { usda: 500, off: 500 }
    await expect(search('lentils')).rejects.toThrow('Online search needs the internet')
    fake = { usda: { foods: [usdaFood('Lentils')] }, off: { hits: [] } }
    const { searchFoods } = await import('./foodSearch') // the same module: what it kept is still there
    expect((await searchFoods('lentils')).map((f) => f.name)).toEqual(['Lentils'])
  })

  it('a search given up before either answers rejects with the abort, and sends no updates', async () => {
    vi.stubGlobal('fetch', (_: string, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))))
    const controller = new AbortController()
    const updates: FoodResult[][] = []
    const searching = (await import('./foodSearch')).searchFoods('chicken', controller.signal, (foods) => updates.push(foods))
    controller.abort(new DOMException('newer search', 'AbortError'))
    await expect(searching).rejects.toMatchObject({ name: 'AbortError' })
    expect(updates).toHaveLength(1) // the everyday foods' (none here), from before
  })

  it('gives up on a service after 6 s and shows the other’s foods', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      new URL(url).host === 'api.nal.usda.gov'
        ? new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
        : Promise.resolve(Response.json({ hits: [offFood('Hummus')] })))
    const searching = (await import('./foodSearch')).searchFoods('hummus')
    await vi.advanceTimersByTimeAsync(6000)
    expect((await searching).map((f) => f.name)).toEqual(['Hummus'])
    vi.useRealTimers()
  })
})

describe('the barcode input path', async () => {
  const { isBarcode } = await import('./foodSearch')

  it.each([
    ['04963406', true], // UPC-E
    ['012345678905', true], // UPC-A
    ['0689544083016', true], // EAN-13
    ['00012345678905', true], // GTIN-14
    ['1234567', false], // too short
    ['123456789012345', false], // too long
    ['0-12345-67890-5', false], // dashes
    ['01234567890a', false],
    ['https://example.com/12345678', false], // a QR code
    ['١٢٣٤٥٦٧٨', false], // digits, but not ASCII ones
    ['', false],
    ['12345678\n', false],
  ])('%j is a barcode: %s', (code, expected) => {
    expect(isBarcode(code)).toBe(expected)
  })

  it('a scanned code with spaces around it is still that barcode', async () => {
    fake = { off: { product: offFood('Total 0%') } }
    expect((await search('  0689544083016 \n')).map((f) => f.name)).toEqual(['Total 0%'])
    expect(requests.find((r) => r.url.host === 'world.openfoodfacts.org')?.url.pathname).toBe('/api/v2/product/0689544083016.json')
  })

  it.each([['1234567'], ['123456789012345'], ['https://example.com/x?a=1&b=2'], ['../../etc/passwd']])('%j is searched as words, never put in a product URL', async (code) => {
    await search(code)
    expect(requests.some((r) => r.url.host === 'world.openfoodfacts.org')).toBe(false)
    const usda = requests.find((r) => r.url.host === 'api.nal.usda.gov')
    if (usda) expect(JSON.parse(usda.body!).dataType).toContain('Foundation')
  })

  it('a barcode nobody has finds nothing, and a 404 from Open Food Facts is not an error', async () => {
    fake = { usda: { foods: [] }, off: 404 }
    expect(await search('99999999999999')).toEqual([])
  })

  it('a barcode search shows one food even when both services have it', async () => {
    fake = {
      usda: { foods: [{ description: 'FAGE TOTAL 0%', gtinUpc: '00689544083016', foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 54 }] }] },
      off: { product: offFood('Total 0% Milkfat') },
    }
    expect((await search('689544083016')).map((f) => f.name)).toEqual(['Fage Total 0%'])
  })
})
