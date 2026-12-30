import { CapacitorHttp } from '@capacitor/core'
import { isNative, timeoutSignal, type FoodPortion, type FoodResult } from './api'
import everydayFoods from './commonFoods.json'

// Food search, straight from the phone: USDA FoodData Central (https://fdc.nal.usda.gov) and Open Food Facts
// (https://openfoodfacts.org) together, everyday foods first. No Forge server in between.

const MAX_RESULTS = 200

/** Shown when neither USDA nor Open Food Facts answered. Your foods and Quick Add need no connection. */
const OFFLINE_MESSAGE = 'Online search needs the internet. Your foods still show here, and Quick Add works offline.'

// A free key from https://fdc.nal.usda.gov/api-key-signup, set when the app is built (the USDA_API_KEY secret in
// testflight.yml and deploy.yml). Without one, USDA's shared DEMO_KEY, which is rate-limited: fine for development.
// ponytail: the key ships inside the app, so everyone shares its hourly limit (about 1,000 requests); a key of your own
// in Settings, or a small proxy, if that's ever hit.
const USDA_KEY = import.meta.env.VITE_USDA_API_KEY || 'DEMO_KEY'

// Someone is waiting on a search: 6 s, then it goes on without that service.
const SEARCH_TIMEOUT_MS = 6_000

// The most generic foods one request asks household portions for.
const MAX_PORTIONS = 25

/**
 * A food from search, with what ranking needs. `generic`: one of USDA's own foods rather than a branded product.
 * `fdcId`: its USDA food, so an everyday food's USDA copy can be left out. `partial`: it doesn't say its protein, carbs,
 * or fat, so that shows as 0.
 */
type Found = FoodResult & { generic: boolean; fdcId?: number; partial?: boolean }

/** A barcode, as a scanner reads one: 8 to 14 digits. */
export const isBarcode = (q: string) => /^\d{8,14}$/.test(q)

/**
 * Up to 200 foods, each per one serving: everyday foods that match first, then the best match first (see score). A
 * barcode (8 to 14 digits) finds its food. `onUpdate` gets the foods found so far, in that order: the everyday ones at
 * once, then again as each service answers. Resolves with them once both have answered (or failed); USDA's household
 * portions can come after that, as one more update (see withPortions). Rejects with OFFLINE_MESSAGE when neither
 * answered and no everyday food matches.
 */
export async function searchFoods(query: string, signal?: AbortSignal, onUpdate?: (foods: FoodResult[]) => void): Promise<FoodResult[]> {
  const q = query.trim()
  const everyday = isBarcode(q) ? [] : matchEveryday(q).map(({ food }) => food)
  // USDA's foods, then Open Food Facts'; null when that service couldn't answer.
  const answers: (Found[] | null)[] = []
  const results = () => merged(q, everyday, answers.flatMap((foods) => foods ?? []))
  const answered = (i: number) => (foods: Found[] | null) => {
    answers[i] = foods
    if (!signal?.aborted) onUpdate?.(results())
  }
  // Everyday foods need no network, so they show before either service answers.
  onUpdate?.(results())
  // Both at once; one that's down, slow, or rate-limited leaves the other's foods.
  await Promise.all([
    unlessDown(searchUsda(q, signal, answered(0)), signal).then(answered(0)),
    unlessDown(searchOpenFoodFacts(q, signal), signal).then(answered(1)),
  ])
  // A service can answer after a newer search took over (on the iPhone, Open Food Facts isn't stopped), so a search given
  // up rejects here.
  signal?.throwIfAborted()
  if (answers.every((foods) => foods === null) && everyday.length === 0) throw new Error(OFFLINE_MESSAGE)
  return results()
}

