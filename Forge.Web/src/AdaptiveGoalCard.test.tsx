// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { addDays, dayLabel } from './dates'
import { food, fullPhone, PROFILE, reopenApp, saved, setClock, settled, TODAY } from './seed.testutil'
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

it('goes to the goal your food and weight point to in steps, two weeks apart', async () => {
  // The same food and weight loss go on for two more weeks.
  const daily = Array.from({ length: 35 }, (_, i) => addDays(TODAY, i - 21))
  const weighIns = daily.map((date, i) => ({ date, weight: Math.round((182.1 - 0.1 * i) * 10) / 10 }))
  await openApp('/calories', { seed: saved({ profile: PROFILE, weighIns, foodLog: daily.map((date) => food(date, { date, calories: 1000, servings: 2 })) }) })
  expect(await screen.findByText(/eaten about 2,000 kcal a day and lost 0\.7 lb a week, so your maintenance is about 2,350\. For your goal, that means 1,850 kcal a day\. That's a big change, so Forge goes there in steps: 2,000 for now \(−200\), then another look in 2 weeks\.$/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Update to 2,000' }))

  // The day counts from the new goal at once.
  await waitFor(() => expect(goal()).toBe('2,000'))
  await waitFor(() => expect(card()).toBeNull())
  // The 200 kcal come off carbs (50 g); nothing else you set changes.
  expect(get('profile')).toEqual({ ...PROFILE, calorieGoal: 2000, carbsGoal: 170 })

  setClock(addDays(TODAY, 13))
  await reopenApp('/calories')
  await screen.findByText('kcal left')
  await settled()
  expect(card()).toBeNull()

  setClock(addDays(TODAY, 14))
  await reopenApp('/calories')
  expect(await screen.findByText(/For your goal, that means 1,850 kcal a day \(−150\)\.$/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Update to 1,850' }))
  await waitFor(() => expect(goal()).toBe('1,850'))
})

it('takes one step when a save that failed is tried again, not two', async () => {
  await open()
  const free = fullPhone('profile')
  fireEvent.click(await screen.findByRole('button', { name: 'Update to 2,000' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Couldn't save/)
  free()
  fireEvent.click(screen.getByRole('button', { name: 'Update to 2,000' }))
  await waitFor(() => expect(card()).toBeNull())
  expect(get('profile')).toEqual({ ...PROFILE, calorieGoal: 2000, carbsGoal: 170 })
})

describe('days that look half logged', () => {
  // Breakfast (600 kcal) every day, and dinner (1,400) on all but these three.
  const half = [4, 9, 15]
  const foodLog = daysBack.flatMap((n) => [
    food(`b${n}`, { date: addDays(TODAY, -n), calories: 600 }),
    ...(half.includes(n) ? [] : [food(`d${n}`, { date: addDays(TODAY, -n), meal: 'dinner', calories: 1400 })]),
  ])
  const counts = () => screen.queryAllByRole('button', { name: /^Count / }).map((button) => button.textContent)
  const label = (n: number) => `Count ${dayLabel(addDays(TODAY, -n), TODAY)} (600 kcal)`

  it("aren't counted, and each one can be after all", async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, weighIns: losing, foodLog }) })
    expect(await screen.findByText(/eaten about 2,000 kcal a day/)).toBeTruthy()
    expect(counts()).toEqual([label(15), label(9), label(4)])
    fireEvent.click(screen.getByRole('button', { name: label(9) }))
    // 18 days of 2,000 and one of 600, read out as it changes.
    expect(screen.getByText(/eaten about 1,926 kcal a day/).getAttribute('aria-live')).toBe('polite')
    expect(counts()).toEqual([label(15), label(4)])
  })

  it('says so when counting one means your goal is about right', async () => {
    await openApp('/calories', { seed: saved({ profile: { ...PROFILE, calorieGoal: 1770 }, weighIns: losing, foodLog }) })
    fireEvent.click(await screen.findByRole('button', { name: label(4) }))
    expect(screen.getByRole('status').textContent).toBe('Counted. Your goal is about right as it is.')
    expect(card()).toBeNull()
  })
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

it("isn't hidden for good by what an older Forge saved, the Monday of the week you tapped Not Now", async () => {
  await openApp('/calories', { seed: () => (localStorage.setItem('forge.adaptiveDismissed', '2026-12-14'), saved({ profile: PROFILE, weighIns: losing, foodLog })()) })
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
