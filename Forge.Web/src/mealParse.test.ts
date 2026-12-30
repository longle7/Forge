import { describe, expect, it } from 'vitest'
import type { FoodEntry } from './api'
import { matchEveryday } from './foodSearch'
import { parseMeal, searchedFor } from './mealParse'

const recent = (over: Partial<FoodEntry>): FoodEntry => ({
  id: 'f', date: '2026-12-13', meal: 'lunch', name: 'Big Mac', serving: '1 sandwich (219 g)', servings: 1, calories: 590, protein: 25, carbs: 46, fat: 34, source: 'voice', ...over,
})
// What each food came back as: how many, its name and serving.
const read = (text: string, foods: FoodEntry[] = []) => {
  const { confident, foods: found } = parseMeal(text, foods)
  return { confident, foods: found.map((f) => `${f.servings} × ${f.name} [${f.serving}]`) }
}

describe('parseMeal', () => {
  it('reads amounts, units and foods', () => {
    expect(read('2 eggs and a slice of toast')).toEqual({ confident: true, foods: ['2 × Egg [1 large (50 g)]', '1 × White bread [1 slice (29 g)]'] })
    expect(read('a cup of rice with chicken breast')).toEqual({
      confident: true,
      foods: ['1 × White rice [1 cup (158 g)]', '1 × Chicken breast, cooked [0.5 breast, bone and skin removed (86 g)]'],
    })
    expect(read('half an avocado')).toEqual({ confident: true, foods: ['0.5 × Avocado [1 avocado (201 g)]'] })
    expect(read('3 oz salmon')).toEqual({ confident: true, foods: ['3 × Salmon [1 oz (28.3 g)]'] })
    expect(read('150g chicken breast')).toEqual({ confident: true, foods: ['1 × Chicken breast, cooked [150 g]'] })
    expect(read('1 1/2 cups of rice')).toEqual({ confident: true, foods: ['1.5 × White rice [1 cup (158 g)]'] })
    expect(read('2 beers and 3 cheeseburgers')).toEqual({ confident: true, foods: ['2 × Beer [1 can (12 fl oz) (356 g)]', '3 × Cheeseburger [1 cheeseburger (165 g)]'] })
  })

  it('scales the nutrition to the portion said', () => {
    const [rice] = parseMeal('a cup of rice', []).foods
    expect(rice).toEqual({ name: 'White rice', serving: '1 cup (158 g)', servings: 1, calories: 205, protein: 4.3, carbs: 44.5, fat: 0.4, fiber: 0.6, sugar: 0.1, sodium: 2 })
    const [salmon] = parseMeal('3 oz salmon', []).foods
    expect(salmon.calories * salmon.servings!).toBeCloseTo(175, -1) // 3 oz of 0.5 fillet (178 g, ~367 kcal)
  })

  it('keeps a food with "and" in its name whole', () => {
    expect(read('mac and cheese')).toEqual({ confident: true, foods: ['1 × Macaroni and cheese [1 cup (230 g)]'] })
    expect(read('a coffee with half and half').foods).toEqual(['1 × Coffee [1 cup (237 g)]', '1 × Half and half [1 tbsp (15 g)]'])
  })

  it('counts things, not servings', () => {
    // A serving that's several of them.
    expect(read('10 crackers and 3 meatballs')).toEqual({ confident: true, foods: ['2 × Saltine crackers [5 crackers (14.9 g)]', '1 × Meatballs [3 pieces (56 g)]'] })
    // One that doesn't say how many it is ("1 cup", "1 oz", "0.5 breast") is left to Claude; without it, there's one to fix, not ten.
    for (const text of ['10 grapes', '20 almonds', '5 strawberries', '6 shrimp', '10 chips', '10 gummy bears', '2 hash browns', '10 raisins', '10 fries', 'a chicken breast', 'a grapefruit']) {
      expect(read(text), text).toEqual({ confident: false, foods: [expect.stringMatching(/^1 × /)] })
    }
    // One of something is one serving of it.
    for (const text of ['a coffee', 'a salad', '3 bacon', '2 cookies', 'an apple', 'chicken breast']) expect(read(text).confident, text).toBe(true)
    // Regression: these were two slices, two pieces of a roll, and three bars.
    for (const text of ['2 pizzas', 'two sushi rolls and a beer', '3 chocolates']) expect(read(text).confident, text).toBe(false)
    for (const text of ['2 slices of pizza', '2 pizza', '6 sushi', '2 granola bars', '2 chocolate bars', '6 meatballs']) expect(read(text).confident, text).toBe(true)
  })

  it('counts your own foods the same way', () => {
    const own = (text: string, name: string, serving: string) => read(text, [recent({ name, serving })])
    expect(own('2 cookies', 'Cookies', '3 cookies (34 g)')).toEqual({ confident: true, foods: ['0.67 × Cookies [3 cookies (34 g)]'] })
    expect(own('3 meatballs', 'Meatballs', '100 g')).toEqual({ confident: false, foods: ['1 × Meatballs [100 g]'] })
    expect(own('10 almonds', 'Almonds', '1 oz (28 g)').confident).toBe(false)
    expect(own('6 nuggets', 'Nuggets', '1 piece (18 g)')).toEqual({ confident: true, foods: ['6 × Nuggets [1 piece (18 g)]'] })
    expect(own('2 pizzas', 'Homemade pizza', '1 slice').confident).toBe(false)
    expect(own('2 homemade pizzas', 'Homemade pizza', '1 slice').confident).toBe(false)
    expect(own('10 crackers', 'Crackers', '1 pack (39 g)')).toEqual({ confident: false, foods: ['1 × Crackers [1 pack (39 g)]'] })
    expect(own('a pizza', 'Pizza', '2 slices').confident).toBe(false) // half of it would be one slice
    expect(own('2 slices of pizza', 'Pizza', '2 slices')).toEqual({ confident: true, foods: ['1 × Pizza [2 slices]'] })
    expect(own('a stew', 'Stew', 'bowl')).toEqual({ confident: true, foods: ['1 × Stew [bowl]'] })
  })

  it('takes a serving in ml or fl oz for one drink, not for 355 or 12 of them', () => {
    const coke = (text: string, serving: string) => read(text, [recent({ name: 'Coke', serving })])
    for (const serving of ['355 ml', '12 fl oz (355 ml)', '12 oza (355 ml)']) {
      expect(coke('a coke', serving)).toEqual({ confident: true, foods: [`1 × Coke [${serving}]`] })
      expect(coke('2 coke', serving)).toEqual({ confident: false, foods: [`1 × Coke [${serving}]`] }) // as "2 coffee" is for "1 cup"
    }
    expect(coke('2 coke', '1 can (355 ml)')).toEqual({ confident: true, foods: ['2 × Coke [1 can (355 ml)]'] })
  })

  it("doesn't take a name for an amount", () => {
    for (const text of ['four cheese pizza', 'cup noodles', '80/20 ground beef', '20 gram protein bar', 'a 20g protein bar', 'gram crackers']) expect(read(text).confident, text).toBe(false)
    const own = recent({ name: 'Cup Noodles', serving: '1 container (64 g)' })
    expect(read('cup noodles', [own])).toEqual({ confident: true, foods: ['1 × Cup Noodles [1 container (64 g)]'] })
  })

  it('of two brands, takes the one you had last', () => {
    const yogurt = (brand: string) => recent({ name: 'Greek yogurt', brand, serving: '1 container' })
    expect(parseMeal('a greek yogurt', [yogurt('FAGE'), yogurt('Chobani')])).toMatchObject({ confident: true, foods: [{ name: 'Greek yogurt', brand: 'FAGE' }] })
  })

  it('leaves a typo to Claude', () => {
    expect(read('2 egs and a bannana')).toEqual({ confident: false, foods: [] })
  })

  it('knows a restaurant food only from your own foods', () => {
    expect(read('a big mac and fries')).toEqual({ confident: false, foods: ['1 × French fries [1 medium serving (117 g)]'] })
    expect(read('a big mac and fries', [recent({})])).toEqual({ confident: true, foods: ['1 × Big Mac [1 sandwich (219 g)]', '1 × French fries [1 medium serving (117 g)]'] })
  })

  it("isn't sure of a food you logged in two servings, or a unit it has no portion for", () => {
    expect(read('big mac', [recent({}), recent({ serving: '2 sandwiches' })]).confident).toBe(false)
    expect(read('a bowl of oatmeal').confident).toBe(false)
  })

  it("isn't sure of a cup of something added with no amount (coffee with milk is a splash)", () => {
    expect(read('coffee with milk')).toEqual({ confident: false, foods: ['1 × Coffee [1 cup (237 g)]', '1 × 2% milk [1 cup (244 g)]'] })
    expect(read('coffee with a cup of milk').confident).toBe(true)
    expect(read('coffee and milk').confident).toBe(true)
  })

  it('never throws on odd input, and never takes an endless amount', () => {
    for (const text of ['1/0 eggs', '/', '%%%', 'and and with', '...', '0 eggs', '1e999 eggs', 'x'.repeat(5000)]) expect(() => parseMeal(text, [])).not.toThrow()
    expect(parseMeal('1/0 eggs', []).foods.every((f) => Number.isFinite(f.servings))).toBe(true)
  })

  it('finds nothing in nothing', () => {
    expect(read('')).toEqual({ confident: false, foods: [] })
    expect(read('  ,  and ')).toEqual({ confident: false, foods: [] })
  })

  it('leaves a rambling sentence to Claude', () => {
    expect(read("so I was running late this morning and grabbed something from the place near work, I think it was some kind of wrap").confident).toBe(false)
  })

  // Twenty ways people say a meal: these are what the phone works out for free (17 of 20); the rest go to Claude.
  it('handles most everyday meals on the phone', () => {
    const phrases = [
      '2 eggs and a slice of toast', 'a cup of rice with chicken breast', 'half an avocado', '3 oz salmon', 'a banana',
      'two scrambled eggs and a coffee', 'a bowl of oatmeal with blueberries', 'greek yogurt with granola and honey',
      'I had a turkey sandwich and an apple for lunch', 'a big mac and fries', '2 slices of pepperoni pizza and a coke',
      'a protein shake', 'chicken and rice', 'a cup of coffee with half and half', 'mac and cheese', 'a bagel with cream cheese',
      '150g chicken breast and 1 cup broccoli', 'a large latte', 'salad with ranch dressing', 'a handful of almonds',
    ]
    expect(phrases.filter((p) => !parseMeal(p, []).confident)).toEqual(['a bowl of oatmeal with blueberries', 'a big mac and fries', 'a handful of almonds'])
  })
})

