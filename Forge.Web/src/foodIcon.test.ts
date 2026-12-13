import { expect, it } from 'vitest'
import { foodIcon } from './foodIcon'

it.each([
  { name: 'Banana', icon: '🍌' },
  { name: 'Peanut butter', icon: '🥜' }, // not butter
  { name: 'Scrambled eggs', icon: '🥚' },
  { name: 'Chicken burrito', icon: '🌯' }, // the dish, not what's in it
  { name: 'Mashed potatoes', icon: '🥔' },
  { name: 'Grilled eggplant', icon: '🍽️' }, // whole words only: no egg in it
  { name: 'Quinoa', icon: '🍽️' },
])('foodIcon($name) is $icon', ({ name, icon }) => {
  expect(foodIcon(name)).toBe(icon)
})
