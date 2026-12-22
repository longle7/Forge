// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from './store'
import { openApp } from './testUi'

// Settings that change what other screens show, not what's saved: your equipment, and pounds or kilograms.

const at = (hour: number) => new Date(2026, 11, 18, hour).toISOString()
const DATA = {
  workouts: [{ id: 'w1', name: 'Push Day', startedAt: at(9), finishedAt: at(10), sets: [{ exerciseId: 1, weight: 135, reps: 8 }, { exerciseId: 1, weight: 185, reps: 5 }], source: 'forge' }],
  weighIns: [{ date: '2026-12-18', weight: 180.2 }],
}
const seed = () => {
  for (const [name, value] of Object.entries(DATA)) localStorage.setItem(`forge.data.${name}`, JSON.stringify(value))
}
/** Everything you've logged, as saved. */
const data = () => Object.entries(localStorage).filter(([key]) => key.startsWith('forge.data.')).sort()

const link = (name: string | RegExp) => screen.findByRole('link', { name })
const go = async (name: string | RegExp) => fireEvent.click(await link(name))
const choose = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('radio', { name }))
const checked = (role: 'radio' | 'switch', name: string | RegExp) => screen.getByRole(role, { name }).getAttribute('aria-checked') === 'true'
async function openSettings() {
  await go('Home')
  await go('Settings')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 12))
})
afterEach(() => vi.useRealTimers())

describe('Your equipment', () => {
  const lifts = () => within(screen.getByRole('dialog', { name: 'Add Exercise' }))
  /** The exercise picker, searched for "bench press": which of the barbell and dumbbell ones it lists. */
  async function benchPresses() {
    await go(/^Workouts/)
    fireEvent.click(await screen.findByRole('button', { name: /^(Start Workout|Continue)$/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Exercise' }))
    fireEvent.change(lifts().getByRole('searchbox'), { target: { value: 'bench press (' } })
    return ['Barbell', 'Dumbbell'].filter((kind) => lifts().queryByRole('button', { name: new RegExp(`^Bench Press \\(${kind}\\)`) }))
  }

  it("hides lifts you can't do from the exercise picker, by preset or one at a time, and leaves your workouts alone", async () => {
    await openApp('/settings', { seed })
    const before = data()
    expect(await screen.findByRole('radio', { name: /^Full gym/, checked: true })).toBeTruthy()
    await choose(/^Home dumbbells/)
    expect([checked('radio', /^Full gym/), checked('radio', /^Home dumbbells/)]).toEqual([false, true])
    expect([checked('switch', 'Barbell'), checked('switch', 'Dumbbell'), checked('switch', 'Bodyweight')]).toEqual([false, true, true])
    expect((screen.getByRole('switch', { name: 'Bodyweight' }) as HTMLButtonElement).disabled).toBe(true) // always on
    expect(await benchPresses()).toEqual(['Dumbbell'])
    fireEvent.click(lifts().getByRole('button', { name: 'Only my equipment' })) // for once, all of them
    expect(lifts().getByRole('button', { name: /^Bench Press \(Barbell\)/ })).toBeTruthy()

    fireEvent.click(lifts().getByRole('button', { name: 'Cancel' }))

    // Still set the next time Settings opens; a barbell added makes it none of the presets.
    await openSettings()
    fireEvent.click(await screen.findByRole('switch', { name: 'Barbell', checked: false }))
    expect(screen.getAllByRole('radio', { name: /gym|dumbbells|Bodyweight/ }).filter((r) => r.getAttribute('aria-checked') === 'true')).toEqual([])
    expect(await benchPresses()).toEqual(['Barbell', 'Dumbbell'])
    expect(data()).toEqual(before)
  })
})

describe('Units', () => {
  it('shows every weight in kilograms or pounds without changing what is saved', async () => {
    await openApp('/settings', { seed })
    const before = data()
    expect(await screen.findByRole('radio', { name: 'Pounds (lb)', checked: true })).toBeTruthy()

    /** The Weight tile on Home, and the workout's sets. */
    async function weights() {
      await go('Home')
      const tile = (await screen.findByRole('button', { name: /^Weight/ })).textContent
      await go(/^Workouts/)
      await go(/^Push Day/)
      await screen.findByRole('heading', { level: 1, name: 'Push Day' })
      return [tile, document.querySelector('main')!.textContent]
    }
    let [tile, workout] = await weights()
    expect(tile).toContain('180.2lb')
    expect(workout).toMatch(/135 lb × 8.*185 lb × 5/)

    await openSettings()
    await choose('Kilograms (kg)')
    ;[tile, workout] = await weights()
    expect(tile).toContain('81.7kg')
    expect(workout).toMatch(/61\.2 kg × 8.*83\.9 kg × 5/)
    expect(`${tile}${workout}`).not.toMatch(/\d ?lb/)
    expect(data()).toEqual(before)

    await openSettings()
    expect(checked('radio', 'Kilograms (kg)')).toBe(true)
    await choose('Pounds (lb)')
    ;[tile, workout] = await weights()
    expect(tile).toContain('180.2lb')
    expect(workout).toMatch(/135 lb × 8.*185 lb × 5/)
    expect(data()).toEqual(before)
  })

  it('takes a weight typed in kilograms, saved in pounds', async () => {
    await openApp('/settings', { seed })
    await choose('Kilograms (kg)')
    await go('Home')
    fireEvent.click(await screen.findByRole('button', { name: /^Weight/ }))
    const field = screen.getByRole('textbox', { name: "Today's weight (kg)" }) as HTMLInputElement
    expect(field.value).toBe('81.7')
    fireEvent.change(field, { target: { value: '80,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(get('weighIns')).toEqual([{ date: '2026-12-18', weight: 177.5 }]))
    expect((await screen.findByRole('button', { name: /^Weight/ })).textContent).toContain('80.5kg')
  })
})