function merged(q: string, everyday: Found[], found: Found[]): FoodResult[] {
  // One product: USDA's if it has it, else Open Food Facts', so a scanned food still opens by itself.
  if (isBarcode(q)) return found.slice(0, 1).map(shown)

  // The same food twice keeps its better-ranked one (USDA's, if generic). Everyday foods go first, and USDA's copy of
  // one ("Bananas, raw" for "Banana") is left out.
  const everydayIds = new Set(everyday.map((food) => food.fdcId))
  const ranked = found.filter((food) => !everydayIds.has(food.fdcId)).sort((a, b) => compare(score(q, b), score(q, a)))
  const seen = new Set<string>()
  return [...everyday, ...ranked]
    .filter((food) => {
      const key = `${food.name.trim()}|${food.brand?.trim() ?? ''}`.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_RESULTS)
    .map(shown)
}

// What the page gets: a FoodResult, without what only ranking needed.
const shown = ({ generic: _generic, fdcId: _fdcId, partial: _partial, ...food }: Found): FoodResult => food

// A search's foods, or null when its service couldn't answer. A search given up for a newer one still rejects.
async function unlessDown(search: Promise<Found[]>, signal?: AbortSignal): Promise<Found[] | null> {
  try {
    return await search
  } catch (error) {
    if (signal?.aborted) throw error
    return null
  }
}

// The caller's signal (a newer search) or a timeout, whichever comes first: AbortSignal.any needs iOS 17.
function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = timeoutSignal(ms)
  if (!signal) return timeout
  const controller = new AbortController()
  for (const s of [signal, timeout]) s.addEventListener('abort', () => controller.abort(s.reason), { once: true })
  return controller.signal
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`${response.url} answered ${response.status}.`)
  return response.json()
}

// Ranking ----------------------------------------------------------------------------------------------------------

/**
 * How well a food matches a search, so foods from USDA and Open Food Facts can be put in one order. Higher is better,
 * compared in turn (see compare):
 * - the name, with its brand, holds every word searched for, in any order ("Chicken, breast, raw" holds "chicken
 *   breast"), the last one maybe still half typed ("chick"). "chips" is in "Kettle chip", not in "Chocolate chip cookie";
 * - a generic food (USDA's own) before a branded product, so "banana" is the fruit before banana-flavored things;
 * - the name, or the brand and name, is the search exactly, then starts with it (a plural counting as its word). Last,
 *   a product named only with its brand ("Chobani"), which doesn't say what it is;
 * - the search is the name's whole first part, USDA's way of naming the plain food: "Egg, whole, raw" before
 *   "Egg substitute, powder", "Bananas, raw" before "Banana peppers, raw";
 * - an everyday form before a stand-in or processed one, unless that's what was searched for: "Egg, white, raw"
 *   before "Egg, white, dried", "Chicken, ground, raw" before "Chicken, meatless";
 * - the searched words come sooner in the name: "Yogurt, Greek, plain" before "SMART SOUP, Greek Minestrone";
 * - fewer words besides those searched for;
 * - all of its protein, carbs, and fat known, then a real serving before "100 g".
 */
export function score(query: string, food: Pick<Found, 'name' | 'generic'> & Partial<Found>): number[] {
  const wanted = words(query)
  const name = words(food.name)
  const brand = words(food.brand ?? '')
  const both = [...brand, ...name]
  // What each part of the name is: the chips of "Potato chips", but the cookie of "Chocolate chip cookie, soft".
  const things = food.name.split(',').flatMap((part) => words(part).slice(-1))
  const everyWord = wanted.length > 0 && wanted.every((w, i) => both.includes(w) || things.some((thing) => alike(thing, w)) || (i === wanted.length - 1 && both.some((b) => b.startsWith(w))))
  const fit = (text: string[]) => (same(text, wanted) ? 2 : same(text.slice(0, wanted.length), wanted) ? 1 : 0)
  // The brand and name count together only for a search that goes past the brand, or "chicken" would find Chicken of the
  // Sea's tuna as soon as chicken.
  const match = brand.length > 0 && name.every((w) => brand.includes(w)) ? -1 : Math.max(fit(name), wanted.length > brand.length ? fit(both) : 0)
  const plainFood = same(words(food.name.split(',')[0]), wanted)
  const first = wanted.length === 0 ? -1 : name.findIndex((w) => alike(w, wanted[0]) || w.startsWith(wanted[0]))
  const everyday = !name.some((w) => UNUSUAL.has(w) && !wanted.includes(w))
  return [+everyWord, +food.generic, match, +plainFood, +everyday, first < 0 ? -Infinity : -first, -Math.max(0, name.length - wanted.length), +!food.partial, +(food.serving !== '100 g')]
}

/** Above 0 when score `a` is the better one, below 0 when `b` is. */
export function compare(a: number[], b: number[]): number {
  const i = a.findIndex((x, j) => x !== b[j])
  return i < 0 ? 0 : a[i] > b[i] ? 1 : -1
}

