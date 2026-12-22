// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { loadDraft } from './draft'
import { HOME_DUMBBELLS, saveEquipment } from './equipment'
import { get } from './store'
import { openApp } from './testUi'
import { saved, set, tap, workout } from './pages/workouts.testutil'

const picker = () => within(screen.getByRole('dialog', { name: 'Add Exercise' }))
const search = (text: string) => fireEvent.change(picker().getByRole('searchbox'), { target: { value: text } })
/** The lifts listed, each row its name then its muscle. */
const rows = () => picker().queryAllByRole('listitem').map((row) => row.querySelector('span')!.textContent)

/** The logger's Add Exercise, on an empty workout. */
async function open(seed?: () => void) {
  await openApp('/workouts', { seed })
  fireEvent.click(await screen.findByRole('button', { name: 'Start Workout' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Add Exercise' }))
  await picker().findAllByRole('listitem')
}

it('finds a lift by a gym name, and Enter picks the one named exactly what you typed', async () => {
  await open()
  search('butterfly')
  expect(rows()).toEqual(['Pec Deck (Machine)'])
  search('squat (barbell)')
  expect(rows().length).toBeGreaterThan(1) // Box Squat (Barbell) comes first
  fireEvent.submit(picker().getByRole('searchbox'))
  expect(screen.getByRole('heading', { name: 'Squat (Barbell)' })).toBeTruthy()
  expect(loadDraft()?.exercises.map((e) => e.exerciseId)).toEqual([14])
})

it('lists what you did lately first, and hides lifts you lack the equipment for until you ask', async () => {
  await open(() => {
    saveEquipment(HOME_DUMBBELLS)
    saved('workouts', [workout('w1', '2026-12-15', 'Push Day', [set(1, 135, 8), set(28, 30, 10)])])
  })
  expect((await picker().findByRole('heading', { name: 'Recent' })).nextElementSibling!.textContent).toMatch(/^Bicep Curl \(Dumbbell\)/) // not the barbell bench
  search('bench press')
  expect(rows()).toContain('Bench Press (Dumbbell)')
  expect(rows()).not.toContain('Bench Press (Barbell)')
  fireEvent.click(picker().getByRole('button', { name: 'Only my equipment', pressed: true }))
  expect(rows()).toContain('Bench Press (Barbell)')
})

it('adds an exercise of your own mid-workout, which shows at once by name, and lists it once', async () => {
  await open()
  search('Zercher Squat')
  fireEvent.click(picker().getByRole('button', { name: 'Legs' }))
  fireEvent.click(picker().getByRole('button', { name: 'Barbell' }))
  fireEvent.click(picker().getByRole('button', { name: 'Add “Zercher Squat (Barbell)” to Legs' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  // By name as the picker closes, never as "Exercise" while the list catches up.
  expect(screen.getByRole('heading', { name: 'Zercher Squat (Barbell)' })).toBeTruthy()
  expect(loadDraft()?.exercises.map((e) => e.exerciseId)).toEqual([10_000])

  tap('button', 'Add Exercise')
  search('zercher')
  expect(picker().getAllByRole('button', { name: /^Zercher Squat/ })).toHaveLength(1)
})

it("won't add an exercise that's already there, and Cancel adds nothing", async () => {
  await open()
  search('Bench Press')
  fireEvent.click(picker().getByRole('button', { name: 'Chest' }))
  fireEvent.click(picker().getByRole('button', { name: 'Barbell' }))
  fireEvent.click(picker().getByRole('button', { name: 'Add “Bench Press (Barbell)” to Chest' }))
  expect((await screen.findByRole('alert')).textContent).toBe("There's already an exercise called Bench Press (Barbell).")
  fireEvent.click(picker().getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(get('exercises')).toEqual([])
  expect(loadDraft()?.exercises).toEqual([])
  tap('button', 'Add Exercise') // it opens again
  expect(picker().getByRole('searchbox')).toBeTruthy()
})
