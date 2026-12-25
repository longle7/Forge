// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { Routine } from '../api'
import { loadDraft } from '../draft'
import { get } from '../store'
import { openApp } from '../testUi'
import { saveUnit } from '../units'
import { addExercise, input, onPhone, saved, set, tap, type, workout } from './workouts.testutil'

const BENCH = 1
const CURL = 28
const PUSHDOWN = 30

const openNew = async (seed?: () => void) => {
  await openApp('/workouts/routines/new', { seed })
  await screen.findByRole('heading', { level: 1, name: 'New Routine' })
}
const cards = () => screen.getAllByRole('button', { name: /^Remove / }).map((button) => button.getAttribute('aria-label')!.slice('Remove '.length))
/** Each row of the logger, or of one exercise's card in it: weight and reps. */
const values = (name: string) => screen.getAllByRole<HTMLInputElement>('textbox', { name }).map((field) => field.value)

it('builds a routine with its own weight for each set and a superset, then starts it with the same sets', async () => {
  await openNew()
  type('Routine name', ' Push A ')
  await addExercise('Bench Press (Barbell)')
  // Starts at 3 sets of 10, no weight.
  expect(input('Bench Press (Barbell) set 3 reps').value).toBe('10')
  type('Bench Press (Barbell) set 1 weight in pounds', '135')
  type('Bench Press (Barbell) set 2 weight in pounds', '140')
  type('Bench Press (Barbell) set 2 reps', '6')
  tap('button', 'Less sets of Bench Press (Barbell)') // the third goes
  await addExercise('Bicep Curl (Dumbbell)')
  type('Bicep Curl (Dumbbell) set 1 weight in pounds', '32,5') // the keypad's comma
  tap('button', 'Less sets of Bicep Curl (Dumbbell)')
  await addExercise('Triceps Pushdown (Cable)')
  tap('switch', 'Superset Bicep Curl (Dumbbell) with Triceps Pushdown (Cable)')
  tap('button', 'Save')

  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ })) // back on Workouts
  expect(onPhone('routines')).toEqual([
    {
      id: expect.any(String),
      name: 'Push A',
      editedAt: expect.any(String),
      sets: [
        set(BENCH, 135, 10),
        set(BENCH, 140, 6),
        { ...set(CURL, 32.5, 10), superset: 1 },
        { ...set(CURL, 0, 10), superset: 1 },
        { ...set(PUSHDOWN, 0, 10), superset: 1 },
        { ...set(PUSHDOWN, 0, 10), superset: 1 },
        { ...set(PUSHDOWN, 0, 10), superset: 1 },
      ],
    },
  ])

  fireEvent.click(within(screen.getByRole('dialog', { name: 'Push A' })).getByRole('button', { name: 'Start Push A' }))
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Workout name' })).value).toBe('Push A')
  expect(values('Set 1 weight in pounds')).toEqual(['135', '32.5', ''])
  expect(values('Set 2 weight in pounds')).toEqual(['140', '', ''])
  expect(values('Set 1 reps')).toEqual(['10', '10', '10'])
  expect(values('Set 2 reps')).toEqual(['6', '10', '10'])
  expect(values('Set 3 reps')).toEqual(['10'])
  const superset = screen.getByRole('heading', { name: 'Superset' }).parentElement!
  expect(within(superset).getAllByRole('textbox', { name: 'Set 1 reps' })).toHaveLength(2)
})

it('changes a routine: its name, order, sets and superset, keeping its warm-up', async () => {
  const other: Routine = { id: 'legs', name: 'Legs', sets: [set(14, 225, 5)] }
  await openApp('/workouts', {
    seed: () => saved('routines', [{ id: 'push', name: 'Push A', sets: [set(BENCH, 45, 10, 'warmup'), set(BENCH, 135, 8), { ...set(CURL, 30, 12), superset: 1 }, { ...set(PUSHDOWN, 50, 12), superset: 1 }] }, other]),
  })
  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ }))
  tap('link', 'Edit')
  await screen.findByRole('heading', { level: 1, name: 'Edit Routine' })
  await waitFor(() => expect(cards()).toEqual(['Bench Press (Barbell)', 'Bicep Curl (Dumbbell)', 'Triceps Pushdown (Cable)']))
  expect(screen.getByText('+1 warm-up')).toBeTruthy()

  type('Routine name', 'Push B')
  tap('button', 'More sets of Bench Press (Barbell)') // a copy of the last
  type('Bench Press (Barbell) set 2 weight in pounds', '145')
  expect(screen.getByRole('heading', { name: 'Superset' })).toBeTruthy()
  tap('switch', 'Superset Bicep Curl (Dumbbell) with Triceps Pushdown (Cable)') // off
  expect(screen.queryByRole('heading', { name: 'Superset' })).toBeNull()
  tap('button', 'Move Triceps Pushdown (Cable) up')
  tap('button', 'Remove Bicep Curl (Dumbbell)')
  expect(cards()).toEqual(['Bench Press (Barbell)', 'Triceps Pushdown (Cable)'])
  tap('button', 'Save')

  expect(await screen.findByRole('button', { name: /^Push B/ })).toBeTruthy()
  const [changed, untouched] = onPhone('routines')
  expect(changed).toMatchObject({ id: 'push', name: 'Push B' })
  expect(changed.sets.map((s) => [s.exerciseId, s.weight, s.reps, s.kind])).toEqual([
    [BENCH, 45, 10, 'warmup'],
    [BENCH, 135, 8, undefined],
    [BENCH, 145, 8, undefined],
    [PUSHDOWN, 50, 12, undefined],
  ])
  expect(untouched).toEqual(other)
})