// ponytail: a fixed list; rank by how often you log foods first if it keeps missing.
const UNUSUAL = new Set(['dried', 'dehydrated', 'powder', 'powdered', 'meatless', 'imitation', 'substitute', 'babyfood', 'freeze'])

// The same word, a plural counting as its word: "banana" and "bananas".
const alike = (a: string, b: string) => a === b || [b + 's', b + 'es'].includes(a) || [a + 's', a + 'es'].includes(b)
const same = (words: string[], wanted: string[]) => words.length === wanted.length && words.every((w, i) => alike(w, wanted[i]))

/** The words of a name or search, lowercased, with punctuation dropped; an apostrophe inside a word stays ("jerry's"). */
const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}_]+(?:'[\p{L}\p{N}_]+)?/gu) ?? []

// Everyday foods ---------------------------------------------------------------------------------------------------

// Everyday foods ("Banana", "Egg", "2% milk"), each a USDA food with a household portion. commonFoods.json is
// generated from a hand-checked list (see tools/common-foods) and holds everything search needs, so these foods come
// up even when USDA is slow or down, or there's no connection. USDA data is public domain.
const EVERYDAY = everydayFoods.map(({ food, aliases, fdcId }) => ({
  food: { ...food, brand: null, verified: true, generic: true, fdcId } as Found,
  names: [food.name, ...aliases],
}))

/**
 * The everyday foods whose name or an alias holds every searched word, the last one maybe half typed (score's rule):
 * "banana bread" isn't "Banana". An exact name or alias first, then one starting with the search, then the rest. Each
 * comes with its best name's score, so Say a Meal can tell a clear match from a close second.
 */
export function matchEveryday(query: string): { food: Found; best: number[] }[] {
  return EVERYDAY.map(({ food, names }) => ({ food, best: names.map((name) => score(query, { name, generic: true })).reduce((a, b) => (compare(a, b) >= 0 ? a : b)) }))
    .filter(({ best }) => best[0] === 1) // every word
    .sort((a, b) => compare(b.best, a.best))
}

// USDA -------------------------------------------------------------------------------------------------------------

interface UsdaFood {
  fdcId?: number
  dataType?: string
  description?: string
  brandOwner?: string
  brandName?: string
  servingSize?: number
  servingSizeUnit?: string
  householdServingFullText?: string
  gtinUpc?: string
  foodNutrients?: { nutrientNumber?: string; unitName?: string; value?: number }[]
}

interface UsdaPortion {
  amount?: number
  gramWeight?: number
  modifier?: string
  portionDescription?: string
  measureUnit?: { name?: string }
  sequenceNumber?: number
}

// For as long as the app is open, so typing a search again, or going back to it, asks USDA nothing.
// ponytail: grows with every search until the app closes; fine for a session's searches.
const usdaSearches = new Map<string, UsdaFood[]>()
const usdaPortions = new Map<number, UsdaPortion[]>()

/**
 * Foods matching what someone typed: generic foods ("chicken breast", per 100 g), dishes as eaten from its survey
 * foods (FNDDS: "burrito with chicken", "pizza"), and branded products (per their label serving). For a barcode, the
 * packaged food with that barcode. In USDA's order: searchFoods ranks them with Open Food Facts'.
 */
async function searchUsda(q: string, signal: AbortSignal | undefined, withTheirPortions: (foods: Found[]) => void): Promise<Found[]> {
  let found: UsdaFood[]
  if (!isBarcode(q)) {
    // Every word must match, or "boneless wings" ranks winged bean leaves first; a search that then finds nothing (a
    // typo, an odd plural) asks again for any word.
    found = await cached(q.toLowerCase(), async () => {
      const types = ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded']
      const all = await usdaSearch(q, types, true, signal)
      return all.length > 0 ? all : usdaSearch(q, types, false, signal)
    })
    // Shown at once, per 100 g where portions haven't come yet; then again with them.
    withPortions(found, q, () => withTheirPortions(usdaResults(found)))
  } else {
    // USDA only matches a barcode written exactly as it stored it, which is 12, 13, or 14 digits with leading zeros,
    // so one search asks for every way of writing it, and only exact matches are kept.
    const codes = barcodeForms(q)
    found = await cached('barcode:' + q, async () =>
      (await usdaSearch([...codes].join(' OR '), ['Branded'], false, signal)).filter((food) => food.gtinUpc && codes.has(food.gtinUpc.replace(/^0+/, '').padStart(12, '0'))),
    )
  }
  return usdaResults(found)
}

// A food whose portions haven't come is per 100 g (see withPortions).
const usdaResults = (found: UsdaFood[]) =>
  found.map((food) => orSkip(() => usdaResult(food, food.fdcId === undefined ? undefined : usdaPortions.get(food.fdcId)))).filter((food) => food !== null)

// A failed search throws before anything is kept, so the next try asks USDA again.
async function cached(key: string, search: () => Promise<UsdaFood[]>): Promise<UsdaFood[]> {
  const found = usdaSearches.get(key) ?? (await search())
  usdaSearches.set(key, found)
  return found
}

// A POST with the search in its body: USDA's server sporadically turns away the same search sent as a GET with several
// data types in the query string ("400 Bad Request" from nginx). 50 foods, not the 200 USDA could send: each
// comes with all its nutrients, so 200 made a large, slow answer.
async function usdaSearch(query: string, dataType: string[], requireAllWords: boolean, signal?: AbortSignal): Promise<UsdaFood[]> {
  const response = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(USDA_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, pageSize: 50, dataType, requireAllWords }),
    signal: withTimeout(signal, SEARCH_TIMEOUT_MS),
  })
  return list((await json<{ foods?: UsdaFood[] }>(response))?.foods)
}

