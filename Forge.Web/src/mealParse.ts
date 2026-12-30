import type { FoodEntry, FoodPortion } from './api'
import type { ScannedFood } from './claude'
import { matchEveryday, score } from './foodSearch'
import everydayFoods from './commonFoods.json'
import { foodUnits, measuredFood } from './nutrition'

// Say a Meal on the phone, for free: "2 eggs and a slice of toast" is split into foods, each with its amount and unit,
// and matched to your recent foods, then the everyday foods. Only when every food is a clear match does it skip
// Claude; anything it can't vouch for goes to Claude, as Scan a Label does (labelParse.ts).

const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  half: 0.5, 'a half': 0.5, 'a couple': 2,
}
// "half an avocado", "a couple of eggs", "1/2", "1 1/2", "1.5", or a number word, then a space.
const AMOUNT = /^(a couple(?: of)?|a half|half(?: an?)?|(?:\d+ )?\d+\/\d+|\d+(?:\.\d+)?|[a-z]+)\s+/

const UNITS = new Set(['slice', 'cup', 'tbsp', 'tsp', 'g', 'oz', 'piece', 'bowl', 'can', 'bottle', 'scoop', 'glass', 'small', 'medium', 'large'])
const SPELLED: Record<string, string> = { tablespoon: 'tbsp', teaspoon: 'tsp', gram: 'g', grm: 'g', ounce: 'oz', onz: 'oz', ozz: 'oz' } // USDA writes "30 grm" and "4 onz"
const MEASURES = new Set<string | undefined>(['cup', 'tbsp', 'tsp', 'g', 'oz', 'ml']) // the rest count things
// How a drink's serving starts after its number: "355 ml", "12 fl oz", or "12 oza", USDA's fluid ounces.
const VOLUME = /^(?:mlt?|cl|dl|l|liters?|litres?|fl|fluid|oza)$/
const SIZES = new Set(['small', 'medium', 'large'])
const GRAMS_PER_OZ = 28.35
// More than anyone eats at once, in any unit (1,000 g is a kilo): left to Claude, or to you.
const MAX_AMOUNT = 1000

// Foods with a name that starts like an amount: "4 cheese pizza" isn't four pizzas, "cup noodles" a cup of noodles, nor a
// "20 g protein bar" 20 grams of one. But "3 cheese sticks" are three.
const NAMED = /^(?:(?:[3-6]|three|four|five|six) cheese .*[^s]|(?:cup|bowl|glass) (?:noodles?|cakes?)|[\d.]+ (?:g|grams?) protein(?! powder).*)$/

const JOINER = /\s(?:and|with|plus|&)\s/
const EVERYDAY_JOINED = everydayFoods.flatMap((f) => [f.food.name, ...f.aliases]).map((n) => n.toLowerCase()).filter((n) => JOINER.test(n))

