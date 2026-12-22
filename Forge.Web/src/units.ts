import { readJson, write } from './cache'

// Pounds or kilograms, for lifting and body weights. Forge keeps every weight in pounds (the API, drafts, this phone);
// the unit only changes what you see and what you type.

export type Unit = 'lb' | 'kg'

// ponytail: kept on this phone only, like your equipment; move it to Profile if a second phone should follow it.
export const UNIT_KEY = 'forge.units'

/** Your unit, as you last set it in Settings; pounds until then. */
export const loadUnit = (): Unit => readJson<Unit>(UNIT_KEY) ?? 'lb'

export const saveUnit = (unit: Unit) => write(UNIT_KEY, JSON.stringify(unit))

const KG_PER_LB = 0.45359237

/** A weight in pounds, in your unit: kilograms to 0.1 kg, which also hides the rounding of a weight typed in kg. */
export const toDisplay = (lb: number, unit = loadUnit()) => (unit === 'kg' ? Math.round(lb * KG_PER_LB * 10) / 10 : lb)

/**
 * A weight typed in your unit, in pounds. Kilograms are rounded to 0.01 lb, as the API keeps a set's weight, so the
 * same kg saves the same every time (and a repeat isn't taken for a heavier PR); it still shows as the kg you typed.
 */
export const fromInput = (value: number, unit = loadUnit()) => (unit === 'kg' ? Math.round((value / KG_PER_LB) * 100) / 100 : value)

/** "lb" or "kg", after a number. */
export const unitLabel = (unit = loadUnit()) => unit

/** "pounds" or "kilograms", for screen readers and messages. */
export const unitName = (unit = loadUnit()) => (unit === 'kg' ? 'kilograms' : 'pounds')

/** The usual smallest jump in weight, in each unit: the smallest common plate on each side of the bar. */
export const LOAD_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 }

/** LOAD_STEP in your unit, in pounds. */
export const weightStep = (unit = loadUnit()) => fromInput(LOAD_STEP[unit], unit)

// A draft keeps a weight as text in pounds, so a field can be empty. Text that isn't a number is left as it is, for
// the draft's own check.
const convertText = (text: string, convert: (value: number) => number) => (text.trim() && Number.isFinite(Number(text)) ? String(convert(Number(text))) : text)

/** A number field's text with the keypad's decimal comma ("1,5" in comma regions) as a point, so it reads as 1.5. */
export const decimalText = (text: string) => text.replace(',', '.')

/** A draft's weight (pounds, as text) as text in your unit, for a field. */
export const toInputText = (lb: string, unit = loadUnit()) => (unit === 'lb' ? lb : convertText(lb, (value) => toDisplay(value, unit)))

/**
 * What you typed in a weight field, in your unit, as a draft's weight (pounds, as text). A decimal comma (the keypad's
 * in comma regions: "22,5") reads as a point; else the weight would save as 0. A comma before exactly three digits is
 * a thousands separator ("1,000" lb on the leg press), not 1 lb.
 */
export function fromInputText(text: string, unit = loadUnit()) {
  const typed = text.replace(/,(?=\d{3}(?!\d))/g, '').replace(',', '.')
  return unit === 'lb' ? typed : convertText(typed, (value) => fromInput(value, unit))
}
