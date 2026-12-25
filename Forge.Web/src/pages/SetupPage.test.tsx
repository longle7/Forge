// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Profile } from '../api'
import { expectNoBadNumbers, PROFILE, reopenApp, saved, setClock, TODAY } from '../seed.testutil'
import { get } from '../store'
import { openApp } from '../testUi'

const box = (name: string | RegExp) => screen.getByRole('textbox', { name }) as HTMLInputElement
const type = (name: string | RegExp, value: string) => fireEvent.change(box(name), { target: { value } })
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole('radio', { name }))
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const save = () => click('Save Goals')
const form = () => screen.findByRole('button', { name: 'Save Goals' }) // once your profile has loaded
const home = () => screen.findByRole('heading', { level: 1, name: 'Good afternoon' })

/** A man born in 1990 (36), 5'10", 180 lb, lightly active: 2,410 kcal to maintain, 1,910 to lose a pound a week. */
const LOSING: Profile = { ...PROFILE, calorieGoal: 1910, proteinGoal: 162, carbsGoal: 172, fatGoal: 64, goalWeight: null, fiberGoal: null, sugarLimit: null, sodiumLimit: null, restDayCalorieAdjust: 0, unlockAfterHabits: false }

describe('the first time', () => {
  it('works out your goals from your details, saves them, and starts your weight chart', async () => {
    await openApp('/')
    fireEvent.click(await screen.findByRole('link', { name: 'Get Started' }))
    await form()
    // Nothing to save until the details are in.
    expect(screen.queryByText('Your daily goal')).toBeNull()
    save()
    expect(screen.getByRole('alert').textContent).toBe('Fill in your details above to work out your goals.')
    expect(get('profile')).toBeNull()
    expectNoBadNumbers()

    type('Birth year', '1990')
    type('Height (ft)', '5')
    type('Height (in)', '10')
    type('Weight (lb)', '180')
    expect(screen.getByText('1,910')).toBeTruthy()
    expect(screen.getByText('Protein 162 g · Carbs 172 g · Fat 64 g')).toBeTruthy()
    expect(screen.getByText(/Maintenance is about 2,410 kcal a day\. Eating 500 kcal less loses about 1 lb a week\./)).toBeTruthy()
    save()

    await home()
    expect(get('profile')).toEqual(LOSING)
    expect(JSON.parse(localStorage.getItem('forge.data.profile')!)).toEqual(LOSING)
    expect(get('weighIns')).toEqual([{ date: TODAY, weight: 180 }])
    expect(await screen.findByText('0 of 1,910 kcal')).toBeTruthy()
    expect(screen.queryByText('Set up your goals')).toBeNull()
  })

  it('takes everything on the page into account', async () => {
    await openApp('/setup')
    await form()
    choose('Female')
    type('Birth year', '1990')
    type('Height (ft)', '5')
    type('Height (in)', '4')
    type('Weight (lb)', '150')
    choose(/^Very active/)
    choose('Gain')
    choose('0.5 lb/wk')
    choose('−200')
    type('Goal weight (lb, optional)', '155,5') // a decimal comma
    // 1,355 at rest × 1.725, and 250 more.
    expect(screen.getByText('2,590')).toBeTruthy()
    expect(screen.getByText('Rest days: 2,390 kcal')).toBeTruthy()
    click(/^Use suggested: fiber 36 g, sugar 65 g, sodium 2,300 mg/)
    save()
    await home()
    expect(get('profile')).toMatchObject({ sex: 'female', heightIn: 64, startWeight: 150, goalWeight: 155.5, activity: 'very-active', goal: 'gain', pace: 0.5, calorieGoal: 2590, restDayCalorieAdjust: -200, fiberGoal: 36, sugarLimit: 65, sodiumLimit: 2300 })
  })
})

