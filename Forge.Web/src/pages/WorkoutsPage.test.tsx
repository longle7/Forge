// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlanDay, Routine, Workout } from '../api'
import { loadDraft } from '../draft'
import { get } from '../store'
import { openApp } from '../testUi'
import { addExercise, at, input, onPhone, saved, set, tap, type, workout } from './workouts.testutil'

const BENCH = 1
const SQUAT = 14
const WALKING = 37

const PUSH_A: Routine = { id: 'push', name: 'Push A', sets: [set(BENCH, 45, 10, 'warmup'), set(BENCH, 135, 8), set(BENCH, 0, 6)] }
const walk = (id: string, day: string) => workout(id, day, 'Outdoor Walk', [{ exerciseId: WALKING, weight: 0, reps: 0, distance: 1.5, durationSeconds: 1800 }], { source: 'health', activity: 'walking' })
const rows = (section: string) => {
  // A section's list comes right after its title.
  const list = screen.getByRole('heading', { name: section }).parentElement!.nextElementSibling as HTMLElement
  return within(list).queryAllByRole('link').map((row) => row.querySelector('.font-medium')!.textContent)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-17', 19))) // a Thursday
})
afterEach(() => vi.useRealTimers())

it('leaves a workout going when you go back, and Continue opens it where you left off', async () => {
  await openApp('/workouts')
  fireEvent.click(await screen.findByRole('button', { name: 'Start Workout' }))
  await screen.findByRole('textbox', { name: 'Workout name' })
  await addExercise('Squat (Barbell)')
  type('Set 1 weight in pounds', '185')
  type('Set 1 reps', '5')
  tap('checkbox', 'Set 1 done')
  tap('button', 'Workouts')

  expect(await screen.findByText('In progress')).toBeTruthy()
  expect(screen.getByText('Evening Workout')).toBeTruthy()
  expect(screen.getByText(/1 set done$/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Start Workout' })).toBeNull() // it would replace this one
  const going = loadDraft()
  tap('button', 'Continue')
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Set 1 weight in pounds' })).value).toBe('185')
  expect(screen.getByRole('checkbox', { name: 'Set 1 done' }).getAttribute('aria-checked')).toBe('true')
  expect(loadDraft()).toEqual(going)
})

it("starts a routine with its sets and reps, at the weights of its own last time, not of a newer workout", async () => {
  await openApp('/workouts', {
    seed: () => {
      saved('routines', [PUSH_A])
      saved('workouts', [workout('w1', '2026-12-15', 'Push A', [set(BENCH, 140, 8), set(BENCH, 120, 5)]), workout('w2', '2026-12-16', 'Heavy Day', [set(BENCH, 185, 3)])])
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: /^Push A\s*Bench Press/ }))
  const sheet = within(screen.getByRole('dialog', { name: 'Push A' }))
  expect(sheet.getByRole('listitem').textContent).toBe('Bench Press (Barbell)3 sets · 10, 8, 6 reps')
  fireEvent.click(sheet.getByRole('button', { name: 'Start Push A' }))

  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Workout name' })).value).toBe('Push A')
  expect([input('Warm-up weight in pounds').value, input('Warm-up reps').value]).toEqual(['45', '10'])
  expect([input('Set 1 weight in pounds').value, input('Set 1 reps').value]).toEqual(['140', '8']) // the routine says 135
  await waitFor(() => expect(input('Set 2 weight in pounds').placeholder).toBe('120'))
  expect([input('Set 2 weight in pounds').value, input('Set 2 reps').value]).toEqual(['', '6'])
  expect(screen.getByText(/0 of 3 sets/)).toBeTruthy()
})

it("won't start a routine over a workout in progress", async () => {
  await openApp('/workouts', { seed: () => saved('routines', [PUSH_A]) })
  fireEvent.click(await screen.findByRole('button', { name: 'Start Workout' }))
  await screen.findByRole('textbox', { name: 'Workout name' })
  type('Workout name', 'Leg Day')
  tap('button', 'Workouts')
  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ }))
  tap('button', 'Start Push A')
  expect(screen.getByText('Finish or discard the workout in progress first.')).toBeTruthy()
  expect(loadDraft()?.name).toBe('Leg Day')
})

