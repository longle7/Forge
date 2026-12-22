// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { expectNoBadNumbers, food, planned, PROFILE, reopenApp, saved, TODAY, workout, YESTERDAY } from '../seed.testutil'
import { get } from '../store'
import { openApp } from '../testUi'

const button = (name: string | RegExp) => screen.getByRole('button', { name })
/** The number over a label in the sum under the ring: Goal − Food + Exercise. */
const part = (label: string) => screen.getByText(label, { selector: 'p' }).previousElementSibling?.textContent
const heading = (name: string) => screen.findByRole('heading', { name })
/** A macro's "96 / 167 g". */
const macro = (label: string) => screen.getByText(label, { selector: 'span' }).nextElementSibling?.textContent

const chicken = food('chicken', { meal: 'lunch', name: 'Chicken breast', serving: '100 g', servings: 2, calories: 165, protein: 31, carbs: 0, fat: 3.6 })

describe('changing what you logged', () => {
  it("edits an entry's servings and meal in place, and the day adds up again", async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog: [chicken, food('oats')] }) })
    fireEvent.click(await screen.findByRole('button', { name: /Chicken breast.*330 kcal/ }))
    const sheet = screen.getByRole('dialog', { name: 'Edit Food' })
    expect((within(sheet).getByRole('textbox', { name: 'Servings' }) as HTMLInputElement).value).toBe('2')
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Servings' }), { target: { value: '1.5' } })
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Dinner' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))

    expect(await heading('Dinner · 248 kcal')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Lunch' })).toBeTruthy() // empty again
    expect(part('Food')).toBe('548')
    // The same entry, changed: not a second one, and still first.
    expect(get('foodLog')).toEqual([{ ...chicken, servings: 1.5, meal: 'dinner' }, food('oats')])
    expect(JSON.parse(localStorage.getItem('forge.data.foodLog')!)).toEqual(get('foodLog'))
  })

  it('deletes only the entry opened, for good', async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog: [food('oats'), food('again'), chicken] }) })
    fireEvent.click((await screen.findAllByRole('button', { name: /Oats/ }))[1])
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit Food' })).getByRole('button', { name: 'Delete' }))
    expect(await heading('Breakfast · 300 kcal')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(get('foodLog').map((f) => f.id)).toEqual(['oats', 'chicken'])

    await reopenApp('/calories')
    expect(await screen.findAllByRole('button', { name: /Oats/ })).toHaveLength(1)
  })

  it('changes nothing on Cancel, or while the servings are not a number', async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog: [food('oats')] }) })
    fireEvent.click(await screen.findByRole('button', { name: /Oats/ }))
    const sheet = screen.getByRole('dialog', { name: 'Edit Food' })
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Servings' }), { target: { value: '' } })
    expect((within(sheet).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expectNoBadNumbers()
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Servings' }), { target: { value: '9' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Breakfast · 300 kcal' })).toBeTruthy()
    expect(get('foodLog')).toEqual([food('oats')])
  })
})

describe('copying from the day before', () => {
  const before = [food('oats', { date: YESTERDAY }), { ...chicken, date: YESTERDAY }]

  it('copies one meal, as new entries: the day before keeps its own', async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog: before }) })
    fireEvent.click(await screen.findByRole('button', { name: /Copy lunch from yesterday.*330 kcal/ }))
    expect(await heading('Lunch · 330 kcal')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Copy all of/ })).toBeNull() // no longer an empty day
    const [oats, original, copy] = get('foodLog')
    expect([oats, original]).toEqual(before)
    expect(copy).toEqual({ ...chicken, id: expect.any(String), date: TODAY })
    expect(copy.id).not.toBe(original.id)
  })

  it('copies the whole day once', async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog: before }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Copy all of yesterday · 630 kcal' }))
    expect(await heading('Lunch · 330 kcal')).toBeTruthy()
    expect(part('Food')).toBe('630')
    expect(get('foodLog').map((f) => [f.date, f.name])).toEqual([[YESTERDAY, 'Oats'], [YESTERDAY, 'Chicken breast'], [TODAY, 'Oats'], [TODAY, 'Chicken breast']])
  })
})

