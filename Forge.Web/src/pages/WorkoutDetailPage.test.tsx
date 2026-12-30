// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { loadDraft } from '../draft'
import { get } from '../store'
import { openApp } from '../testUi'
import { saveUnit } from '../units'
import { addExercise, input, onPhone, saved, set, tap, type, workout } from './workouts.testutil'

const BENCH = 1
const LATERAL = 25
const CURL = 28
const PUSHDOWN = 30

const EARLIER = workout('earlier', '2026-12-08', 'Push Day', [set(BENCH, 135, 8), set(BENCH, 135, 8), set(CURL, 30, 10)])
const LATEST = workout('latest', '2026-12-15', 'Push Day', [
  set(BENCH, 155, 8, 'warmup'), // heavier than any before it, but only a warm-up
  set(BENCH, 145, 8),
  set(BENCH, 145, 6),
  { ...set(CURL, 30, 10), superset: 1 },
  { ...set(PUSHDOWN, 50, 12), superset: 1 },
])

const openLatest = async (seed?: () => void) => {
  await openApp('/workouts/history/latest', {
    seed: () => {
      saved('workouts', [EARLIER, LATEST])
      seed?.()
    },
  })
  await screen.findByRole('heading', { level: 1, name: 'Push Day' })
}
/** Each set on the page: its number or letter, the set, and whether it's a PR. */
const sets = () => screen.getAllByRole('listitem').map((row) => [row.children[0].firstChild!.textContent, row.children[1].textContent, !!within(row).queryByText(/^PR/)])
const stubConfirm = (answer: boolean) => {
  const confirm = vi.fn(() => answer)
  vi.stubGlobal('confirm', confirm)
  return confirm
}

it('shows every set, with PR only on the one that beat every earlier workout', async () => {
  await openLatest()
  expect(await screen.findByRole('link', { name: 'Bench Press (Barbell)' })).toBeTruthy()
  expect(sets()).toEqual([
    ['W', '155 lb × 8', false],
    ['1', '145 lb × 8', true],
    ['2', '145 lb × 6', false],
    ['1', '30 lb × 10', false], // the same as last time
    ['1', '50 lb × 12', false], // the first time
  ])
  const superset = screen.getByRole('heading', { name: 'Superset' }).parentElement!
  expect(within(superset).getAllByRole('link').map((l) => l.textContent)).toEqual(['Bicep Curl (Dumbbell)', 'Triceps Pushdown (Cable)'])
})

it('shows the day and time it was done at, in a zone where it was already the next month', async () => {
  const [startedAt, finishedAt] = [new Date(2026, 11, 1, 2, 30).toISOString(), new Date(2026, 11, 1, 3, 15).toISOString()]
  await openApp('/workouts/history', { seed: () => saved('workouts', [{ ...LATEST, startedAt, finishedAt, startedLocal: '2026-11-30T21:30' }]) })
  expect(await screen.findByRole('heading', { name: /November/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: /Mon, Nov 30/ }))
  expect(await screen.findByText(/^Mon, Nov 30 · 9:30 PM · 45m/)).toBeTruthy()
  tap('button', 'Edit')
  expect(await screen.findByText(/^Editing · Mon, Nov 30/)).toBeTruthy()
})

