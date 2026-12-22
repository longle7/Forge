import { describe, expect, it } from 'vitest'
import { parseLabel, rows } from './labelParse'

// Lines of text as Apple Vision reads real Nutrition Facts labels, one row a line.
const CLEAN = `Nutrition Facts
8 servings per container
Serving size 2/3 cup (55g)
Amount per serving
Calories 230
% Daily Value*
Total Fat 8g 10%
Saturated Fat 1g 5%
Trans Fat 0g
Cholesterol 0mg 0%
Sodium 160mg 7%
Total Carbohydrate 37g 13%
Dietary Fiber 4g 14%
Total Sugars 12g
Includes 10g Added Sugars 20%
Protein 3g
Vitamin D 2mcg 10%
Calcium 260mg 20%
* The % Daily Value (DV) tells you how much a nutrient in a serving of food contributes to a daily diet.
2,000 calories a day is used for general nutrition advice.`

const lines = (text: string) => text.split('\n')

describe('parseLabel', () => {
  it('reads a clean label', () => {
    expect(parseLabel(lines(CLEAN))).toEqual({
      food: { name: '', serving: '2/3 cup (55g)', calories: 230, protein: 3, carbs: 37, fat: 8, fiber: 4, sugar: 12, sodium: 160 },
      confident: true,
    })
  })

  it('reads through OCR noise: O for 0, 9 and q for g, l for 1, the calories on their own line', () => {
    const noisy = `Nutrition Facts
Serving size 1 bar (409)
Calories
19O
Total Fat 89 10%
Sat. Fat 3g 15%
Trans Fat Og
Sodium 95m9 4%
Total Carbohydrate 23q 8%
Dietary Fiber lg 4%
Total Sugars 13 g
Incl. 12g Added Sugars 24%
Protein 2g`
    expect(parseLabel(lines(noisy))).toEqual({
      food: { name: '', serving: '1 bar (40g)', calories: 190, protein: 2, carbs: 23, fat: 8, fiber: 1, sugar: 13, sodium: 95 },
      confident: true,
    })
  })

  it('takes per serving from a dual-column label', () => {
    const dual = `Nutrition Facts
2 servings per container
Serving size 1 cup (140g)
Per serving Per container
Calories 140 280
%DV* %DV*
Total Fat 5g 6% 10g 13%
Saturated Fat 1.5g 8% 3g 15%
Sodium 1,200mg 52% 2,400mg 104%
Total Carb. 18g 7% 36g 13%
Dietary Fiber 0,5g 2% 1g 4%
Total Sugars 2g 4g
Protein 6g 12g`
    const read = parseLabel(lines(dual))
    expect(read?.food).toMatchObject({ serving: '1 cup (140g)', calories: 140, fat: 5, sodium: 1200, carbs: 18, fiber: 0.5, sugar: 2, protein: 6 })
    expect(read?.confident).toBe(true)
  })

  it("doesn't read the footnote's numbers (Calories per gram: Fat 9 Carbohydrate 4 Protein 4)", () => {
    const old = `Nutrition Facts
Serving Size 1 cup (228g)
Calories 250 Calories from Fat 110
Total Fat 12g 18%
Total Carbohydrate 31g 10%
Percent Daily Values are based on a 2,000 calorie diet.
Calories per gram: Fat 9 Carbohydrate 4 Protein 4`
    const read = parseLabel(lines(old))
    expect(read?.food).toMatchObject({ calories: 250, fat: 12, carbs: 31, protein: 0 })
    expect(read?.confident).toBe(false) // no protein read
  })

  // Regression: with "% Daily Value" taken out before looking, a footnote wrapped so that "calories a day" is split
  // wasn't found, and what's below it (the ingredients) was read as the label.
  it('stops at a wrapped footnote, before the ingredients', () => {
    const wrapped = `Serving size 1 cup (40g)
Calories 150
Total Fat 2g 3%
Total Carbohydrate 29g 11%
Protein 4g
* The % Daily Value (DV) tells you how much a nutrient in
a serving of food contributes to a daily diet. 2,000 calories
a day is used for general nutrition advice.
Ingredients: whole grain oats, sugar, 2 percent or less of salt`
    expect(parseLabel(lines(wrapped))?.food).toMatchObject({ calories: 150, fat: 2, carbs: 29, protein: 4, sugar: null })
  })

  it("doesn't take the next row's amount when a gram amount is missed", () => {
    // Fat's grams weren't read; Saturated Fat's 1 g isn't the fat, and 4×4 + 4×15 + 9×1 = 85 would pass for 90.
    const bar = ['Calories 90', 'Total Fat 10%', 'Saturated Fat 1g 5%', 'Total Carbohydrate 15g 5%', 'Protein 4g']
    expect(parseLabel(bar)).toMatchObject({ food: { fat: 0 }, confident: false })
  })

  it('is confident about a zero-calorie label (diet soda)', () => {
    const soda = ['Serving size 1 can (355mL)', 'Calories 0', 'Total Fat 0g 0%', 'Sodium 40mg 2%', 'Total Carbohydrate 0g 0%', 'Total Sugars 0g', 'Protein 0g']
    expect(parseLabel(soda)).toMatchObject({ food: { calories: 0, fat: 0, carbs: 0, protein: 0, sodium: 40, serving: '1 can (355mL)' }, confident: true })
  })

  it("isn't confident when the numbers don't add up", () => {
    // 4×3 + 4×37 + 9×8 = 232, not 730: a misread digit.
    expect(parseLabel(lines(CLEAN.replace('Calories 230', 'Calories 730')))?.confident).toBe(false)
  })

  it('finds nothing in a photo that isn\'t a label', () => {
    const receipt = `TRADER JOE'S
ORGANIC BANANAS 0.99
CARBONATED WATER 1.29
SUBTOTAL 2.28
VISA 2.28
THANK YOU FOR SHOPPING`
    expect(parseLabel(lines(receipt))).toBeUndefined()
    expect(parseLabel([])).toBeUndefined()
  })

  it("isn't confident with only some of a label", () => {
    const read = parseLabel(['Protein 20g', 'Some text'])
    expect(read).toEqual({ food: expect.objectContaining({ protein: 20, calories: 0, serving: '1 serving' }), confident: false })
  })
})

