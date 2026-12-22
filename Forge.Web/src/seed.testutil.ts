import { act, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { FoodEntry, PlanDay, Profile, Workout, WorkoutSet } from './api'
import { parseDate } from './dates'
import type { Data } from './store'
import { openApp } from './testUi'

// Shared by the food, Home and Progress UI tests: what's saved on the phone before the app opens, and a fixed day.
// Importing it freezes the clock at TODAY's noon for each test in the file.

export const TODAY = '2026-12-18' // a Friday
export const YESTERDAY = '2026-12-17'

/** The clock at a local day and hour, so a test means the same in any time zone. Only Date: the page's timers stay real. */
export function setClock(day: string, hour = 12) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(parseDate(day).setHours(hour))
}
beforeEach(() => setClock(TODAY))
afterEach(() => void vi.useRealTimers())

/** What `openApp` seeds: these collections as saved, before the app reads them. */
export const saved = (data: Partial<Data>) => () => {
  for (const [name, value] of Object.entries(data)) localStorage.setItem(`forge.data.${name}`, JSON.stringify(value))
}

/** Closes Forge and opens it again at `path`, with everything it saved. */
export async function reopenApp(path: string) {
  const kept = { ...localStorage }
  cleanup()
  return openApp(path, { seed: () => Object.entries(kept).forEach(([key, value]) => localStorage.setItem(key, value as string)) })
}

export const PROFILE: Profile = {
  sex: 'male', birthYear: 1990, heightIn: 70, startWeight: 180, activity: 'light', goal: 'lose', pace: 1,
  calorieGoal: 2200, proteinGoal: 160, carbsGoal: 220, fatGoal: 70,
  unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false,
}

const OATS = { meal: 'breakfast', name: 'Oats', serving: '1 cup', servings: 1, calories: 300, protein: 10, carbs: 54, fat: 5, source: 'search' } as const

/** A food logged today: oats at breakfast (300 kcal, 10 g protein), but for what's given. */
export const food = (id: string, changes: Partial<FoodEntry> = {}): FoodEntry => ({ id, date: TODAY, ...OATS, ...changes })

/** An hour-long workout on `day` from `hour`: three sets of bench, 135 lb × 8, unless given others. */
export function workout(id: string, day: string, { name = 'Push Day', hour = 7, sets }: { name?: string; hour?: number; sets?: WorkoutSet[] } = {}): Workout {
  const start = parseDate(day).setHours(hour)
  const bench = { exerciseId: 1, weight: 135, reps: 8 }
  return { id, name, startedAt: new Date(start).toISOString(), finishedAt: new Date(start + 3_600_000).toISOString(), sets: sets ?? [bench, bench, bench], source: 'forge' }
}

/** A planned weekday (0 = Sunday): three sets of 8 on the bench, planned since `since`. */
export const planned = (dayOfWeek: number, name = 'Push Day', since = '2026-11-02'): PlanDay => ({
  dayOfWeek, name, createdAt: parseDate(since).toISOString(), exercises: [{ exerciseId: 1, sets: 3, reps: 8 }],
})

/** A phone too full to save one collection. Returns what frees up the space. */
export function fullPhone(collection: keyof Data) {
  const setItem = Storage.prototype.setItem
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === `forge.data.${collection}`) throw new DOMException('Full', 'QuotaExceededError')
    setItem.call(this, key, value)
  })
  return () => spy.mockRestore()
}

/** Waits until every card has read its data, before checking that something doesn't show. */
export const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)))

/** Nothing on the page (text, labels, or a drawing's coordinates) is a number that isn't one. */
export const expectNoBadNumbers = () => expect(document.body.innerHTML.match(/.{0,60}(NaN|Infinity|undefined|Invalid Date).{0,20}/g) ?? []).toEqual([])
