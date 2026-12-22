// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { addDays } from './dates'
import { food, PROFILE, reopenApp, saved, setClock, settled, TODAY } from './seed.testutil'
import { get } from './store'
import { openApp } from './testUi'

// The 21 days before today at 2,000 kcal, losing 0.1 lb a day: maintenance is about 2,350, so losing a pound a week
// takes 1,850, not the 2,200 the goal says.
const daysBack = Array.from({ length: 21 }, (_, i) => i + 1)
const losing = daysBack.map((n) => ({ date: addDays(TODAY, -n), weight: Math.round((180 + 0.1 * n) * 10) / 10 }))
const foodLog = daysBack.map((n) => food(`f${n}`, { date: addDays(TODAY, -n), calories: 1000, servings: 2 }))
const open = (path = '/calories', weighIns = losing) => openApp(path, { seed: saved({ profile: PROFILE, weighIns, foodLog }) })
const card = () => screen.queryByText('Adjust your goal?')
const goal = () => screen.getByText('Goal').previousElementSibling?.textContent

it('suggests the goal your food and weight point to, and saves it when you take it', async () => {
  await open()
  expect(await screen.findByText(/eaten about 2,000 kcal a day and lost 0\.7 lb a week, so your maintenance is about 2,350\. For your goal, that means 1,850 kcal a day \(−350\)/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Update to 1,850' }))

  // The day counts from the new goal at once, and there's nothing left to suggest.
  await waitFor(() => expect(goal()).toBe('1,850'))
  expect(card()).toBeNull()
  // The 350 kcal come off carbs (87 g); nothing else you set changes.
  expect(get('profile')).toEqual({ ...PROFILE, calorieGoal: 1850, carbsGoal: 133 })

  await reopenApp('/calories')
  await screen.findByText('kcal left')
  await settled()
  expect(goal()).toBe('1,850')
  expect(card()).toBeNull()
})

it('stays dismissed all week, through a restart, then asks again', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: 'Not Now' }))
  expect(card()).toBeNull()
  expect(get('profile')).toEqual(PROFILE)

  setClock(addDays(TODAY, 2)) // Sunday, the week's last day
  await reopenApp('/calories')
  await screen.findByText('kcal left')
  await settled()
  expect(card()).toBeNull()

  setClock(addDays(TODAY, 3)) // Monday
  await reopenApp('/calories')
  expect(await screen.findByText('Adjust your goal?')).toBeTruthy()
})

it('shows on today only', async () => {
  await open()
  await screen.findByText('Adjust your goal?')
  fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
  await screen.findByText('Yesterday')
  expect(card()).toBeNull()
})

it('says a weight that hardly moved held steady, not "gained 0 lb"', async () => {
  const steady = daysBack.map((n) => ({ date: addDays(TODAY, -n), weight: n === 1 ? 180.1 : 180 }))
  await open('/calories', steady)
  expect(await screen.findByText(/2,000 kcal a day and held steady/)).toBeTruthy()
})

it('in kilograms, says a gain too small to show in kg held steady, not "gained 0 kg"', async () => {
  const creeping = daysBack.map((n) => ({ date: addDays(TODAY, -n), weight: Math.round((180 - 0.015 * n) * 100) / 100 })) // 0.1 lb a week
  await openApp('/calories', { seed: () => (localStorage.setItem('forge.units', '"kg"'), saved({ profile: PROFILE, weighIns: creeping, foodLog })()) })
  expect(await screen.findByText(/2,000 kcal a day and held steady/)).toBeTruthy()
})