describe('rows', () => {
  it('joins boxes on one line, left to right, top to bottom', () => {
    expect(
      rows([
        { text: '10%', x: 0.8, y: 0.5, height: 0.03 },
        { text: 'Calories 230', x: 0.1, y: 0.6, height: 0.04 },
        { text: 'Total Fat 8g', x: 0.1, y: 0.51, height: 0.03 },
      ]),
    ).toEqual(['Calories 230', 'Total Fat 8g 10%'])
  })
})

// More real labels, as Vision reads them, that aren't US Nutrition Facts.
describe('labels from elsewhere', () => {
  it('reads a Canadian bilingual label, its calories on the % Daily Value row', () => {
    const canadian = `Nutrition Facts
Valeur nutritive
Per 1 cup (250 mL) / pour 1 tasse (250 mL)
Calories 110 % Daily Value*
% valeur quotidienne*
Fat / Lipides 0 g 0 %
Saturated / saturés 0 g 0 %
+ Trans / trans 0 g
Carbohydrate / Glucides 26 g
Fibre / Fibres 0 g 0 %
Sugars / Sucres 22 g 22 %
Protein / Protéines 2 g
Cholesterol / Cholestérol 0 mg
Sodium 0 mg 0 %
Potassium 450 mg 10 %
*5% or less is a little, 15% or more is a lot
*5 % ou moins c'est peu, 15 % ou plus c'est beaucoup`
    expect(parseLabel(lines(canadian))).toEqual({
      food: { name: '', serving: '1 cup (250 mL)', calories: 110, protein: 2, carbs: 26, fat: 0, fiber: 0, sugar: 22, sodium: 0 },
      confident: true,
    })
  })

  it('reads a Canadian label with the French name first', () => {
    const french = ['Valeur nutritive / Nutrition Facts', 'pour 2 biscuits (25 g) / Per 2 cookies (25 g)', 'Calories 120', 'Lipides / Fat 5 g 7 %',
      'Glucides / Carbohydrate 17 g', 'Sucres / Sugars 8 g 8 %', 'Protéines / Protein 2 g', 'Sodium 90 mg 4 %']
    expect(parseLabel(french)).toMatchObject({ food: { calories: 120, fat: 5, carbs: 17, sugar: 8, protein: 2, sodium: 90 }, confident: true })
  })

  it('is never confident about a per-100 g EU label: its energy is in kJ and kcal, not calories', () => {
    const eu = `Nutrition information
Typical values per 100g per 30g serving
Energy 1580kJ 474kJ
375kcal 113kcal
Fat 6.0g 1.8g
of which saturates 1.2g 0.4g
Carbohydrate 66g 20g
of which sugars 22g 6.6g
Fibre 7.5g 2.3g
Protein 10g 3.0g
Salt 0.5g 0.15g`
    expect(parseLabel(lines(eu))?.confident).toBe(false)
  })

  it('reads 360kcal as no calorie amount, not as 36', () => {
    const read = parseLabel(['Per 100 g', 'Calories 360kcal', 'Fat 10g', 'Carbohydrate 50g', 'Protein 10g'])
    expect(read).toMatchObject({ food: { calories: 0, serving: '100 g' }, confident: false })
  })

  it('takes no endless amount from a long run of digits', () => {
    const read = parseLabel(['Calories ' + '9'.repeat(400), 'Total Fat 8g', 'Total Carbohydrate 37g', 'Protein 3g'])
    expect(read?.food.calories).toBe(0)
    expect(read?.confident).toBe(false)
  })
})

