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
