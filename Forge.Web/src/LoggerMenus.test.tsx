// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Routine } from './api'
import { loadDraft } from './draft'
import { openApp } from './testUi'
import { onPhone, saved, set, tap } from './pages/workouts.testutil'

const [BENCH, CURL, PUSHDOWN] = [1, 28, 30]
const PUSH_A: Routine = { id: 'push', name: 'Push A', sets: [set(BENCH, 95, 10), set(BENCH, 135, 8), set(CURL, 30, 12), set(PUSHDOWN, 50, 12)] }

/** Push A in the logger: bench, curl, pushdown. */
async function start() {
  await openApp('/workouts', { seed: () => saved('routines', [PUSH_A]) })
  fireEvent.click(await screen.findByRole('button', { name: 'Start Push A' }))
  await screen.findByRole('heading', { level: 2, name: 'Bench Press (Barbell)' })
}
const choose = (menu: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name: menu }), { target: { value } })
const lifts = () => loadDraft()!.exercises.map((e) => e.exerciseId)
const checkOffAll = () => {
  for (const box of screen.getAllByRole('checkbox', { checked: false })) fireEvent.click(box)
}

it("marks a set as a warm-up or to failure, which doesn't use up a number, and saves it so", async () => {
  await start()
  fireEvent.change(screen.getAllByRole('combobox', { name: 'Set 1' })[0], { target: { value: 'warmup' } })
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Warm-up weight in pounds' }).value).toBe('95')
  expect(screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Set 1 weight in pounds' })[0].value).toBe('135') // was Set 2
  fireEvent.change(screen.getAllByRole('combobox', { name: 'Set 1' })[1], { target: { value: 'failure' } })
  choose('Failure', 'normal') // and back
  fireEvent.change(screen.getAllByRole('combobox', { name: 'Set 1' })[2], { target: { value: 'drop' } })
  checkOffAll()
  tap('button', 'Finish Workout')
  await screen.findByText('Workout saved')
  expect(onPhone('workouts')[0].sets.map((s) => [s.exerciseId, s.weight, s.kind])).toEqual([
    [BENCH, 95, 'warmup'],
    [BENCH, 135, undefined],
    [CURL, 30, undefined],
    [PUSHDOWN, 50, 'drop'],
  ])
})

it('moves an exercise, and joins it in a superset with the next or takes it out', async () => {
  await start()
  choose('Triceps Pushdown (Cable) options', 'up')
  expect(lifts()).toEqual([BENCH, PUSHDOWN, CURL])
  choose('Bench Press (Barbell) options', 'superset')
  choose('Triceps Pushdown (Cable) options', 'superset') // all three
  const superset = () => within(screen.getByRole('heading', { name: 'Superset' }).parentElement!)
  expect(superset().getAllByRole('heading', { level: 2 }).slice(1).map((h) => h.textContent)).toEqual(['Bench Press (Barbell)', 'Triceps Pushdown (Cable)', 'Bicep Curl (Dumbbell)'])
  choose('Bench Press (Barbell) options', 'leave')
  expect(superset().queryByRole('heading', { name: 'Bench Press (Barbell)' })).toBeNull()
  checkOffAll()
  tap('button', 'Finish Workout')
  await screen.findByText('Workout saved')
  expect(onPhone('workouts')[0].sets.map((s) => [s.exerciseId, s.superset])).toEqual([[BENCH, undefined], [BENCH, undefined], [PUSHDOWN, 1], [CURL, 1]])
})

it('asks before Remove or Replace loses checked-off sets, and a replacement keeps only the reps', async () => {
  await start()
  tap('checkbox', 'Set 2 done')
  const confirm = vi.fn(() => false)
  vi.stubGlobal('confirm', confirm)
  choose('Bench Press (Barbell) options', 'remove')
  choose('Bench Press (Barbell) options', 'replace')
  expect(confirm.mock.calls).toEqual([['Remove Bench Press (Barbell) and its sets?'], ['Replace Bench Press (Barbell)? Its checked-off sets are cleared.']])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(loadDraft()?.exercises[0]).toMatchObject({ exerciseId: BENCH, sets: [{ done: false }, { weight: '135', done: true }] })

  choose('Bicep Curl (Dumbbell) options', 'remove') // nothing checked off to lose
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(lifts()).toEqual([BENCH, PUSHDOWN])

  confirm.mockReturnValue(true)
  choose('Bench Press (Barbell) options', 'replace')
  const picker = within(screen.getByRole('dialog', { name: 'Replace Exercise' }))
  expect(picker.getByRole('heading', { name: 'Swaps' })).toBeTruthy()
  fireEvent.click(picker.getAllByRole('button', { name: /^Bench Press \(Dumbbell\)/ })[0])
  expect(loadDraft()?.exercises.map((e) => [e.exerciseId, e.sets.map((s) => [s.weight, s.reps, s.done])])).toEqual([
    [3, [['', '10', false], ['', '8', false]]],
    [PUSHDOWN, [['50', '12', false]]],
  ])
})