describe('the day', () => {
  it('totals its food, and says what is left of the goal', async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog: [food('oats'), chicken, food('old', { date: YESTERDAY, calories: 999 })] }) })
    expect(await screen.findByText('1,570')).toBeTruthy()
    expect(screen.getByText('kcal left')).toBeTruthy()
    expect([part('Goal'), part('Food'), part('Exercise')]).toEqual(['2,200', '630', '0'])
    expect([macro('Protein'), macro('Carbs'), macro('Fat')]).toEqual(['72 / 160 g', '54 / 220 g', '12 / 70 g'])
    expect(screen.getByRole('img', { name: 'Eaten 29%' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Breakfast · 300 kcal' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Lunch · 330 kcal' })).toBeTruthy()
  })

  it('says how far over you are, and which limits', async () => {
    const profile = { ...PROFILE, fiberGoal: 30, sodiumLimit: 2300 }
    await openApp('/calories', { seed: saved({ profile, foodLog: [food('pizza', { calories: 2500, fiber: 6, sodium: 4000 }), food('oats')] }) })
    expect(await screen.findByText('kcal over')).toBeTruthy()
    expect(screen.getByText('600')).toBeTruthy()
    expect(macro('Sodium (limit)')).toBe('4,000 / 2,300 mg · over')
    expect(macro('Fiber')).toBe('6 / 30 g')
    expect(screen.queryByText(/^Sugar/)).toBeNull() // no limit set
    expect(screen.getByText('1 food without fiber, sugar, or sodium info.')).toBeTruthy()
  })

  it('moves a day at a time, never past today, and back to today in one tap', async () => {
    const foodLog = [food('oats'), food('eggs', { date: YESTERDAY, name: 'Eggs', calories: 140 }), food('toast', { date: '2026-12-16', name: 'Toast', calories: 80 })]
    await openApp('/calories', { seed: saved({ profile: PROFILE, foodLog }) })
    await screen.findByRole('button', { name: /Oats/ })
    expect((button('Next day') as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(button('Previous day'))
    expect(await screen.findByRole('button', { name: /Eggs/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Oats/ })).toBeNull()
    expect(part('Food')).toBe('140')
    fireEvent.click(button('Previous day'))
    expect(await screen.findByRole('button', { name: /Toast/ })).toBeTruthy()
    expect(button(/^Wed, Dec 16/)).toBeTruthy()
    // Add Food logs on the day you're looking at.
    expect(screen.getAllByRole('link', { name: 'Add Food' })[0].getAttribute('href')).toBe('/calories/add?date=2026-12-16&meal=breakfast')

    fireEvent.click(button('Next day'))
    expect(await screen.findByRole('button', { name: /Eggs/ })).toBeTruthy()
    fireEvent.click(button(/^Yesterday/))
    expect(await screen.findByRole('button', { name: /Oats/ })).toBeTruthy()
    expect(window.location.search).toBe('')
  })

  it('opens today for a day that does not exist', async () => {
    await openApp('/calories?date=2026-02-31', { seed: saved({ profile: PROFILE, foodLog: [food('oats')] }) })
    expect(await screen.findByRole('button', { name: /Oats/ })).toBeTruthy()
    expect(screen.getByText('Today')).toBeTruthy()
  })

  it("adds a workout's calories to its own day, and takes rest-day calories off carbs on a rest day", async () => {
    const profile = { ...PROFILE, restDayCalorieAdjust: -200 }
    // Fridays are planned, Thursdays aren't: today is a workout day, yesterday a rest day.
    await openApp('/calories', { seed: saved({ profile, plan: [planned(5)], workouts: [workout('w', TODAY)], foodLog: [food('oats')] }) })
    // An hour of lifting at 180 lb: MET 3.5 × 81.6 kg.
    await waitFor(() => expect([part('Goal'), part('Food'), part('Exercise')]).toEqual(['2,200', '300', '286']))
    expect(screen.getByText('2,186')).toBeTruthy()
    expect(macro('Carbs')).toBe('54 / 220 g')
    expect(screen.queryByText(/Rest day/)).toBeNull()

    fireEvent.click(button('Previous day'))
    await waitFor(() => expect([part('Goal'), part('Food'), part('Exercise')]).toEqual(['2,000', '0', '0']))
    expect(macro('Carbs')).toBe('0 / 170 g')
    expect(screen.getByText('Rest day: 200 kcal less, from carbs.')).toBeTruthy()
  })

  it("adds the Watch's active calories in place of the workout's estimate", async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE, workouts: [workout('w', TODAY)], activity: [{ date: TODAY, kcal: 450 }] }) })
    // The goal leaves out the light activity it was set with, which the Watch counts.
    await waitFor(() => expect([part('Goal'), part('Active')]).toEqual(['1,720', '450']))
    expect(screen.queryByText('Exercise')).toBeNull()
    expect(screen.getByText('2,170')).toBeTruthy()
  })
})

describe('with nothing yet', () => {
  it('offers to set goals, and still logs food without them', async () => {
    await openApp('/calories', { seed: saved({ foodLog: [food('oats')] }) })
    expect((await screen.findByRole('link', { name: 'Set Your Goals' })).getAttribute('href')).toBe('/setup')
    expect(screen.getByRole('heading', { name: 'Breakfast · 300 kcal' })).toBeTruthy()
    expect(screen.queryByText('kcal left')).toBeNull()
    expectNoBadNumbers()
  })

  it('shows an empty day with goals as all still to eat', async () => {
    await openApp('/calories', { seed: saved({ profile: PROFILE }) })
    expect(await screen.findByText('kcal left')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Eaten 0%' })).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Add Food' })).toHaveLength(4)
    expect(screen.queryByRole('button', { name: /Copy|Save as Meal/ })).toBeNull()
    expectNoBadNumbers()
  })

  it('shows a ring, not a broken number, for a goal saved as 0', async () => {
    await openApp('/calories', { seed: saved({ profile: { ...PROFILE, calorieGoal: 0 } }) })
    expect(await screen.findByRole('img', { name: 'Eaten 0%' })).toBeTruthy()
    expectNoBadNumbers()
  })
})