it('opens a routine at the weights it would start with, and keeps the ones you change until you do it again', async () => {
  await openApp('/workouts/routines/push', {
    seed: () => {
      saved('routines', [{ id: 'push', name: 'Push A', sets: [set(BENCH, 135, 8), set(CURL, 30, 12)] }])
      saved('workouts', [workout('w1', '2026-12-15', 'Push A', [set(BENCH, 140, 8), set(CURL, 35, 12)])])
    },
  })
  await waitFor(() => expect(cards()).toEqual(['Bench Press (Barbell)', 'Bicep Curl (Dumbbell)']))
  expect([input('Bench Press (Barbell) set 1 weight in pounds').value, input('Bicep Curl (Dumbbell) set 1 weight in pounds').value]).toEqual(['140', '35'])
  type('Bench Press (Barbell) set 1 weight in pounds', '130')
  tap('button', 'Save')

  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Push A' })).getByRole('button', { name: 'Start Push A' }))
  await screen.findByRole('textbox', { name: 'Workout name' })
  expect(values('Set 1 weight in pounds')).toEqual(['130', '35'])
})

it("won't save without a name, an exercise, or a set's reps", async () => {
  await openNew()
  const refused = (message: string) => {
    tap('button', 'Save')
    expect(screen.getByRole('alert').textContent).toBe(message)
    expect(get('routines')).toEqual([])
  }
  refused('Give it a name, like Push A.')
  type('Routine name', 'Push A')
  refused('Add at least one exercise.')
  await addExercise('Bench Press (Barbell)')
  type('Bench Press (Barbell) set 2 reps', '')
  refused('Enter the reps for each set.')
  type('Bench Press (Barbell) set 2 reps', '8')
  tap('button', 'Save')
  expect(await screen.findByRole('button', { name: /^Push A/ })).toBeTruthy()
  expect(get('routines')[0].sets.map((s) => s.reps)).toEqual([10, 8, 10])
})

it('keeps a weight typed in kg: the same in the routine again, and in the logger', async () => {
  await openNew(() => saveUnit('kg'))
  type('Routine name', 'Push A')
  await addExercise('Bench Press (Barbell)')
  type('Bench Press (Barbell) set 1 weight in kilograms', '62.5')
  type('Bench Press (Barbell) set 2 weight in kilograms', '100')
  tap('button', 'Save')
  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ }))
  expect(onPhone('routines')[0].sets.map((s) => s.weight)).toEqual([137.79, 220.46, 0])

  tap('link', 'Edit')
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Bench Press (Barbell) set 1 weight in kilograms' })).value).toBe('62.5')
  expect(input('Bench Press (Barbell) set 2 weight in kilograms').value).toBe('100')
  tap('button', 'Save')
  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ }))
  expect(onPhone('routines')[0].sets.map((s) => s.weight)).toEqual([137.79, 220.46, 0]) // saving again doesn't move it
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Push A' })).getByRole('button', { name: 'Start Push A' }))
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Set 1 weight in kilograms' })).value).toBe('62.5')
  expect(loadDraft()?.exercises[0].sets[0].weight).toBe('137.79')
})

it('adds an exercise of your own from the picker, which then lists it once', async () => {
  await openNew()
  tap('button', 'Add Exercise')
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search exercises' }), { target: { value: 'Zercher Squat' } })
  tap('button', 'Legs')
  tap('button', 'Barbell')
  tap('button', 'Add “Zercher Squat (Barbell)” to Legs')
  expect(await screen.findByRole('button', { name: 'Remove Zercher Squat (Barbell)' })).toBeTruthy()
  expect(onPhone('exercises')).toEqual([{ id: 10_000, name: 'Zercher Squat (Barbell)', muscleGroup: 'Legs', isCustom: true }])

  tap('button', 'Add Exercise')
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search exercises' }), { target: { value: 'zercher' } })
  expect(within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Zercher Squat/ })).toHaveLength(1)
})