// What a service sent as a list of foods, without anything in it that isn't one.
const list = <T,>(found: T[] | undefined): T[] => (Array.isArray(found) ? found.filter((f) => typeof f === 'object' && f !== null) : [])

// A nutrient amount as sent: a number, not negative or Infinity; otherwise unknown. Calories per 100 g are also no more
// than pure fat's 900 allows.
const sane = (value: unknown) => (typeof value === 'number' && value >= 0 && Number.isFinite(value) ? value : null)
const saneCalories = (value: number | null) => (value !== null && value <= 1000 ? value : null)
// A serving's grams (or ml) as sent: more than none and no more than 10 kg (1e400 reads as Infinity); otherwise unknown.
const sizeOf = (value: unknown) => (typeof value === 'number' && value > 0 && value <= 10_000 ? value : null)

// One food a service sent in a shape that throws (a number where text goes) is left out, not all of that service's.
function orSkip<T>(read: () => T | null): T | null {
  try {
    return read()
  } catch {
    return null
  }
}

// The forms of a barcode USDA might have stored. A UPC-E (8 digits, from a small package like a soda can) is stored as
// the UPC-A it stands for, so that's added too.
function barcodeForms(code: string): Set<string> {
  const bare = [code.replace(/^0+/, '')]
  if (code.length === 8 && (code[0] === '0' || code[0] === '1')) bare.push(expandUpcE(code).replace(/^0+/, ''))
  return new Set(bare.flatMap((b) => [b.padStart(12, '0'), b.padStart(13, '0'), b.padStart(14, '0')]))
}

// UPC-E to UPC-A: the last of its six middle digits says where the zeros it squeezed out go.
function expandUpcE(e: string): string {
  const [system, d, check] = [e[0], e.slice(1, 7), e[7]]
  const middle =
    d[5] <= '2' ? `${d.slice(0, 2)}${d[5]}0000${d.slice(2, 5)}`
    : d[5] === '3' ? `${d.slice(0, 3)}00000${d.slice(3, 5)}`
    : d[5] === '4' ? `${d.slice(0, 4)}00000${d[4]}`
    : `${d.slice(0, 5)}0000${d[5]}`
  return `${system}${middle}${check}`
}

// Search answers don't carry a generic food's household portions, so one more request asks for them, each food's in
// USDA's order, and keeps them. It asks for the generic foods search will show first (see score), so those come with
// portions even when USDA's own order puts them lower. USDA can take 10 seconds or more on foods it hasn't been asked
// about lately, so the search doesn't wait: `then` runs once they've come. The request isn't stopped by a newer search,
// which then has them. If it fails, those foods stay per 100 g.
function withPortions(foods: UsdaFood[], query: string, then: () => void) {
  const ids = foods
    .filter((food) => food.dataType !== 'Branded' && food.fdcId !== undefined)
    .map((food) => ({ id: food.fdcId!, result: orSkip(() => usdaResult(food, undefined)) }))
    .filter((f) => f.result !== null)
    .sort((a, b) => compare(score(query, b.result!), score(query, a.result!)))
    .map((f) => f.id)
  const missing = [...new Set(ids)].slice(0, MAX_PORTIONS).filter((id) => !usdaPortions.has(id))
  if (missing.length > 0) void fetchPortions(missing).then(then)
}