it('saves an edit to the same workout, and keeps its times, warm-up and superset', async () => {
  await openLatest()
  tap('button', 'Edit')
  expect(await screen.findByText(/^Editing · Tue, Dec 15 · 5 of 5 sets/)).toBeTruthy()
  type('Workout name', 'Heavy Push')
  fireEvent.change(screen.getAllByRole('textbox', { name: 'Set 1 weight in pounds' })[0], { target: { value: '150' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Set 2' }), { target: { value: 'delete' } })
  tap('button', 'Save Changes')

  expect(await screen.findByRole('heading', { level: 1, name: 'Heavy Push' })).toBeTruthy()
  expect(sets()).toEqual([
    ['W', '155 lb × 8', false],
    ['1', '150 lb × 8', true],
    ['1', '30 lb × 10', false],
    ['1', '50 lb × 12', false],
  ])
  expect(screen.queryByText('Workout saved')).toBeNull() // that's for a new one
  const after = onPhone('workouts')
  expect(after).toHaveLength(2)
  expect(after[0]).toEqual(EARLIER)
  expect(after[1]).toMatchObject({ id: 'latest', name: 'Heavy Push', startedAt: LATEST.startedAt, finishedAt: LATEST.finishedAt })
  expect(after[1].sets).toEqual([LATEST.sets[0], { ...LATEST.sets[1], weight: 150 }, LATEST.sets[3], LATEST.sets[4]])
  expect(loadDraft()).toBeUndefined()
})

it('Cancel Editing asks, then leaves the workout as it was', async () => {
  await openLatest()
  tap('button', 'Edit')
  await screen.findByText(/^Editing/)
  type('Workout name', 'Oops')
  stubConfirm(false)
  tap('button', 'Cancel Editing')
  expect(input('Workout name').value).toBe('Oops') // still editing
  stubConfirm(true)
  tap('button', 'Cancel Editing')
  expect(await screen.findByRole('heading', { level: 1, name: 'Push Day' })).toBeTruthy()
  expect(get('workouts')).toEqual([EARLIER, LATEST])
  expect(loadDraft()).toBeUndefined()
})

it('edits in kg without moving the weights left alone', async () => {
  // 100 kg and 60 kg, as Forge keeps them.
  const logged = [set(BENCH, 220.46, 5), set(BENCH, 132.28, 8)]
  await openLatest(() => {
    saveUnit('kg')
    saved('workouts', [{ ...LATEST, sets: logged }])
  })
  expect(sets().map(([, text]) => text)).toEqual(['100 kg × 5', '60 kg × 8'])
  tap('button', 'Edit')
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Set 1 weight in kilograms' })).value).toBe('100')
  type('Set 2 weight in kilograms', '62,5') // the keypad's comma in kg countries
  tap('button', 'Save Changes')

  await screen.findByRole('heading', { level: 1, name: 'Push Day' })
  expect(sets().map(([, text]) => text)).toEqual(['100 kg × 5', '62.5 kg × 8'])
  expect(onPhone('workouts')[0].sets.map((s) => s.weight)).toEqual([220.46, 137.79])
})

it('repeats a workout as a new one, with nothing checked off, and leaves the old one alone', async () => {
  await openLatest()
  tap('button', 'Repeat')
  expect(await screen.findByText(/0 of 5 sets/)).toBeTruthy()
  expect(input('Warm-up weight in pounds').value).toBe('155')
  expect([input('Set 2 weight in pounds').value, input('Set 2 reps').value]).toEqual(['145', '8']) // you did 6, after a set of 8
  expect(screen.getByRole('heading', { name: 'Superset' })).toBeTruthy()
  fireEvent.click(screen.getAllByRole('checkbox', { name: 'Set 1 done' })[0])
  tap('button', 'Finish Workout')

  expect(await screen.findByText('Workout saved')).toBeTruthy()
  const [first, second, repeated] = onPhone('workouts')
  expect([first, second]).toEqual([EARLIER, LATEST])
  expect(repeated).toMatchObject({ name: 'Push Day', sets: [{ exerciseId: BENCH, weight: 145, reps: 8 }] })
  expect(repeated.sets).toHaveLength(1)
  expect(window.location.pathname).toBe(`/workouts/history/${repeated.id}`)
})

it("won't edit or repeat over a workout in progress", async () => {
  await openLatest()
  tap('button', 'Repeat')
  await screen.findByText(/0 of 5 sets/)
  tap('button', 'Workouts')
  fireEvent.click(await screen.findByRole('link', { name: /^Push Day.*Dec 8/ }))
  await screen.findByRole('button', { name: 'Edit' })
  const going = loadDraft()
  for (const button of ['Edit', 'Repeat']) {
    tap('button', button)
    expect(screen.getByText('Finish or discard the workout in progress first.')).toBeTruthy()
    expect(loadDraft()).toEqual(going)
  }
})

it('deletes a workout only once you confirm', async () => {
  await openLatest()
  const no = stubConfirm(false)
  tap('button', 'Delete Workout')
  expect(no).toHaveBeenCalledWith("Delete Push Day from Tue, Dec 15? This can't be undone.")
  expect(get('workouts')).toHaveLength(2)
  expect(screen.getByRole('heading', { level: 1, name: 'Push Day' })).toBeTruthy()

  stubConfirm(true)
  tap('button', 'Delete Workout')
  expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeTruthy()
  expect(await screen.findByRole('link', { name: /^Push Day.*Dec 8/ })).toBeTruthy()
  expect(screen.queryByRole('link', { name: /Dec 15/ })).toBeNull()
  expect(onPhone('workouts')).toEqual([EARLIER])
})

it("drops the changes you were making to a workout you delete, so saving them can't bring it back", async () => {
  await openLatest()
  tap('button', 'Edit')
  await screen.findByText(/^Editing/)
  tap('button', 'Workouts')
  fireEvent.click(await screen.findByRole('link', { name: /^Push Day.*Dec 15/ }))
  stubConfirm(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Workout' }))
  await screen.findByRole('heading', { level: 1, name: 'History' })
  expect(loadDraft()).toBeUndefined()
  tap('button', 'Workouts')
  expect(await screen.findByRole('button', { name: 'Start Workout' })).toBeTruthy() // not Continue
})

it('keeps another workout in progress when you delete a saved one', async () => {
  await openLatest()
  tap('button', 'Repeat')
  await screen.findByText(/0 of 5 sets/)
  const going = loadDraft()
  tap('button', 'Workouts')
  fireEvent.click(await screen.findByRole('link', { name: /^Push Day.*Dec 15/ })) // the one it repeats
  stubConfirm(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Workout' }))
  await screen.findByRole('heading', { level: 1, name: 'History' })
  expect(onPhone('workouts')).toEqual([EARLIER])
  expect(loadDraft()).toEqual(going)
})

it('saves a workout as a routine under the name you give it', async () => {
  await openLatest()
  tap('button', 'Save as Routine')
  const sheet = within(screen.getByRole('dialog', { name: 'Save as Routine' }))
  const name = sheet.getByRole('textbox', { name: 'Routine name' })
  fireEvent.change(name, { target: { value: '  ' } })
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }))
  expect(sheet.getByRole('alert').textContent).toBe('Give it a name, like Push A.')
  expect(get('routines')).toEqual([])

  fireEvent.change(name, { target: { value: 'Push A' } })
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved Push A. Start it from Workouts → Routines.')).toBeTruthy()
  expect(screen.queryByRole('dialog', { name: 'Save as Routine' })).toBeNull()
  // Dated by the workout, so it starts at these weights, not those of an older workout that was named Push A too.
  expect(onPhone('routines')).toEqual([{ id: expect.any(String), name: 'Push A', sets: LATEST.sets, editedAt: LATEST.startedAt }])
})

describe('a workout started from a routine', () => {
  const PUSH_A = { id: 'push', name: 'Push A', sets: [set(BENCH, 135, 8), set(BENCH, 135, 8), set(CURL, 30, 10), set(PUSHDOWN, 50, 12)], editedAt: '2026-12-01T12:00:00.000Z' }
  const LEGS = { id: 'legs', name: 'Legs', sets: [set(14, 225, 5)] }
  /** Starts Push A, does its two bench sets, the first at `weight`, and finishes without the other two exercises. */
  const doBench = async (weight: string) => {
    await openApp('/workouts', { seed: () => saved('routines', [PUSH_A, LEGS]) })
    fireEvent.click(await screen.findByRole('button', { name: 'Start Push A' }))
    await screen.findByRole('textbox', { name: 'Workout name' })
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Set 1 weight in pounds' })[0], { target: { value: weight } })
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Set 1 done' })[0])
    tap('checkbox', 'Set 2 done')
    return () => tap('button', 'Finish Workout')
  }

  it('offers to update the routine, saying what changes and that what you skipped stays, and Undo puts it back', async () => {
    const finish = await doBench('140')
    await addExercise('Lateral Raise (Dumbbell)')
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Set 1 weight in pounds' }).at(-1)!, { target: { value: '15' } })
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Set 1 reps' }).at(-1)!, { target: { value: '12' } })
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Set 1 done' }).at(-1)!)
    finish()

    const line = 'Changes Bench Press (Barbell), adds Lateral Raise (Dumbbell), keeps 2 you skipped.'
    expect(await screen.findByText(line)).toBeTruthy()
    tap('button', 'Update "Push A"')
    expect(await screen.findByText("Updated Push A with today's sets.")).toBeTruthy()
    expect([screen.queryByText(line), screen.queryByRole('button', { name: 'Update "Push A"' })]).toEqual([null, null])
    const [updated, legs] = onPhone('routines')
    expect(updated.sets.map((s) => [s.exerciseId, s.weight, s.reps])).toEqual([[BENCH, 140, 8], [BENCH, 135, 8], [CURL, 30, 10], [PUSHDOWN, 50, 12], [LATERAL, 15, 12]])
    expect(updated.editedAt).toBe(PUSH_A.editedAt) // so a curl weight you set by hand still counts until you do it
    expect(legs).toEqual(LEGS)

    tap('button', 'Undo')
    await waitFor(() => expect(onPhone('routines')).toEqual(JSON.parse(JSON.stringify([PUSH_A, LEGS]))))
    expect(await screen.findByText(line)).toBeTruthy()
    expect(screen.queryByText("Updated Push A with today's sets.")).toBeNull()
  })

  // Regression: Back from the edit opens this page as it was at Finish, and Update took the numbers from before the edit.
  it('updates the routine with what you corrected after finishing', async () => {
    const finish = await doBench('1400')
    finish()
    await screen.findByRole('button', { name: 'Update "Push A"' })
    tap('button', 'Edit')
    await screen.findByRole('button', { name: 'Save Changes' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Set 1 weight in pounds' }), { target: { value: '140' } })
    tap('button', 'Save Changes')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save Changes' })).toBeNull())
    await screen.findByRole('button', { name: 'History' })
    tap('button', 'History') // the page's own Back

    fireEvent.click(await screen.findByRole('button', { name: 'Update "Push A"' }))
    expect(await screen.findByText("Updated Push A with today's sets.")).toBeTruthy()
    expect(onPhone('routines')[0].sets.map((s) => [s.exerciseId, s.weight])).toEqual([[BENCH, 140], [BENCH, 135], [CURL, 30], [PUSHDOWN, 50]])
  })

  it('offers nothing when you did what the routine says', async () => {
    const finish = await doBench('135')
    finish()
    expect(await screen.findByText('Workout saved')).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'Bench Press (Barbell)' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()
  })
})
