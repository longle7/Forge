import { describe, expect, it } from 'vitest'
import type { FoodEntry } from './api'
import { parseMeal } from './mealParse'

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