// What people say around the food: "for breakfast I had like some", "this morning".
const BEFORE = /^(?:(?:for (?:breakfast|lunch|dinner)|i|i've|we|just|also|then|had|have|ate|got|some|about|around|like|maybe|probably)\s+)+/
const AFTER = /\s+(?:for (?:breakfast|lunch|dinner|a snack|snack)|today|this morning|tonight)$/

/** A unit as it was said or as a portion names it ("slices", "tablespoon", "ounces"), or undefined if it isn't one. */
function unitOf(word: string): string | undefined {
  for (const w of [word, word.replace(/s$/, ''), word.replace(/es$/, '')]) {
    const unit = SPELLED[w] ?? w
    if (UNITS.has(unit)) return unit
  }
}

// A portion's or serving's count and unit: "2 tbsp (36 g)" is 2 tbsp, "1 cup, diced" 1 cup. "355 ml" and "12 fl oz"
// are one drink, not 355 or 12 of anything.
function portionUnit(label: string): { count: number; unit?: string; bare: boolean } | undefined {
  const [, count, word, rest] = label.toLowerCase().match(/^(\d+(?:\.\d+)?)\s+([a-z]+)(.*)$/) ?? []
  if (!(Number(count) > 0)) return undefined // "0 slices" counts nothing
  return VOLUME.test(word) ? { count: 1, unit: 'ml', bare: false } : { count: Number(count), unit: unitOf(word), bare: rest === '' }
}

interface Said {
  amount: number
  unit?: string
  food: string
  counted: boolean // an amount or unit was said
}

/** "a slice of toast" as 1, slice, "toast". */
function said(part: string): Said {
  let text = part.toLowerCase().replace(/[^\p{L}\p{N}%/.'_& ]+/gu, ' ').replace(/(\d)(g|oz)\b/g, '$1 $2').replace(/\s+/g, ' ').trim()
  text = text.replace(BEFORE, '').replace(AFTER, '')
  if (NAMED.test(text)) return { amount: 1, food: text, counted: false }
  let amount = 1
  const number = text.match(AMOUNT)
  const value = number && amountOf(number[1])
  if (value) {
    amount = value
    text = text.slice(number[0].length)
  }
  const [first, ...rest] = text.split(' ')
  const word = rest.length ? unitOf(first) : undefined
  // A weight has a number, or "of" after it: "gram crackers" aren't a gram of crackers.
  const unit = value || rest[0] === 'of' || (word !== 'g' && word !== 'oz') ? word : undefined
  if (unit) text = rest.join(' ')
  return { amount, unit, food: text.replace(/^of\s+/, '').replace(/_/g, ' ').replace(/[.\s]+$/, ''), counted: !!value || !!unit }
}

function amountOf(word: string): number | undefined {
  const [, whole = 0, top, bottom] = word.match(/^(?:(\d+) )?(\d+)\/(\d+)$/) ?? []
  const part = Number(top) / Number(bottom)
  // "1/0" isn't an amount, nor are the "80/20" of ground beef and a million eggs.
  const value = bottom ? part <= 1 && Number(whole) + part : /^\d/.test(word) ? Number(word) : NUMBERS[word.replace(/ of$/, '').replace(/^half an?$/, 'half')]
  return value && value <= MAX_AMOUNT ? value : undefined
}

/**
 * How many of a serving an amount comes to: "2 eggs" is 2 of "1 large", "10 crackers" 2 of "5 crackers", "6 oz" 1.98 of
 * "0.5 breast (86 g)". Undefined when the serving can't tell: "10 grapes" isn't 10 cups.
 */
function servingsSaid({ amount, unit }: Said, serving: string): number | undefined {
  const portion = portionUnit(serving)
  // Not how many there are: "1 small box" of raisins, "1 bag" of chips, "1 medium serving" of fries, "2 slices" of a
  // pizza, or "0.5 breast" of chicken, which most people call one.
  const items = portion && !MEASURES.has(portion.unit) && !/^[^(]*\b(?:box|bags?|pack(?:age|et)?s?|pouch|portions?|serving|slices)\b/i.test(serving) && portion.count >= 1
  // Ounces of a cup or a can may be fluid ones, so those don't weigh it.
  const grams = unit === 'g' ? amount : unit === 'oz' && !/\bcup|fl oz/i.test(serving) ? amount * GRAMS_PER_OZ : 0
  const weight = Number(serving.match(/([\d.]+) ?g\)?$/)?.[1])
  const servings = portion && ((unit && portion.unit === unit) || ((!unit || SIZES.has(unit)) && items)) ? amount / portion.count : weight > 0 ? grams / weight : 0
  return Math.round(servings * 100) / 100 || servings || undefined
}

/**
 * `servingsSaid` for a food's own serving: one of it when that can't tell, which is sure only for "a coffee" or no amount.
 * Nor is it sure that "2 pizzas" are two slices, though "2 granola bars" are bars, and "6 nuggets" pieces of "Nuggets".
 */
function ownServings(part: Said, { name, serving }: Pick<FoodEntry, 'name' | 'serving'>): { servings: number; sure: boolean } {
  const servings = part.counted ? servingsSaid(part, serving) : 1
  const [, piece] = serving.toLowerCase().match(/^[\d.]+ (slice|piece|bar)\b/) ?? []
  const whole = piece && !part.unit && part.food.endsWith('s') && !part.food.includes(piece) && !/s$/i.test(name)
  return { servings: servings ?? 1, sure: !whole && (servings !== undefined || (part.amount === 1 && (portionUnit(serving)?.count ?? 1) === 1)) }
}

/**
 * A search with an amount in front ("2 eggs"): the food to look for, and how many of its serving that comes to
 * (`otherwise` when the serving can't tell, or there's no amount). Only for an everyday food, as a number can be part of
 * a name: "7 up" is searched as typed, and so is "93 ground beef", which is an everyday food with its number.
 */
export function searchedFor(q: string): { food: string; servings: (serving: string, otherwise?: number) => number } {
  const amount = said(q)
  const [best] = amount.counted && matchEveryday(q).length === 0 ? matchEveryday(amount.food) : []
  // A size alone is a kind, "medium cheddar", unless the food comes in sizes: "large eggs".
  const isKind = /^\s*(?:small|medium|large)\s/i.test(q) && !SIZES.has(portionUnit(best?.food.serving ?? '')?.unit ?? '')
  // With a unit it's surely an amount ("2 slices of cheese"); a bare number needs the food's whole name, and from 70 up it's
  // a percentage typed without its sign: "90 lean ground beef", "100 whole wheat bread".
  const isAmount = best && !isKind && (amount.unit || (best.best[2] === 2 && amount.amount < 70))
  return { food: isAmount ? amount.food : q, servings: (serving, otherwise = 1) => (isAmount && servingsSaid(amount, serving)) || otherwise }
}

const scanned = (f: ScannedFood & { servings: number }): ScannedFood => ({
  name: f.name,
  brand: f.brand ?? undefined,
  serving: f.serving,
  servings: f.servings,
  calories: Math.round(f.calories),
  protein: f.protein,
  carbs: f.carbs,
  fat: f.fat,
  fiber: f.fiber ?? null,
  sugar: f.sugar ?? null,
  sodium: f.sodium ?? null,
})

// One of your recent foods, named exactly ("egg" for "Eggs"), in the unit said or its own serving.
function fromRecent(part: Said, recent: FoodEntry[]): { food: ScannedFood; sure: boolean } | undefined {
  const [first, ...others] = recent.filter(
    (entry) => score(part.food, { name: entry.name, generic: true })[2] === 2 && (!part.unit || portionUnit(entry.serving)?.unit === part.unit),
  )
  if (!first) return undefined
  const { servings, sure } = ownServings(part, first)
  // The same food logged in two servings, with no unit to choose between them, is a close second. In one serving, others
  // are other brands: it's the one you had last.
  return { food: scanned({ ...first, servings }), sure: sure && others.every((entry) => entry.serving.toLowerCase() === first.serving.toLowerCase()) }
}

// The everyday food named, in the portion said: its own serving, else the one portion in that unit, else a plain one
// ("1 cup", not "1 cup, mashed" and "1 cup, sliced"). g or oz weigh it.
function fromEveryday(part: Said): { food: ScannedFood; sure: boolean } | undefined {
  const { amount, unit } = part
  const [best, second] = matchEveryday(part.food)
  if (!best) return undefined
  const clear = best.best[2] === 2 && second?.best[2] !== 2 // an exact name or alias, and no other
  const found = best.food
  if (!unit) {
    const { servings, sure } = ownServings(part, found)
    return { food: scanned(measuredFood(found, undefined, servings)), sure: clear && sure }
  }
  const units = foodUnits(found)
  const fits = units.filter((p) => portionUnit(p.label)?.unit === unit)
  const portion = fits[0]?.label === found.serving || fits.length === 1 ? fits[0] : fits.find((p) => portionUnit(p.label)!.bare)
  if (portion) {
    const { count } = portionUnit(portion.label)!
    const one: FoodPortion | undefined = count === 1 ? (portion.label === found.serving ? undefined : portion) : { label: `1 ${unit}`, grams: portion.grams / count }
    return { food: scanned(measuredFood(found, one, amount)), sure: clear }
  }
  if (unit === 'g' || unit === 'oz') return { food: scanned(measuredFood(found, { label: 'g', grams: 1 }, unit === 'oz' ? amount * GRAMS_PER_OZ : amount)), sure: clear }
  // A unit it has no portion for ("a bowl of rice"): its own serving, for you to fix.
  return { food: scanned(measuredFood(found, undefined, 1)), sure: false }
}

/**
 * The foods in what you said you ate, each per one serving with how many. `confident` only when every part of it is a
 * clear match to one food, in a portion it knows. Otherwise `foods` holds the best guesses for what did match.
 */
export function parseMeal(text: string, recent: FoodEntry[]): { foods: ScannedFood[]; confident: boolean } {
  // A food whose name has "and" or "with" in it ("mac and cheese", "half and half") stays one food: its spaces become _
  // until it's been split from the rest.
  let joined = text.toLowerCase().slice(0, 1000)
  const names = recent.map((f) => f.name.toLowerCase()).filter((n) => JOINER.test(n))
  for (const name of [...names, ...EVERYDAY_JOINED].sort((a, b) => b.length - a.length)) joined = joined.replaceAll(name, name.replace(/ /g, '_'))

  const pieces = joined.split(/([,;]|\.(?!\d)|\b(?:and|with|plus)\b)/) // with the joiners, at odd indexes
  const parts = pieces.flatMap((piece, i) => (i % 2 ? [] : [{ ...said(piece), added: pieces[i - 1] === 'with' }])).filter((p) => p.food)
  const found = parts.map((p) => fromRecent(p, recent) ?? fromEveryday(p))
  // Something added "with" no amount ("coffee with milk") is a splash or a spoonful, not a cup: a cup-sized serving
  // of it is left to Claude, or to you.
  const sure = (f: (typeof found)[number], i: number) => f?.sure && !(parts[i].added && !parts[i].counted && /\bcups?\b/.test(f.food.serving))
  return { foods: found.flatMap((f) => (f ? [f.food] : [])), confident: parts.length > 0 && found.every(sure) }
}