describe('changing them later', () => {
  it('opens on what you saved, works the goals out again, and keeps the rest of your profile', async () => {
    const rules = { unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: true, unlockAfterHabits: true }
    const weighIns = [{ date: '2026-12-01', weight: 180 }]
    await openApp('/setup', { seed: saved({ profile: { ...LOSING, ...rules, goalWeight: 165, sodiumLimit: 2300 }, weighIns }) })
    await form()
    expect([box('Birth year'), box('Height (ft)'), box('Height (in)'), box('Weight (lb)'), box(/^Goal weight/), box('Sodium (mg)')].map((b) => b.value)).toEqual(['1990', '5', '10', '180', '165', '2300'])
    expect(screen.getByText('1,910')).toBeTruthy()

    choose('Maintain')
    expect(screen.getByText('2,410')).toBeTruthy()
    expect(screen.queryByRole('radio', { name: '1 lb/wk' })).toBeNull()
    type(/^Goal weight/, '')
    save()
    await home()
    expect(get('profile')).toEqual({ ...LOSING, ...rules, goal: 'maintain', pace: 0, calorieGoal: 2410, proteinGoal: 162, carbsGoal: 261, fatGoal: 80, sodiumLimit: 2300 })
    expect(get('weighIns')).toEqual(weighIns) // the weight here isn't a weigh-in
  })

  it('keeps numbers you adjusted by hand, until you go back to the calculated ones', async () => {
    await openApp('/setup', { seed: saved({ profile: LOSING }) })
    await form()
    click('Adjust the numbers')
    type('Calories (kcal)', '2,000')
    type('Protein (g)', '180')
    save()
    await home()
    expect(get('profile')).toEqual({ ...LOSING, calorieGoal: 2000, proteinGoal: 180 })

    await reopenApp('/setup')
    await form()
    expect([box('Calories (kcal)').value, box('Protein (g)').value, box('Carbs (g)').value]).toEqual(['2000', '180', '172'])
    type('Weight (lb)', '178') // your own numbers don't move with your details
    expect(box('Calories (kcal)').value).toBe('2000')
    click('Use the calculated numbers')
    expect(screen.getByText('1,900')).toBeTruthy()
    save()
    await home()
    expect(get('profile')).toMatchObject({ startWeight: 178, calorieGoal: 1900, proteinGoal: 160 })
  })
})

describe('a year later', () => {
  it("still works out goals you never adjusted, though you're a year older", async () => {
    setClock('2027-01-05')
    await openApp('/setup', { seed: saved({ profile: LOSING }) })
    await form()
    expect(screen.getByText('1,900')).toBeTruthy() // 1,910 at 36
    choose('Maintain')
    expect(screen.getByText('2,400')).toBeTruthy()
    save()
    await home()
    expect(get('profile')).toMatchObject({ goal: 'maintain', calorieGoal: 2400 })
  })

  it('keeps goals you adjusted by hand', async () => {
    setClock('2027-01-05')
    await openApp('/setup', { seed: saved({ profile: { ...LOSING, calorieGoal: 2000, proteinGoal: 180 } }) })
    await form()
    expect([box('Calories (kcal)').value, box('Protein (g)').value]).toEqual(['2000', '180'])
    choose('Maintain')
    save()
    await home()
    expect(get('profile')).toMatchObject({ goal: 'maintain', calorieGoal: 2000, proteinGoal: 180 })
  })
})

describe('in kilograms', () => {
  const inKg = (profile?: Profile) => () => {
    localStorage.setItem('forge.units', '"kg"')
    if (profile) saved({ profile })()
  }

  it('takes weights in kg, and shows the same kg again', async () => {
    await openApp('/setup', { seed: inKg() })
    await form()
    type('Birth year', '1990')
    type('Height (ft)', '5')
    type('Height (in)', '10')
    type('Weight (kg)', '81,6')
    type('Goal weight (kg, optional)', '75')
    expect(screen.getByText('1,910')).toBeTruthy()
    save()
    await home()
    expect(get('profile')).toMatchObject({ startWeight: 179.9, goalWeight: 165.4, calorieGoal: 1910 }) // kept in pounds
    expect(get('weighIns')).toEqual([{ date: TODAY, weight: 179.9 }])

    const before = get('profile')
    await reopenApp('/setup')
    await form()
    expect([box('Weight (kg)').value, box(/^Goal weight/).value]).toEqual(['81.6', '75'])
    save()
    await home()
    expect(get('profile')).toEqual(before) // saving it again changes nothing
  })

  it('refuses a weight out of range in kg, and says kilograms', async () => {
    await openApp('/setup', { seed: inKg(LOSING) })
    await form()
    type(/^Goal weight/, '20') // 44 lb
    save()
    expect(screen.getByRole('alert').textContent).toBe('Enter your goal weight in kilograms, or leave it empty.')
    expect(get('profile')).toEqual(LOSING)
  })
})