// Property checks over many made-up and garbled inputs, from a fixed seed so every run sees the same ones.
describe('whatever the phone reads', () => {
  const random = (seed: number) => () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31)
  const next = random(20261219)
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]
  const CHARS = [...'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789%.,:/()*-+|lIoO9q\t']
  const garbage = () => Array.from({ length: 1 + Math.floor(next() * 12) }, () => Array.from({ length: Math.floor(next() * 40) }, () => pick(CHARS)).join(''))
  // A real label with OCR slips: characters swapped for look-alikes, dropped, or doubled, and rows dropped.
  const LOOK_ALIKE: Record<string, string> = { '0': 'O', '1': 'l', g: '9', '5': 'S', '8': 'B', ' ': '', l: '1', o: '0', i: 'l' }
  const garbled = (text: string) =>
    lines(text)
      .filter(() => next() > 0.1)
      .map((line) => [...line].map((c) => { const r = next(); return r < 0.05 ? (LOOK_ALIKE[c] ?? c) : r < 0.07 ? '' : r < 0.09 ? c + c : c }).join(''))
  const finite = (food: Record<string, unknown>) =>
    ['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium'].every((k) => food[k] === null || (typeof food[k] === 'number' && Number.isFinite(food[k]) && (food[k] as number) >= 0))

  it('never throws, never comes back confident from garbage, and keeps every amount a real one', () => {
    for (let i = 0; i < 2000; i++) {
      const text = garbage()
      const read = parseLabel(text)
      expect(read?.confident ?? false, text.join('\n')).toBe(false)
      if (read) expect(finite(read.food as never), text.join('\n')).toBe(true)
    }
  })

  it('on a garbled real label, a confident answer adds up (4/4/9) and is the label’s', () => {
    const truth = { calories: 230, protein: 3, carbs: 37, fat: 8 }
    let confident = 0
    for (let i = 0; i < 2000; i++) {
      const text = garbled(CLEAN)
      const read = parseLabel(text)
      if (read) expect(finite(read.food as never), text.join('\n')).toBe(true)
      if (!read?.confident) continue
      confident++
      const { calories, protein, carbs, fat } = read.food
      expect(Math.abs(4 * protein + 4 * carbs + 9 * fat - calories), text.join('\n')).toBeLessThanOrEqual(Math.max(20, calories * 0.2))
      expect({ calories, protein, carbs, fat }, text.join('\n')).toEqual(truth)
    }
    expect(confident).toBeGreaterThan(100) // most slips still read
  })

  it('never throws on odd boxes', () => {
    const box = () => ({ text: pick(['', 'Calories', '230', '8g', '%']), x: pick([0, 0.5, 1, Number.NaN, -1]), y: pick([0, 0.5, 1, Number.NaN]), height: pick([0, 0.02, Number.NaN, -0.1]) })
    for (let i = 0; i < 500; i++) expect(() => parseLabel(rows(Array.from({ length: Math.floor(next() * 30) }, box)))).not.toThrow()
  })
})
