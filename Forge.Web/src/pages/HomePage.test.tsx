// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { loadDraft } from '../draft'
import { expectNoBadNumbers, food, planned, PROFILE, reopenApp, saved, settled, TODAY, workout, YESTERDAY } from '../seed.testutil'
import { get } from '../store'
import { openApp } from '../testUi'

// Time Out as it ships, except in the test that turns it on.
const timeOut = vi.hoisted(() => ({ on: false }))
vi.mock('../timeout', async (real) => {
  const timeout = await real<typeof import('../timeout')>()
  return { ...timeout, get TIME_OUT() { return timeOut.on || timeout.TIME_OUT } }
})

/** The Weight tile's text: "Weight", the number, and the line under it. */
const weightTile = () => within(screen.getByRole('button', { name: /^Weight/ })).getAllByText(/./).map((line) => line.textContent).slice(1)
const calorieTile = () => screen.getAllByRole('link', { name: /^Calories/ }).find((link) => link.querySelector('p'))!.textContent
const rings = () => screen.getByRole('img', { name: /^Move/ }).getAttribute('aria-label')
const ringLine = (label: string) => screen.getByRole('link', { name: new RegExp(`^${label}`) }).textContent
const openWeighIn = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /^Weight/ }))
  return screen.getByRole('dialog', { name: 'Log Weight' })
}
const weigh = (sheet: HTMLElement, weight: string) => {
  fireEvent.change(within(sheet).getByRole('textbox', { name: /^Today's weight/ }), { target: { value: weight } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
}

describe('logging your weight', () => {
  it("saves today's weight once: a second one the same day replaces it", async () => {
    await openApp('/', { seed: saved({ profile: PROFILE, weighIns: [{ date: YESTERDAY, weight: 182 }] }) })
    // Yesterday's weight isn't passed off as today's, on the tile or in the sheet.
    await waitFor(() => expect(weightTile()).toEqual(['182', 'lb · Yesterday']))
    const sheet = await openWeighIn()
    expect((within(sheet).getByRole('textbox', { name: "Today's weight (lb)" }) as HTMLInputElement).value).toBe('')
    weigh(sheet, '181.44')
    await waitFor(() => expect(weightTile()).toEqual(['181.4', 'lb']))
    expect(screen.queryByRole('dialog')).toBeNull()

    const again = await openWeighIn()
    expect((within(again).getByRole('textbox', { name: "Today's weight (lb)" }) as HTMLInputElement).value).toBe('181.4')
    weigh(again, '180,5') // the keypad's decimal comma
    await waitFor(() => expect(weightTile()).toEqual(['180.5', 'lb']))
    expect(get('weighIns')).toEqual([{ date: YESTERDAY, weight: 182 }, { date: TODAY, weight: 180.5 }])

    await reopenApp('/')
    await waitFor(() => expect(weightTile()).toEqual(['180.5', 'lb']))
  })

  it('refuses a weight that cannot be right, and saves nothing on Cancel', async () => {
    await openApp('/', { seed: saved({ profile: PROFILE }) })
    const sheet = await openWeighIn()
    for (const weight of ['', '18', '1,805', 'heavy']) {
      weigh(sheet, weight)
      expect((await within(sheet).findByRole('alert')).textContent).toBe('Enter your weight in pounds.')
    }
    fireEvent.change(within(sheet).getByRole('textbox', { name: /^Today's weight/ }), { target: { value: '180' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(weightTile()).toEqual(['–', 'Tap to log'])
    expect(get('weighIns')).toEqual([])
  })

  it('takes and shows kilograms, kept in pounds', async () => {
    await openApp('/', {
      seed: () => {
        localStorage.setItem('forge.units', '"kg"')
        saved({ profile: PROFILE, weighIns: [{ date: '2026-12-10', weight: 185 }] })()
      },
    })
    const sheet = await openWeighIn()
    weigh(sheet, '18') // 40 lb
    expect((await within(sheet).findByRole('alert')).textContent).toBe('Enter your weight in kilograms.')
    weigh(sheet, '82')
    // 185 lb a week ago to 180.8.
    await waitFor(() => expect(weightTile()).toEqual(['82', '−1.9 kg in a week']))
    expect(get('weighIns').at(-1)).toEqual({ date: TODAY, weight: 180.8 })
  })
})

describe('with nothing yet', () => {
  it('welcomes you, and every card still makes sense', async () => {
    await openApp('/')
    expect((await screen.findByRole('link', { name: 'Get Started' })).getAttribute('href')).toBe('/setup')
    await settled()
    expect(rings()).toBe('Move 0%, Eat 0%')
    expect(ringLine('Move')).toBe('MoveNo workout yet')
    expect(ringLine('Eat')).toBe('EatSet goal')
    expect(screen.getByRole('link', { name: /^Eat/ }).getAttribute('href')).toBe('/setup')
    expect(calorieTile()).toBe('Calories0eaten today')
    expect(weightTile()).toEqual(['–', 'Tap to log'])
    expect(screen.getByRole('button', { name: 'Start Workout' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Plan your week' })).toBeTruthy()
    expect(screen.queryByText(/streak/)).toBeNull()
    expectNoBadNumbers()
  })
})

describe('the rings and today', () => {
  it('fill with your workout, your food and, with Time Out on, its goals', async () => {
    timeOut.on = true
    onTestFinished(() => void (timeOut.on = false))
    const goals = { unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: false }
    await openApp('/', {
      seed: saved({
        profile: PROFILE, plan: [planned(5)], workouts: [workout('w', TODAY)], foodLog: [food('lunch', { meal: 'lunch', calories: 1243 }), food('old', { date: YESTERDAY })],
        timeoutPlans: [{ id: 't', name: 'Social', goals, appCount: 3 }],
      }),
    })
    // 2,200 and the 286 kcal the workout burned: half eaten. One of the two goals is met.
    await waitFor(() => expect(rings()).toBe('Move 100%, Eat 50%, Unlock 50%'))
    expect(ringLine('Move')).toBe('MovePush Day done')
    expect(ringLine('Eat')).toBe('Eat1,243 of 2,486 kcal')
    expect(ringLine('Unlock')).toBe('UnlockLocked · 1 of 2 goals')
    expect(calorieTile()).toBe('Calories1,243left today')
    expect(screen.getByText('Done for today.')).toBeTruthy()
  })

  it('says how far over you are, with a full ring and no more', async () => {
    await openApp('/', { seed: saved({ profile: PROFILE, foodLog: [food('feast', { calories: 1500, servings: 2 })] }) })
    await waitFor(() => expect(calorieTile()).toBe('Calories800over today'))
    expect(rings()).toBe('Move 0%, Eat 100%')
  })

  it("starts today's planned workout with its sets laid out", async () => {
    await openApp('/', { seed: saved({ profile: PROFILE, plan: [planned(5), planned(1, 'Leg Day')] }) })
    expect(await screen.findByText('Bench Press (Barbell) 3×8')).toBeTruthy()
    expect(ringLine('Move')).toBe('MovePush Day to do')
    fireEvent.click(screen.getByRole('button', { name: 'Start Push Day' }))
    expect(((await screen.findByRole('textbox', { name: 'Workout name' })) as HTMLInputElement).value).toBe('Push Day')
    expect(loadDraft()?.exercises.map((e) => [e.exerciseId, e.sets.length])).toEqual([[1, 3]])
  })

  it('counts a rest day as done, takes its calories off, and says what is next', async () => {
    await openApp('/', { seed: saved({ profile: { ...PROFILE, restDayCalorieAdjust: -300 }, plan: [planned(1, 'Leg Day')] }) })
    expect(await screen.findByText('Next: Leg Day, Monday')).toBeTruthy()
    expect(rings()).toBe('Move 100%, Eat 0%')
    expect(ringLine('Move')).toBe('MoveRest day')
    expect(calorieTile()).toBe('Calories1,900left today')
  })
})
