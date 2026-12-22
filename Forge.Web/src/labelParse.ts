import type { ScannedFood } from './claude'

// Scan a Label on the phone, for free: the iPhone reads the label's text (Apple Vision, in plugins/barcode-scanner) and
// this turns US Nutrition Facts text into one serving's numbers. When it can't vouch for them, Claude reads the photo.

/** A run of text the phone read, with its box's left edge and middle, as fractions of the photo (y up from the bottom). */
export interface TextBox {
  text: string
  x: number
  y: number
  height: number
}

/**
 * The boxes as lines of text, top to bottom: Vision reads "Total Fat 8g" and its "10%" as separate boxes, so boxes
 * whose middles are within half a line of each other are one row, left to right.
 */
export function rows(boxes: TextBox[]): string[] {
  const lines: TextBox[][] = []
  for (const box of [...boxes].sort((a, b) => b.y - a.y)) {
    const row = lines.at(-1)
    if (row && Math.abs(row[0].y - box.y) < row[0].height / 2) row.push(box)
    else lines.push([box])
  }
  return lines.map((row) => row.sort((a, b) => a.x - b.x).map((box) => box.text).join(' '))
}

// Each nutrient's name as OCR reads it, and (`not`) what mustn't come just before it. Fat skips "Saturated Fat", "Trans
// Fat" and "Calories from Fat"; sugars skip "Added Sugars" and "Sugar Alcohol".
const NUTRIENTS: Record<Nutrient, { name: RegExp; not?: RegExp; unit: string }> = {
  calories: { name: /\bcalor[il1]es\b(?!\s*from)/, unit: '' },
  fat: { name: /\bfat\b/, not: /(?:sat\w*|trans|from|poly\w*|mono\w*)\.?\s*$/, unit: 'g' },
  carbs: { name: /\bcarb(?:ohydrates?|s|\.)?(?![a-z])/, unit: 'g' },
  fiber: { name: /\bfib(?:er|re)\b/, unit: 'g' },
  sugar: { name: /\bsugars?\b(?!\s*alcohol)/, not: /added\s*$/, unit: 'g' },
  protein: { name: /\bprote[il1]n\b/, unit: 'g' },
  sodium: { name: /\bsod[il1]um\b/, unit: 'mg' },
}
type Nutrient = 'calories' | 'fat' | 'carbs' | 'fiber' | 'sugar' | 'protein' | 'sodium'

// The matches of `pattern` where the text before doesn't end in `not` (anchored with $): what a negative lookbehind
// does. Safari parses lookbehinds only from iOS 16.4, and Forge runs on iOS 15, where one stops the page from loading
// (lookbehind.test.ts keeps them out).
function* matches(text: string, pattern: RegExp, not?: RegExp) {
  const re = new RegExp(pattern.source, 'g')
  for (let match; (match = re.exec(text)); ) {
    if (not?.test(text.slice(0, match.index))) re.lastIndex = match.index + 1 // as a lookbehind: try the next place
    else yield match
  }
}

// Where the label's footnote starts ("The % Daily Value tells you…", "2,000 calories a day…", "Calories per gram: Fat 9
// Carbohydrate 4 Protein 4"): its numbers aren't the food's.
const FOOTNOTE = /daily values? .*(?:tells|based)|calories a day|calorie diet|per gram/

// A number as OCR reads it (lowercased), with what follows it: "8g", "8 g", "160mg", "23o", "og" (o for 0), "lg" (l for
// 1), "8q", "0,5g", "10%". The whole number, never part of it: "360kcal" isn't 36.
// Not just after a letter or digit.
const AMOUNT = /([\dol]+(?:[.,][\do]+)?)(?![\dol])\s*(m[g9q]|g|q)?(?![a-z])\s*(%)?/
const AFTER_WORD = /[a-z\d]$/