it('a plural finds the everyday food itself, not what’s made of it', () => {
  const found = (q: string) => matchEveryday(q).map(({ food }) => food.name)
  expect(found('chips')).toEqual(['Potato chips', 'Tortilla chips'])
  expect(found('oats')).toEqual(['Oatmeal', 'Rolled oats, dry'])
  expect(found('burgers')).toEqual(['Hamburger'])
})

describe('searchedFor', () => {
  it('takes an amount off the front of an everyday food', () => {
    const searched = (q: string) => searchedFor(q).food
    expect(['2 eggs', '10 grapes', 'half an avocado', '2 slices of cheese', '100g chicken'].map(searched)).toEqual(['eggs', 'grapes', 'avocado', 'cheese', 'chicken'])
    // A number or an "a" that's part of the name, or of something it doesn't know, stays.
    for (const q of ['7 up', '3 musketeers', '100 grand', '2% milk', 'half and half', 'half baked', 'one bar', '12 grain bread', '0689544083016', 'eggs']) expect(searched(q)).toBe(q)
    // So does one in front of an everyday food that says which kind it is.
    for (const q of ['4 cheese pizza', 'Four-cheese pizza', '80/20 ground beef', '93 ground beef', '1 milk', 'cup noodles', '90 lean ground beef', '100 whole wheat bread']) expect(searched(q)).toBe(q)
    expect(['2 cheese pizza', '3 cheese sticks', '1/2 avocado', 'a cup of noodles', '40 chips'].map(searched)).toEqual(['cheese pizza', 'cheese sticks', 'avocado', 'noodles', 'chips'])
    // Regression: "medium cheddar" was searched for as cheddar, and an 80 g bar with 20 g of protein was a quarter of one.
    for (const q of ['medium cheddar', '20g protein bar', '30 g protein', '20 grams protein shake', 'gram crackers', 'cup cakes']) expect(searched(q)).toBe(q)
    expect(['large eggs', 'small fries', '2 medium bananas', '30g protein powder', 'ounce of cheddar', 'cup of rice'].map(searched)).toEqual(['eggs', 'fries', 'bananas', 'protein powder', 'cheddar', 'rice'])
  })

  it.each([
    ['2 eggs', '1 large (50 g)', 2],
    ['half an avocado', '1 avocado (201 g)', 0.5],
    ['1 1/2 avocados', '1 avocado (201 g)', 1.5],
    ['2 burgers', '1 hamburger (145 g)', 2],
    ['2 large bananas', '1 medium (118 g)', 2],
    ['2 slices of bread', '1 slice (29 g)', 2],
    ['3 cups of rice', '1 cup (158 g)', 3],
    ['10 crackers', '5 crackers (14.9 g)', 2], // a serving that's several
    ['2 meatballs', '3 pieces (56 g)', 0.67],
    ['10 grapes', '1 cup (151 g)', 1], // a serving that can't tell: one of it
    ['3 eggs', '100 g', 1],
    ['10 raisins', '1 small box (43 g)', 1],
    ['10 fries', '1 medium serving (117 g)', 1],
    ['20 chips', '1 bag (56 g)', 1],
    ['20 chips', '1 portion (28 g)', 1],
    ['10 crackers', '1 individual pack (23 g)', 1],
    ['12 crackers', '6 crackers (1 pack) (39 g)', 2],
    ['2 greek yogurt', '1 container (170 g)', 2], // one yogurt each
    ['a chicken breast', '0.5 breast (86 g)', 1],
    ['1 coke', '355 ml', 1], // how much one is, not how many
    ['2 coke', '12 fl oz (355 ml)', 1],
    ['2 coke', '12 oza (355 ml)', 1], // USDA's fluid ounces
    ['2 coke', '1 can (355 ml)', 2],
    ['10 crackers', '30 grm (30 g)', 1], // USDA's grams
    ['3 burgers', '4 ONZ (113 g)', 1], // and ounces, which Open Food Facts copies
    ['6 oz chicken', '4 ONZ (113 g)', 1.5],
    ['2 slices of tomato', '1 medium (123 g)', 1],
    ['100g eggs', '1 large (50 g)', 2], // a weight tells by the serving's
    ['6 oz chicken breast', '0.5 breast, bone and skin removed (86 g)', 1.98],
    ['200 g rice', '1 cup (158 g)', 1.27],
    ['6 oz chicken', '1 breast', 1], // which doesn't say what it weighs
    ['12 oz beer', '1 can (12 fl oz) (356 g)', 1], // fluid ounces
    ['8 oz milk', '1 cup (244 g)', 1],
    ['chicken breast', '0.5 breast (86 g)', 1], // no amount typed
  ])('“%s” is so many of “%s”: %s', (q, serving, servings) => {
    expect(searchedFor(q).servings(serving)).toBe(servings)
  })
})

