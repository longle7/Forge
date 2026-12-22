// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { get } from '../store'
import { openApp } from '../testUi'
import { onPhone, saved, set, tap, type, workout } from './workouts.testutil'

const open = async (seed?: () => void) => {
  await openApp('/workouts/exercises', { seed })
  await screen.findByRole('link', { name: /^Bench Press \(Barbell\)/ })
}
const search = (text: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search exercises' }), { target: { value: text } })
const listed = () => within(document.querySelector('main')!).queryAllByRole('link').map((row) => row.getAttribute('href')!.split('/').at(-1))

it("finds a lift by another name gyms use for it, or its words in any order, and shows your best set", async () => {
  await open(() => saved('workouts', [workout('w1', '2026-12-15', 'Push Day', [set(42, 200, 5, 'warmup'), set(42, 120, 12), set(42, 130, 8)])]))
  search('butterfly')
  expect(listed()).toEqual(['42'])
  expect(screen.getByRole('link', { name: /^Pec Deck \(Machine\)/ }).textContent).toContain('120 lb × 12') // 168 lb for one rep; the 130s, 165
  search('barbell squat front')
  expect(listed()).toEqual(['15'])
  search('zzz')
  expect(screen.getByText('No exercise matches “zzz”. Add it below.')).toBeTruthy()
})

it('adds an exercise of your own with its equipment, and lists it as yours', async () => {
  await open()
  search('Zercher Squat')
  expect((screen.getByRole('textbox', { name: 'Exercise name' }) as HTMLInputElement).value).toBe('Zercher Squat') // from the search
  fireEvent.change(screen.getByRole('combobox', { name: 'Muscle group' }), { target: { value: 'Legs' } })
  tap('button', 'Barbell')
  tap('button', 'Add Exercise')

  expect(await screen.findByRole('heading', { level: 1, name: 'Zercher Squat (Barbell)' })).toBeTruthy()
  expect(screen.getByText('Legs · added by you')).toBeTruthy()
  expect(await screen.findByText("You haven't logged this exercise yet.")).toBeTruthy()
  expect(onPhone('exercises')).toEqual([{ id: 10_000, name: 'Zercher Squat (Barbell)', muscleGroup: 'Legs', isCustom: true }])
  tap('button', 'Exercises')
  expect((await screen.findByRole('link', { name: /^Zercher Squat \(Barbell\)/ })).textContent).toContain('Yours')
})

it('refuses a name already in the list, however it is typed', async () => {
  const yours = { id: 10_000, name: 'Sled Push', muscleGroup: 'Legs', isCustom: true }
  await open(() => saved('exercises', [yours]))
  type('Exercise name', 'sled push ')
  tap('button', 'Add Exercise')
  expect((await screen.findByRole('alert')).textContent).toBe("There's already an exercise called sled push.")

  type('Exercise name', 'bench press') // with its equipment, a built-in's name
  tap('button', 'Barbell')
  tap('button', 'Add Exercise')
  expect(await screen.findByText("There's already an exercise called bench press (Barbell).")).toBeTruthy()
  expect(get('exercises')).toEqual([yours])
  expect(window.location.pathname).toBe('/workouts/exercises')
})
