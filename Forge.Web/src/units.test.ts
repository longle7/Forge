import { expect, it } from 'vitest'
import { percentTable } from './maxes'
import { decimalText, fromInput, fromInputText, toDisplay, toInputText, weightStep } from './units'
import { platesPerSide } from './workouts'

// Every weight from 0.1 to 500 kg, a tenth at a time.
const tenths = Array.from({ length: 5000 }, (_, i) => (i + 1) / 10)

it('shows a weight typed in kg as the same kg, saved to 0.01 lb (a set) or 0.1 lb (a weigh-in)', () => {
  expect(tenths.filter((kg) => toDisplay(fromInput(kg, 'kg'), 'kg') !== kg)).toEqual([])
  expect(tenths.filter((kg) => toDisplay(Math.round(fromInput(kg, 'kg') * 10) / 10, 'kg') !== kg)).toEqual([])
})

it('converts between pounds and kilograms', () => {
  expect(fromInput(100, 'kg')).toBe(220.46)
  expect(toDisplay(225, 'kg')).toBe(102.1)
  expect(toDisplay(fromInput(102.1, 'kg'), 'kg')).toBe(102.1)
})

it('leaves pounds as they are', () => {
  expect(toDisplay(137.55, 'lb')).toBe(137.55)
  expect(fromInput(137.55, 'lb')).toBe(137.55)
  expect(toInputText('135', 'lb')).toBe('135')
  expect(fromInputText('22.', 'lb')).toBe('22.')
})

it.each([
  ['22,5', '22.5'], // a decimal comma
  ['22,', '22.'],
  ['1,000', '1000'], // a thousands separator, not 1 lb
  ['1,250.5', '1250.5'],
  ['1,234,567', '1234567'],
  ['0,125', '0.125'], // nobody writes 125 that way
  [',125', '.125'],
])('reads %j typed in pounds as %j', (typed, lb) => {
  expect(fromInputText(typed, 'lb')).toBe(lb)
})

it.each([
  ['1,5', '1.5'],
  ['0,125', '0.125'],
  ['1,125', '1.125'], // miles: the comma is a point before the digits after it are there to count
  ['12:30', '12:30'],
  ['22..5', '22.5'], // a slip: with two points it isn't a number, and saves as 0
  ['22,,5', '22.5'],
])('a field that shows decimalText turns %j, keyed in one character at a time, into %j', (keys, shown) => {
  expect([...keys].reduce((text, key) => decimalText(text + key), '')).toBe(shown)
})

it.each([
  ['100', '220.46', '100'],
  ['22.5', '49.6', '22.5'],
  ['', '', ''], // an empty field
  ['abc', 'abc', 'abc'], // left for the draft's own check
])('a draft weight typed as %j kg is kept as %j lb and shows as %j kg again', (typed, lb, shown) => {
  expect(fromInputText(typed, 'kg')).toBe(lb)
  expect(toInputText(fromInputText(typed, 'kg'), 'kg')).toBe(shown)
})

it('steps up 5 lb, or 2.5 kg', () => {
  expect(weightStep('lb')).toBe(5)
  expect(toDisplay(weightStep('kg'), 'kg')).toBe(2.5)
  expect(toDisplay(2 * weightStep('kg'), 'kg')).toBe(5)
})

it('loads kg plates on a 20 kg bar', () => {
  expect(platesPerSide(100, 'kg')).toEqual({ plates: [25, 15], loaded: 100 })
  expect(platesPerSide(142.5, 'kg')).toEqual({ plates: [25, 25, 10, 1.25], loaded: 142.5 })
  expect(platesPerSide(61, 'kg')).toEqual({ plates: [20], loaded: 60 }) // can't be exact
  expect(platesPerSide(20, 'kg')).toEqual({ plates: [], loaded: 20 })
})

it('rounds a percentage table to 2.5 kg, with kg plates', () => {
  const rows = percentTable(fromInput(100, 'kg'), 'kg')
  expect(rows[0]).toEqual({ percent: 95, weight: 95, plates: [25, 10, 2.5] })
  expect(rows[2]).toEqual({ percent: 85, weight: 85, plates: [25, 5, 2.5] })
  expect(rows.at(-1)).toEqual({ percent: 50, weight: 50, plates: [15] })
})