it('deletes a routine only once you confirm, and keeps the workouts done from it', async () => {
  const legs: Routine = { id: 'legs', name: 'Legs', sets: [set(SQUAT, 185, 5)] }
  const done = workout('w1', '2026-12-15', 'Push A', [set(BENCH, 135, 8)])
  await openApp('/workouts', {
    seed: () => {
      saved('routines', [PUSH_A, legs])
      saved('workouts', [done])
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: /^Push A/ }))
  vi.stubGlobal('confirm', () => false)
  tap('button', 'Delete Routine')
  expect(get('routines')).toHaveLength(2)
  expect(screen.getByRole('dialog', { name: 'Push A' })).toBeTruthy()

  vi.stubGlobal('confirm', () => true)
  tap('button', 'Delete Routine')
  expect(await screen.findByRole('button', { name: /^Legs/ })).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Push A' })).toBeNull())
  expect(screen.queryByRole('button', { name: /^Push A/ })).toBeNull()
  expect(onPhone('routines')).toEqual([legs])
  expect(onPhone('workouts')).toEqual([done])
})

it('lists your 3 newest workouts apart from the Apple Watch ones, however many walks came since', async () => {
  await openApp('/workouts', {
    seed: () =>
      saved('workouts', [
        workout('w1', '2026-12-07', 'Oldest', [set(BENCH, 95, 5)]),
        workout('w2', '2026-12-08', 'Push Day', [set(BENCH, 100, 5)]),
        workout('w3', '2026-12-09', 'Pull Day', [set(BENCH, 90, 5)]),
        workout('w4', '2026-12-10', 'Leg Day', [set(BENCH, 105, 5)]),
        ...['12', '13', '14', '15'].map((d) => walk(`walk${d}`, `2026-12-${d}`)),
      ]),
  })
  await screen.findByRole('link', { name: /^Leg Day/ })
  expect(rows('Your Workouts')).toEqual(['Leg Day', 'Pull Day', 'Push Day'])
  expect(rows('From Apple Watch')).toEqual(['Outdoor Walk', 'Outdoor Walk', 'Outdoor Walk'])
  // A PR counts every workout before it, the ones not listed too.
  expect(within(screen.getByRole('link', { name: /^Push Day/ })).getByText(/^PR/)).toBeTruthy()
  expect(within(screen.getByRole('link', { name: /^Pull Day/ })).queryByText(/^PR/)).toBeNull()

  // Each See All shows that kind in History.
  fireEvent.click(within(screen.getByRole('heading', { name: 'From Apple Watch' }).parentElement!).getByRole('link', { name: 'See All' }))
  await screen.findByRole('heading', { level: 1, name: 'History' })
  expect(await screen.findAllByRole('link', { name: /^Outdoor Walk/ })).toHaveLength(4)
  expect(screen.queryByRole('link', { name: /^Leg Day/ })).toBeNull()
  tap('button', 'Workouts')
  await screen.findByRole('link', { name: /^Leg Day/ })
  fireEvent.click(within(screen.getByRole('heading', { name: 'Your Workouts' }).parentElement!).getByRole('link', { name: 'See All' }))
  await screen.findByRole('heading', { level: 1, name: 'History' })
  expect(await screen.findByRole('link', { name: /^Oldest/ })).toBeTruthy()
  expect(screen.queryByRole('link', { name: /^Outdoor Walk/ })).toBeNull()
})

it("offers to repeat your last workout with sets, not an Apple Watch one that has none", async () => {
  await openApp('/workouts', {
    seed: () =>
      saved('workouts', [
        workout('w1', '2026-12-15', 'Push Day', [set(BENCH, 135, 8)]),
        workout('watch', '2026-12-16', 'Strength Training', [], { source: 'health', activity: 'strength' }),
      ]),
  })
  fireEvent.click(await screen.findByRole('button', { name: /^Repeat/ }))
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Workout name' })).value).toBe('Push Day')
  expect(input('Set 1 weight in pounds').value).toBe('135')
})