describe('values that are not valid', () => {
  const missing = 'Fill in your details above to work out your goals.'
  it.each([
    ['a birth year under 13 years ago', 'Birth year', '2020', missing],
    ['a birth year that is not one', 'Birth year', 'abcd', missing],
    ['a height over 8 feet', 'Height (ft)', '9', missing],
    ['no height', 'Height (ft)', '', missing],
    ['a weight under 50 lb', 'Weight (lb)', '18', missing],
    ['a weight over 1,000 lb', 'Weight (lb)', '1,800', missing],
    ['no weight', 'Weight (lb)', '', missing],
    ['a goal weight under 50 lb', /^Goal weight/, '16', 'Enter your goal weight in pounds, or leave it empty.'],
    ['a goal weight that is not a number', /^Goal weight/, 'thin', 'Enter your goal weight in pounds, or leave it empty.'],
    ['fiber out of range', 'Fiber (g)', '500', 'Fiber (g) goes from 1 to 150, or leave it empty.'],
    ['a sugar limit of 0', 'Sugar (g)', '0', 'Sugar (g) goes from 1 to 500, or leave it empty.'],
    ['sodium typed in grams', 'Sodium (mg)', '2.3', 'Sodium (mg) goes from 100 to 10,000, or leave it empty.'],
  ])('refuses %s', async (_, name, value, message) => {
    await openApp('/setup', { seed: saved({ profile: LOSING }) })
    await form()
    type(name, value)
    expectNoBadNumbers()
    save()
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(window.location.pathname).toBe('/setup')
    expect(get('profile')).toEqual(LOSING)
  })

  it.each([
    ['no calories', 'Calories (kcal)', '', 'Calories (kcal) goes from 800 to 8,000.'],
    ['calories with a digit too many', 'Calories (kcal)', '20000', 'Calories (kcal) goes from 800 to 8,000.'],
    ['protein with a digit too many', 'Protein (g)', '1600', 'Protein (g) goes from 0 to 600.'],
  ])('refuses a goal adjusted by hand to %s', async (_, name, value, message) => {
    await openApp('/setup', { seed: saved({ profile: LOSING }) })
    await form()
    click('Adjust the numbers')
    type(name, value)
    save()
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(get('profile')).toEqual(LOSING)
  })

  // Saved before Setup checked them: they don't lock you out, and it says which to fix.
  it('opens on adjusted goals saved out of range, and saves your other changes once that one is fixed', async () => {
    await openApp('/setup', { seed: saved({ profile: { ...LOSING, calorieGoal: 2000, proteinGoal: 1800 } }) })
    await form()
    type('Weight (lb)', '178')
    save()
    expect((await screen.findByRole('alert')).textContent).toBe('Protein (g) goes from 0 to 600.')
    expect(get('profile')).toMatchObject({ startWeight: 180, proteinGoal: 1800 })
    type('Protein (g)', '180')
    save()
    await home()
    expect(get('profile')).toMatchObject({ startWeight: 178, calorieGoal: 2000, proteinGoal: 180 })
  })

  it('takes a sodium limit typed with a comma, as it is written on the page', async () => {
    await openApp('/setup', { seed: saved({ profile: LOSING }) })
    await form()
    type('Sodium (mg)', '2,300')
    save()
    await waitFor(() => expect(get('profile')?.sodiumLimit).toBe(2300))
  })
})