async function fetchPortions(ids: number[]) {
  try {
    const url = `https://api.nal.usda.gov/fdc/v1/foods?api_key=${encodeURIComponent(USDA_KEY)}&fdcIds=${ids.join(',')}&nutrients=208`
    const details = await json<{ fdcId: number; foodPortions?: UsdaPortion[] }[]>(await fetch(url, { signal: timeoutSignal(SEARCH_TIMEOUT_MS * 3) }))
    for (const d of details) {
      // An empty list too, so a food with none isn't asked about again.
      const portions = (d.foodPortions ?? []).filter((p) => sizeOf(p.gramWeight) !== null && orSkip(() => portionLabel(p)) !== null)
      usdaPortions.set(d.fdcId, portions.sort((a, b) => (a.sequenceNumber ?? -1) - (b.sequenceNumber ?? -1)))
    }
  } catch {
    // Those foods stay per 100 g; a later search asks again.
  }
}

// "1 piece", "3 oz", "0.5 breast, bone removed"; a Foundation food's one portion is its label serving (RACC). A survey
// food's portion is named whole ("1 burrito", "1 cup"), with a USDA code ("10205") as its modifier, and its
// "Quantity not specified" is the amount people usually eat.
function portionLabel(p: UsdaPortion): string | null {
  if (p.modifier && /^\d+$/.test(p.modifier)) {
    const whole = p.portionDescription?.trim()
    return !whole ? null : whole === 'Quantity not specified' ? '1 serving' : withoutYieldNote(whole)
  }
  if (!((p.amount ?? 0) > 0)) return null
  const name = p.measureUnit?.name
  const unit = name === 'RACC' ? 'serving' : name === undefined || name === 'undetermined' ? (p.modifier ?? p.portionDescription) : name
  const named = unit === undefined ? '' : withoutYieldNote(unit)
  return named ? `${round(p.amount!, 2)} ${named}` : null
}

// "(yield from 1 lb ready-to-cook chicken)": how USDA measured it, not part of the portion's name.
const withoutYieldNote = (text: string) => text.replace(/\s*\(yield[^)]*\)/g, '').trim()

// USDA nutrient numbers: 208 energy (kcal), 957/958 energy by Atwater factors (kcal, Foundation foods often only have
// these), 203 protein, 205 carbohydrate, 204 fat, 291 fiber, 269 total sugars, 307 sodium (mg). Values are per 100 g
// (or 100 ml). A nutrient the food doesn't list stays null: unknown, not zero.
function usdaResult(food: UsdaFood, portions: UsdaPortion[] | undefined): Found | null {
  const nutrient = (...numbers: string[]) =>
    numbers.map((n) => sane(list(food.foodNutrients).find((x) => x.nutrientNumber === n && String(x.unitName).toUpperCase() !== 'KJ')?.value)).find((v) => v !== null) ?? null

  const calories = saneCalories(nutrient('208', '957', '958'))
  if (calories === null || typeof food.description !== 'string' || !food.description.trim()) return null // nothing to log without calories

  // Branded products have a label serving (e.g. 170 g, "3/4 cup"), generic foods their first household portion (e.g.
  // "1 piece", 29 g); a food with neither is per 100 g.
  const portion = portions?.[0]
  const servingUnit = food.servingSizeUnit?.toUpperCase()
  const [labelSize, unit, household] = portion
    ? [portion.gramWeight, 'g', portionLabel(portion)]
    : [food.servingSize, servingUnit === 'G' || servingUnit === 'GRM' ? 'g' : servingUnit === 'ML' || servingUnit === 'MLT' ? 'ml' : null, food.householdServingFullText]
  const size = unit ? sizeOf(labelSize) : null
  const perServing = size === null ? 1 : size / 100
  const amount = size === null ? '100 g' : `${round(size, 1)} ${unit}`
  const per = (n: number | null, digits: number) => (n === null ? null : round(n * perServing, digits))
  const [protein, carbs, fat] = ['203', '205', '204'].map((n) => per(nutrient(n), 1))

  return {
    name: tidy(food.description)!,
    brand: tidy(food.brandName ?? food.brandOwner),
    serving: size !== null && household?.trim() ? `${householdServing(household)} (${amount})` : amount,
    calories: round(calories * perServing, 0),
    protein: protein ?? 0,
    carbs: carbs ?? 0,
    fat: fat ?? 0,
    fiber: per(nutrient('291'), 1),
    sugar: per(nutrient('269'), 1),
    sodium: per(nutrient('307'), 0),
    generic: food.dataType !== 'Branded',
    verified: ['Foundation', 'SR Legacy', 'Survey (FNDDS)'].includes(food.dataType ?? ''),
    grams: size ?? 100,
    portions: portions?.map((p): FoodPortion => ({ label: portionLabel(p)!, grams: p.gramWeight! })),
    fdcId: food.fdcId,
    partial: [protein, carbs, fat].includes(null),
  }
}

