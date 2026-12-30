// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { loadDraft } from '../draft'
import { get } from '../store'
import { openApp } from '../testUi'
import { formatDay } from '../workouts'
import { at, onPhone, saved, set, tap, workout } from './workouts.testutil'

const BENCH = 1
const ROW = 13

const input = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } })

async function startWithBench() {
  await openApp('/workouts')
  fireEvent.click(await screen.findByRole('button', { name: 'Start Workout' }))
  expect(await screen.findByRole('textbox', { name: 'Workout name' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Add Exercise' }))
  const picker = screen.getByRole('dialog', { name: 'Add Exercise' })
  fireEvent.change(within(picker).getByRole('searchbox', { name: 'Search exercises' }), { target: { value: 'bench press (barbell)' } })
  fireEvent.click(within(picker).getByRole('button', { name: /^Bench Press \(Barbell\)/ }))
  expect(screen.queryByRole('dialog', { name: 'Add Exercise' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Bench Press (Barbell)' })).toBeTruthy()
}

it('logs a workout: an exercise, sets edited and checked off, one deleted from its menu, then Finish saves it', async () => {
  await startWithBench()
  type('Workout name', 'Push Day')

  type('Set 1 weight in pounds', '135')
  type('Set 1 reps', '8')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set 1 done' }))
  expect(screen.getByRole('checkbox', { name: 'Set 1 done' }).getAttribute('aria-checked')).toBe('true')

  // A new set starts as a copy of the last one, not checked off.
  fireEvent.click(screen.getByRole('button', { name: 'Add Set' }))
  expect(input('Set 2 weight in pounds').value).toBe('135')
  type('Set 2 weight in pounds', '145')
  type('Set 2 reps', '6')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set 2 done' }))

  // A third set, deleted from its menu (as VoiceOver does), then brought back with Undo and deleted again.
  fireEvent.click(screen.getByRole('button', { name: 'Add Set' }))
  type('Set 3 reps', '4')
  fireEvent.change(screen.getByRole('combobox', { name: 'Set 3' }), { target: { value: 'delete' } })
  expect(screen.queryByRole('textbox', { name: 'Set 3 reps' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(input('Set 3 reps').value).toBe('4')
  fireEvent.change(screen.getByRole('combobox', { name: 'Set 3' }), { target: { value: 'delete' } })
  expect(screen.getByText('2 of 2 sets', { exact: false })).toBeTruthy()

  // A reload mid-workout loses nothing: every change is on the phone.
  expect(loadDraft()?.exercises[0].sets.map((s) => [s.weight, s.reps, s.done])).toEqual([
    ['135', '8', true],
    ['145', '6', true],
  ])

  fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Push Day' })).toBeTruthy()
  const [saved] = get('workouts')
  expect(window.location.pathname).toBe(`/workouts/history/${saved.id}`)
  expect(saved).toMatchObject({ name: 'Push Day', sets: [{ exerciseId: 1, weight: 135, reps: 8 }, { exerciseId: 1, weight: 145, reps: 6 }] })
  expect(JSON.parse(localStorage.getItem('forge.data.workouts')!)).toEqual([saved])
  expect(loadDraft()).toBeUndefined()
})

it('deletes a set by swiping it to its Delete button', async () => {
  await startWithBench()
  type('Set 1 reps', '10')
  fireEvent.click(screen.getByRole('button', { name: 'Add Set' }))
  type('Set 2 reps', '9')

  const row = input('Set 2 reps').parentElement!
  fireEvent.pointerDown(row, { pointerType: 'touch', clientX: 300, clientY: 20 })
  fireEvent.pointerMove(row, { pointerType: 'touch', clientX: 180, clientY: 24 })
  fireEvent.pointerUp(row, { pointerType: 'touch', clientX: 180, clientY: 24 })
  fireEvent.click(screen.getByRole('button', { name: 'Delete Set 2' }))

  expect(screen.queryByRole('textbox', { name: 'Set 2 reps' })).toBeNull()
  expect(input('Set 1 reps').value).toBe('10')
  expect(loadDraft()?.exercises[0].sets).toHaveLength(1)
})

it("won't finish with no set checked off, and keeps the workout going", async () => {
  await startWithBench()
  type('Set 1 reps', '8')
  fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }))
  expect(screen.getByText('Check off at least one set (✓) to save this workout.')).toBeTruthy()
  expect(get('workouts')).toEqual([])
  expect(loadDraft()).toBeDefined()
})

it('asks for reps before checking off a set with none (and nothing from last time to fill in)', async () => {
  await startWithBench()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set 1 done' }))
  expect(screen.getByText('Enter the reps first, then check the set off.')).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'Set 1 done' }).getAttribute('aria-checked')).toBe('false')
})

it('Discard asks first, then drops the workout', async () => {
  await startWithBench()
  const confirm = vi.fn(() => false)
  vi.stubGlobal('confirm', confirm)
  fireEvent.click(screen.getByRole('button', { name: 'Discard Workout' }))
  expect(confirm).toHaveBeenCalledOnce()
  expect(loadDraft()).toBeDefined() // Cancel keeps it

  confirm.mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: 'Discard Workout' }))
  expect(await screen.findByRole('button', { name: 'Start Workout' })).toBeTruthy()
  expect(loadDraft()).toBeUndefined()
  expect(get('workouts')).toEqual([])
})

/** What each exercise's "Next: …" line says. */
const nextLines = () => screen.queryAllByText(/^Next: /).map((line) => line.textContent)

