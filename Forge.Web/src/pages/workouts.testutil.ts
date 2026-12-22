import { fireEvent, screen, within } from '@testing-library/react'
import type { SetKind, Workout, WorkoutSet } from '../api'
import type { Collection, Data } from '../store'

// Shared by the workout screens' UI tests: data to start with, and what a person taps and types on more than one screen.

Element.prototype.scrollIntoView = () => {} // jsdom has none; saving a routine goes to Workouts at #routines

/** 5 PM on a local day unless told otherwise, so a workout lands on that day in any time zone. */
export const at = (day: string, hour = 17, minute = 0) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, hour, minute).toISOString()
}

export const set = (exerciseId: number, weight: number, reps: number, kind?: SetKind): WorkoutSet => ({ exerciseId, weight, reps, kind })

/** A workout logged in Forge, 5 to 6 PM on `day`. */
export const workout = (id: string, day: string, name: string, sets: WorkoutSet[], more: Partial<Workout> = {}): Workout => ({
  id,
  name,
  startedAt: at(day),
  finishedAt: at(day, 18),
  sets,
  source: 'forge',
  ...more,
})

/** Saved data from before the app started, for openApp's `seed`. */
export const saved = <K extends Collection>(name: K, value: Data[K]) => localStorage.setItem(`forge.data.${name}`, JSON.stringify(value))

/** A collection as it's saved on the phone. */
export const onPhone = <K extends Collection>(name: K): Data[K] => JSON.parse(localStorage.getItem(`forge.data.${name}`) ?? 'null')

export const tap = (role: 'button' | 'link' | 'radio' | 'switch' | 'checkbox', name: string | RegExp) => fireEvent.click(screen.getByRole(role, { name }))
export const input = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
export const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } })

/** Add Exercise: searches the picker for a built-in's full name and picks it. */
export async function addExercise(name: string) {
  tap('button', 'Add Exercise')
  const picker = within(screen.getByRole('dialog', { name: 'Add Exercise' }))
  fireEvent.change(picker.getByRole('searchbox', { name: 'Search exercises' }), { target: { value: name } })
  // The row's name is the lift, then its muscle. The list may still be loading.
  fireEvent.click((await picker.findAllByRole('button', { name: (row) => row.startsWith(name) }))[0])
}
