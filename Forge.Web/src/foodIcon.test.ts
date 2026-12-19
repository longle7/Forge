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
  { name: 'Chocolate chip cookies', icon: '🍪' },
  { name: 'Chocolate cake', icon: '🍰' },
  { name: 'Almond milk', icon: '🥛' }, // not a nut
  { name: 'California roll', icon: '🍣' }, // not bread
  { name: 'Rice cakes', icon: '🍚' },
  { name: 'Mac and cheese', icon: '🍝' },
  { name: 'Dr Pepper', icon: '🥤' },
  { name: 'Baking soda', icon: '🍽️' },
  { name: 'Cherries', icon: '🍒' }, // y → ies
  { name: 'Gummy candies', icon: '🍫' },
  { name: 'Roast turkey', icon: '🍗' },
])('foodIcon($name) is $icon', ({ name, icon }) => {
  expect(foodIcon(name)).toBe(icon)
})