// Regression: the lighter one got the heavy one's weight, and checking it off logged that as a PR.
it.each([
  { name: 'back to back', heavySets: 3, between: [] as number[] },
  { name: 'with another lift in between, and one heavy set more last time', heavySets: 4, between: [ROW] },
])('gives a lift planned twice, heavy then lighter, each one’s own weight: $name', async ({ heavySets, between }) => {
  await openApp('/workouts/plan/4', {
    seed: () => {
      const planned = (exerciseId: number, reps: number) => ({ exerciseId, sets: 3, reps })
      const done = (sets: number, exerciseId: number, weight: number, reps: number) => Array.from({ length: sets }, () => set(exerciseId, weight, reps))
      saved('plan', [{ dayOfWeek: 4, name: 'Push Day', createdAt: at('2026-12-01'), exercises: [planned(BENCH, 5), ...between.map((id) => planned(id, 8)), planned(BENCH, 10)] }])
      saved('workouts', [workout('last', '2026-12-10', 'Push Day', [...done(heavySets, BENCH, 225, 5), ...between.flatMap((id) => done(3, id, 135, 8)), ...done(3, BENCH, 185, 10)])])
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Start Push Day' }))

  await waitFor(() => expect([nextLines()[0], nextLines().at(-1)]).toEqual(['Next: 230 lb × 5 · every rep last time', 'Next: 190 lb × 10 · every rep last time']))
  fireEvent.click(screen.getAllByRole('checkbox', { name: 'Set 1 done' }).at(-1)!)
  expect(loadDraft()!.exercises.at(-1)!.sets[0]).toMatchObject({ weight: '190', reps: '10', done: true })
})

it('goes by your last workout with the same name, and mentions a newer weight from another', async () => {
  await openApp('/workouts/plan/4', {
    seed: () => {
      saved('plan', [{ dayOfWeek: 4, name: 'Heavy Push', createdAt: at('2026-12-01'), exercises: [{ exerciseId: BENCH, sets: 2, reps: 5 }] }])
      saved('workouts', [workout('heavy', '2026-12-10', 'heavy push ', [set(BENCH, 225, 5), set(BENCH, 225, 5)]), workout('light', '2026-12-14', 'Light Push', [set(BENCH, 185, 10), set(BENCH, 185, 10)])])
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Start Heavy Push' }))

  await waitFor(() => expect(nextLines()).toEqual(['Next: 230 lb × 5 · every rep last time']))
  expect(input('Set 1 weight in pounds').placeholder).toBe('↑230')
  expect(screen.getByText(`Newer: 185 lb × 10 in Light Push, ${formatDay(at('2026-12-14'))}`)).toBeTruthy()
  // Once you've done a set, the next one goes by that.
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set 1 done' }))
  expect(nextLines()).toEqual(['Next: 230 lb × 5 · hit 5/5 last set'])
  expect(screen.queryByText(/^Newer: /)).toBeNull()

  // Under a name you haven't used, it goes by the latest workout with the lift.
  type('Workout name', 'Push')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set 1 done' }))
  expect(nextLines()).toEqual(['Next: 190 lb × 5 · every rep last time'])
})

it.each([
  { name: 'reps', did: set(BENCH, 135, 8), field: 'Set 1 reps', message: 'Bench Press (Barbell) has a checked-off set without reps. Enter them, or uncheck it.' },
  { name: 'distance or time', did: { exerciseId: 36, weight: 0, reps: 0, distance: 3 }, field: 'Set 1 distance in miles', message: /^Running.* has a checked-off set without a distance or time\. Enter one, or uncheck it\.$/ },
])("won't finish while a checked-off set has no $name, and says which exercise's", async ({ did, field, message }) => {
  await openApp('/workouts/history/w1', { seed: () => saved('workouts', [workout('w1', '2026-12-15', 'Push Day', [did, did])]) })
  fireEvent.click(await screen.findByRole('button', { name: 'Repeat' }))
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Set 1 done' }))
  tap('checkbox', 'Set 2 done')
  type(field, '')
  tap('button', 'Finish Workout')
  expect(await screen.findByText(message)).toBeTruthy()
  expect(onPhone('workouts')).toHaveLength(1) // only the one it repeats

  type(field, '2')
  tap('button', 'Finish Workout')
  expect(await screen.findByText('Workout saved')).toBeTruthy()
  expect(onPhone('workouts').find((w) => w.id !== 'w1')!.sets).toHaveLength(2)
})

it('shows what you did before the workout you edit, not after it', async () => {
  const push = (id: string, day: string, weight: number) => workout(id, day, 'Push Day', [set(BENCH, weight, 8)])
  await openApp('/workouts/history/edited', { seed: () => saved('workouts', [push('before', '2026-12-08', 135), push('edited', '2026-12-10', 145), push('after', '2026-12-15', 155)]) })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
  expect(await screen.findByText('135 × 8')).toBeTruthy() // the Previous column
  expect(screen.queryByText('155 × 8')).toBeNull()
})

it('saves a run of 1.5 miles typed with a decimal comma, as the keypad does in comma regions', async () => {
  await openApp('/workouts')
  fireEvent.click(await screen.findByRole('button', { name: 'Start Workout' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Add Exercise' }))
  const picker = screen.getByRole('dialog', { name: 'Add Exercise' })
  fireEvent.change(within(picker).getByRole('searchbox', { name: 'Search exercises' }), { target: { value: 'running' } })
  fireEvent.click(within(picker).getByRole('button', { name: /^Running/ }))
  type('Set 1 distance in miles', '1,5')
  type('Set 1 time, in minutes or minutes:seconds', '12,5')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Set 1 done' }))
  fireEvent.click(screen.getByRole('button', { name: 'Finish Workout' }))
  await screen.findByRole('heading', { level: 1, name: /Workout/ })
  expect(get('workouts')[0].sets).toEqual([expect.objectContaining({ distance: 1.5, durationSeconds: 750 })])
})