// A label's serving as typed into USDA ("3 ONZ", "4 PIECES | ABOUT"): "3 oz", "4 pieces".
function householdServing(text: string): string {
  const serving = text.split('|')[0].trim()
  return (serving === serving.toUpperCase() ? serving.toLowerCase() : serving).replace(/\bonz\b/gi, 'oz')
}

/** Branded names come in capitals ("GREEK YOGURT"); show them like the rest ("Greek Yogurt"). Blank is null. */
export const tidy = (text: string | undefined | null) => (!text?.trim() ? null : text === text.toUpperCase() ? titleCase(text.trim()) : text.trim())

// Each word capitalized, the rest lowercase; an apostrophe doesn't start a word ("Jerry's").
const titleCase = (text: string) => text.toLowerCase().replace(/(^|[^\p{L}\p{N}'])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits

// Open Food Facts ---------------------------------------------------------------------------------------------------

// A crowd-sourced database of packaged foods with many products and barcodes USDA doesn't have. Per the label serving
// (else 100 g). It needs no key. Names are searched on search.openfoodfacts.org: the classic /cgi/search.pl turns away
// callers who aren't signed in.
// ponytail: OFF allows about 10 searches a minute; the page's 250 ms debounce and offSearches keep one person well
// under that. If it starts to bite, search OFF only once typing stops for 800 ms.

const OFF_FIELDS = 'product_name,serving_size,serving_quantity,serving_quantity_unit,nutriments'

interface OffProduct {
  product_name?: string
  brands?: string[]
  brands_tags?: string[]
  serving_size?: string
  serving_quantity?: number | string
  serving_quantity_unit?: string
  nutriments?: Record<string, unknown>
  countries?: string[]
}

// For as long as the app is open, like usdaSearches.
const offSearches = new Map<string, Found[]>()

const inUS = (product: OffProduct) => Array.isArray(product.countries) && product.countries.includes('en:united-states')

async function searchOpenFoodFacts(q: string, signal?: AbortSignal): Promise<Found[]> {
  const key = q.toLowerCase()
  const known = offSearches.get(key)
  if (known) return known
  const products = isBarcode(q) ? await offProduct(q, signal) : await offSearch(q, signal)
  // Products sold in the US first, otherwise in OFF's order, so US shoppers see their brands among its many European
  // ones. searchFoods ranks them by name, and keeps this order among equal matches.
  const found = products
    .sort((a, b) => +inUS(b) - +inUS(a))
    .map((product) => orSkip(() => offResult(product)))
    .filter((food) => food !== null)
  offSearches.set(key, found)
  return found
}

// Only the words are sent: the search reads punctuation as query syntax, so "coca-cola" would fail. It gives brands and
// countries as tags ("xx:kirkland", "en:united-states").
async function offSearch(q: string, signal?: AbortSignal): Promise<OffProduct[]> {
  const terms = words(q).join(' ')
  if (!terms) return [] // an empty search would list any products at all
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(terms)}&page_size=50&fields=${OFF_FIELDS},brands,countries`
  return list((await offGet<{ hits?: OffProduct[] }>(url, signal))?.hits)
}

// OFF finds a barcode however it's written (UPC-A, its 13-digit form, UPC-E). Its brands come as text here, so the tags
// are asked for instead, as a search gives them.
async function offProduct(code: string, signal?: AbortSignal): Promise<OffProduct[]> {
  const found = await offGet<{ product?: OffProduct }>(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS},brands_tags`, signal)
  return list([found?.product as OffProduct])
}

// A GET to Open Food Facts; undefined when it has no such product (404). search.openfoodfacts.org answers
// cross-origin requests only from http(s) pages, not the iPhone app's capacitor://localhost, so on the iPhone it's
// asked natively, where CORS doesn't apply; that also lets Forge name itself, as OFF asks apps to.
async function offGet<T>(url: string, signal?: AbortSignal): Promise<T | undefined> {
  if (isNative) {
    const response = await CapacitorHttp.get({ url, headers: { 'User-Agent': 'Forge/1.0' }, connectTimeout: SEARCH_TIMEOUT_MS, readTimeout: SEARCH_TIMEOUT_MS })
    if (response.status === 404) return undefined
    if (response.status >= 400) throw new Error(`${url} answered ${response.status}.`)
    return response.data
  }
  const response = await fetch(url, { signal: withTimeout(signal, SEARCH_TIMEOUT_MS) })
  return response.status === 404 ? undefined : json<T>(response)
}

// Nutriments are per 100 g (or 100 ml), and a serving is serving_quantity of those, so one serving is
// value × quantity / 100: OFF works out its own *_serving values the same way. Sodium comes in g.
function offResult(product: OffProduct): Found | null {
  const per100 = (name: string) => sane(product.nutriments?.[`${name}_100g`])
  const calories = saneCalories(per100('energy-kcal'))
  if (calories === null || typeof product.product_name !== 'string' || !product.product_name.trim()) return null // nothing to log without calories

  const size = sizeOf(Number(product.serving_quantity))
  const perServing = size === null ? 1 : size / 100
  const per = (n: number | null, digits: number, scale = 1) => (n === null ? null : round(n * scale * perServing, digits))
  const [protein, carbs, fat] = ['proteins', 'carbohydrates', 'fat'].map((name) => per(per100(name), 1))
  // "1 cup (240 ml)" as the label says it; a bare "56.00000000000001g" tidied to "56 g". Open Food Facts sends some
  // text HTML-escaped ("7&quot; long"), so it's decoded here and in the name.
  const serving =
    size === null ? '100 g'
    : product.serving_size?.includes('(') ? decodeHtml(product.serving_size.trim())
    : `${round(size, 1)} ${product.serving_quantity_unit === 'ml' ? 'ml' : 'g'}`

  return {
    name: tidy(decodeHtml(product.product_name))!,
    brand: offBrand(product.brands ?? product.brands_tags),
    serving,
    calories: round(calories * perServing, 0),
    protein: protein ?? 0,
    carbs: carbs ?? 0,
    fat: fat ?? 0,
    fiber: per(per100('fiber'), 1),
    sugar: per(per100('sugars'), 1),
    sodium: per(per100('sodium'), 0, 1000),
    generic: false,
    verified: false,
    grams: size ?? 100,
    partial: [protein, carbs, fat].includes(null),
  }
}

// The first brand tag, readable: "xx:butcher-s-speciality" is "Butcher S Speciality"; "Coke" stays as typed.
function offBrand(tags: string[] | string | undefined): string | null {
  // A product's brands can come as text ("Kirkland Signature, Costco"): its first.
  const first = typeof tags === 'string' ? tags.split(',')[0] : tags?.[0]
  const brand = typeof first === 'string' ? first.split(':').at(-1)?.trim() : undefined
  return !brand || brand !== brand.toLowerCase() ? tidy(brand) : titleCase(brand.replace(/-/g, ' '))
}

// The HTML escapes Open Food Facts' text comes with: &quot; &amp; &#39; and the like.
const ENTITIES: Record<string, string> = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
const decodeHtml = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) =>
    code[0] !== '#' ? (ENTITIES[code.toLowerCase()] ?? entity)
    : codePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))) ?? entity,
  )
// The character, or undefined for a number that names none (String.fromCodePoint would throw).
const codePoint = (n: number) => (n <= 0x10ffff ? String.fromCodePoint(n) : undefined)