// The first amount in `text` in `unit`, skipping percentages. g is often read as 9, so a unitless gram amount that
// ends in 9 (89 for 8g) is read as that: labels print a unit with every gram amount.
function amount(text: string, unit: string): number | undefined {
  for (const [, raw, read, percent] of matches(text, AMOUNT, AFTER_WORD)) {
    if (percent || (!/\d/.test(raw) && !read)) continue
    let digits = raw.replace(/o/g, '0').replace(/l/g, '1')
    let found = read ? (read[0] === 'm' ? 'mg' : 'g') : ''
    if (unit === 'g' && !found && /^\d\d+$/.test(digits) && digits.endsWith('9')) [digits, found] = [digits.slice(0, -1), 'g']
    if (found && found !== unit) return undefined // "Sodium Total Carbohydrate 30g": sodium's amount is missing
    // A comma before 3 digits is a thousands separator (1,200mg), otherwise a decimal point (0,5g).
    const n = Number(/,\d{3}$/.test(digits) ? digits.replace(',', '') : digits.replace(',', '.'))
    return Number.isFinite(n) ? n : undefined // 400 digits in a row are a misread, not Infinity
  }
}

/**
 * One serving's numbers from a Nutrition Facts label's lines of text, and whether they can be trusted as read: the
 * calories, protein, carbs and fat were all found and add up (4 kcal a gram of protein and carbs, 9 of fat). With two
 * columns (per serving, per container), the first is per serving. Undefined when there's no nutrition at all.
 */
export function parseLabel(lines: string[]): { food: ScannedFood; confident: boolean } | undefined {
  const tidy = lines.map((line) => line.replace(/\s+/g, ' ').trim())
  const lower = tidy.map((line) => line.toLowerCase())
  const end = lower.findIndex((line) => FOOTNOTE.test(line)) // before the % Daily Values go: the footnote starts with one
  // "Calories 110 % Daily Value*" (a Canadian label's row): its % is the heading's, not the calories'.
  const all = lower.map((line) => line.replace(/%\s*(?:daily value|valeur quotidienne)/g, ''))
  const label = end < 0 ? all : all.slice(0, end)

  const read = {} as Partial<Record<Nutrient, number>>
  for (const [nutrient, { name, not, unit }] of Object.entries(NUTRIENTS) as [Nutrient, (typeof NUTRIENTS)[Nutrient]][]) {
    const nameIn = (line: string) => matches(line, name, not).next().value
    const i = label.findIndex(nameIn)
    if (i < 0) continue
    // The amount is on the name's line, or (a big calorie number, or a row split in two) on the next one, when that line
    // is only numbers: "Total Fat 10%" over "Saturated Fat 1g" is a missed fat amount, not 1 g of fat.
    const found = nameIn(label[i])!
    const rest = label[i].slice(found.index + found[0].length)
    read[nutrient] = amount(rest, unit) ?? (label[i + 1] && !/[a-z]{3}/.test(label[i + 1]) ? amount(label[i + 1], unit) : undefined)
  }
  if (Object.values(read).every((n) => n === undefined)) return undefined

  const { calories, protein, carbs, fat } = read
  const confident =
    calories !== undefined && protein !== undefined && carbs !== undefined && fat !== undefined &&
    // Labels round calories to 5 or 10 and grams to 1, and fiber counts for less than 4 kcal: roughly is enough.
    Math.abs(4 * protein + 4 * carbs + 9 * fat - calories) <= Math.max(20, calories * 0.2)

  return {
    food: {
      name: '', // the label doesn't say; you can name it before logging
      serving: servingSize(tidy.slice(0, label.length)) || '1 serving',
      calories: calories ?? 0,
      protein: protein ?? 0,
      carbs: carbs ?? 0,
      fat: fat ?? 0,
      fiber: read.fiber ?? null,
      sugar: read.sugar ?? null,
      sodium: read.sodium ?? null,
    },
    confident,
  }
}

// "Serving size 2/3 cup (55g)" → "2/3 cup (55g)", on its line or the next; "(559)" is read back as "(55g)". A Canadian
// or EU label's "Per 1 cup (250 mL) / pour 1 tasse (250 mL)" → "1 cup (250 mL)".
function servingSize(label: string[]): string {
  const i = label.findIndex((line) => /serving s[il1]ze/i.test(line))
  if (i < 0) return label.map((line) => line.match(/^per\s+(\d[^/]*)/i)?.[1].trim()).find(Boolean) ?? ''
  const size = label[i].replace(/.*serving s[il1]ze\s*:?/i, '').trim() || label[i + 1] || ''
  return size.replace(/(\d)\s*[9q]\)/g, '$1g)').trim()
}