it('repeats a run, your latest workout with something to repeat, rather than the lifts before it', async () => {
  await openApp('/workouts', {
    seed: () =>
      saved('workouts', [
        workout('w1', '2026-12-14', 'Push Day', [set(BENCH, 135, 8)]),
        workout('w2', '2026-12-15', 'Morning Run', [{ exerciseId: WALKING, weight: 0, reps: 0, distance: 1.5, durationSeconds: 1800 }]),
      ]),
  })
  fireEvent.click(await screen.findByRole('button', { name: /^Repeat/ }))
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Workout name' })).value).toBe('Morning Run')
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Set 1 distance in miles' })).value).toBe('1.5')
})

it('opens a day you trained from This Week, and any other day as its plan', async () => {
  await openApp('/workouts', { seed: () => saved('workouts', [workout('w1', '2026-12-15', 'Push Day', [set(BENCH, 135, 8)])]) })
  fireEvent.click(await screen.findByRole('link', { name: /^Tuesday, trained/i }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Push Day' })).toBeTruthy()
  tap('button', 'History')
  fireEvent.click(await screen.findByRole('link', { name: /^Friday/ }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Friday' })).toBeTruthy()
})

describe("Change, on today's card", () => {
  const plans = (dayOfWeek: number, name: string, exerciseId: number): PlanDay => ({ dayOfWeek, name, createdAt: at('2026-12-01'), exercises: [{ exerciseId, sets: 3, reps: 8 }] })
  const open = (workouts: Workout[] = []) =>
    openApp('/workouts', {
      seed: () => {
        saved('plan', [plans(4, 'Push Day', BENCH), plans(6, 'Leg Day', SQUAT)]) // today, and Saturday
        saved('routines', [PUSH_A])
        saved('workouts', workouts)
      },
    })
  const change = async (choice: RegExp) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Change Today' })).getByRole('button', { name: choice }))
  }

  it("swaps today with a later day, starts that day's workout, and goes back to the usual plan", async () => {
    await open()
    await change(/^Leg Day\s*Swaps with Saturday/)
    expect(await screen.findByRole('button', { name: 'Start Leg Day' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('link', { name: 'Saturday, Push Day, planned' })).toBeTruthy()
    await change(/^Back to the Usual Plan/)
    expect(await screen.findByRole('button', { name: 'Start Push Day' })).toBeTruthy()
    await change(/^Leg Day/)
    fireEvent.click(await screen.findByRole('button', { name: 'Start Leg Day' }))
    await screen.findByRole('textbox', { name: 'Workout name' })
    expect(loadDraft()).toMatchObject({ name: 'Leg Day', exercises: [{ exerciseId: SQUAT }] })
  })

  it('rests today, and keeps the change when you edit the plan', async () => {
    await open()
    await change(/^Rest day/)
    expect(await screen.findByText('Next: Leg Day, Saturday')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Thursday (today), rest day' }))
    expect(await screen.findByText("This week only: Rest day. You're editing the usual Thursday.")).toBeTruthy()
    tap('button', 'Save Thursday')
    expect(await screen.findByText('Next: Leg Day, Saturday')).toBeTruthy()
  })

  it('starts a routine, and names what you did once you have trained', async () => {
    await open()
    await change(/^Push A\s*Start now/)
    await screen.findByRole('textbox', { name: 'Workout name' })
    expect(loadDraft()?.name).toBe('Push A')
    cleanup()
    await open([workout('w1', '2026-12-17', 'Push A', [set(BENCH, 135, 8)])])
    expect(await screen.findByText('Done for today.')).toBeTruthy()
    expect(screen.getByText('Done for today.').previousElementSibling?.textContent).toBe('Push A ')
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull()
  })
})