// Property checks over many made-up sentences and garbled speech, from a fixed seed so every run sees the same ones.
describe('whatever was said', () => {
  const random = (seed: number) => () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31)
  const next = random(20261219)
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]
  const WORDS = [
    'a', 'an', 'two', 'half', 'a couple of', '1/2', '1.5', '3', '0', '1/0', '99999999', '1e9', '-2', '½',
    'cup', 'cups', 'slice', 'slices', 'tbsp', 'g', 'oz', '150g', 'bowl', 'large', 'of',
    'eggs', 'toast', 'rice', 'banana', 'chicken breast', 'coffee', 'milk', 'mac and cheese', 'half and half', 'big mac', 'salmon',
    'and', 'with', 'plus', '&', ',', '.', ';', 'for breakfast', 'i had', 'like', 'um', 'today', '!!!', '🍳', 'ñ', '\n',
  ]
  const sentence = () => Array.from({ length: Math.floor(next() * 12) }, () => pick(WORDS)).join(pick([' ', ' ', '', '  ']))
  const garbage = () => Array.from({ length: Math.floor(next() * 60) }, () => String.fromCharCode(32 + Math.floor(next() * 95))).join('')
  const recentFoods = [recent({}), recent({ name: 'Protein shake', serving: '1 scoop (30 g)' }), recent({ name: 'Toast', serving: '0 slices' }), recent({ name: '', serving: '' })]
  const real = (n: unknown) => n === null || (typeof n === 'number' && Number.isFinite(n) && n >= 0)

  it('never throws, and every food has a real, positive amount and real numbers', () => {
    for (let i = 0; i < 300; i++) {
      const text = i % 3 ? sentence() : garbage()
      const { foods } = parseMeal(text, recentFoods)
      for (const f of foods) {
        expect(Number.isFinite(f.servings) && f.servings! > 0, `${text} → ${f.servings}`).toBe(true)
        expect([f.calories, f.protein, f.carbs, f.fat, f.fiber, f.sugar, f.sodium].every(real), text).toBe(true)
      }
    }
  })

  it('is never confident about garbage', () => {
    for (let i = 0; i < 300; i++) {
      const text = garbage()
      expect(parseMeal(text, []).confident, text).toBe(false)
    }
  })

  it('a confident answer is a believable amount', () => {
    for (let i = 0; i < 300; i++) {
      const text = sentence()
      const read = parseMeal(text, recentFoods)
      if (read.confident) for (const f of read.foods) expect(f.servings! * f.calories, `${text}: ${f.servings} × ${f.name}`).toBeLessThan(20_000)
    }
  })

  it('leaves an amount no one eats to Claude', () => {
    expect(read('999999999999 eggs').confident).toBe(false)
    expect(read('5000 slices of toast').confident).toBe(false)
    expect(read('12 eggs')).toEqual({ confident: true, foods: ['12 × Egg [1 large (50 g)]'] })
    expect(read('500g chicken breast').confident).toBe(true)
  })

  it('never divides by a recent food’s zero serving', () => {
    const { foods } = parseMeal('2 slices of toast', [recent({ name: 'Toast', serving: '0 slices' })])
    expect(foods.every((f) => Number.isFinite(f.servings) && f.servings! > 0)).toBe(true)
  })
})
