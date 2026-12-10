import { describe, expect, it } from 'vitest'
import type { FoodEntry, FoodEntryInput, Habit } from './api'
import { enqueue, withPending, type PendingWrite } from './outbox'

const entryInput: FoodEntryInput = { date: '2026-12-10', meal: 'lunch', name: 'Rice', serving: '1 cup', servings: 1, calories: 200, protein: 4, carbs: 45, fat: 0, source: 'manual' }
const entry = (id: string, servings = 1): FoodEntry => ({ ...entryInput, id, servings })
const saveFood = (id: string, input: Partial<FoodEntryInput> = {}): PendingWrite => ({ method: 'PUT', path: `/food-log/${id}`, body: { ...entryInput, ...input } })
const deleteFood = (id: string): PendingWrite => ({ method: 'DELETE', path: `/food-log/${id}` })
const day = '/food-log?date=2026-12-10'

describe('enqueue', () => {
  it('keeps writes in order, a later one to the same path replacing the earlier', () => {
    const queue = [saveFood('a'), saveFood('b'), saveFood('a', { servings: 2 })].reduce(enqueue, [])
    expect(queue).toEqual([saveFood('b'), saveFood('a', { servings: 2 })])
  })

  it('leaves only the delete after a save', () => {
    expect([saveFood('a'), deleteFood('a')].reduce(enqueue, [])).toEqual([deleteFood('a')])
  })
})

describe('withPending', () => {
  it('adds a new food, edits one in place, and takes out a deleted one', () => {
    const log = [entry('a'), entry('b'), entry('c')]
    const queue = [saveFood('d'), saveFood('a', { servings: 3 }), deleteFood('b')]
    expect(withPending(day, log, queue)).toEqual([entry('a', 3), entry('c'), entry('d')])
  })

  it('moves a food to its new day', () => {
    const queue = [saveFood('a', { date: '2026-12-11' })]
    expect(withPending(day, [entry('a')], queue)).toEqual([])
    expect(withPending('/food-log?date=2026-12-11', [], queue)).toEqual([{ ...entry('a'), date: '2026-12-11' }])
  })

  it("sets a habit's count for the day, with no check for 0", () => {
    const habit = { id: 'h', checks: [{ date: '2026-12-09', count: 1 }] } as Habit
    const check = (count: number): PendingWrite => ({ method: 'PUT', path: '/habits/h/checks/2026-12-10', body: { count } })
    expect(withPending('/habits', [habit], [check(2)])[0].checks).toEqual([...habit.checks, { date: '2026-12-10', count: 2 }])
    expect(withPending('/habits', [habit], [check(0)])[0].checks).toEqual(habit.checks)
  })

  it('replaces or adds a weigh-in, oldest first', () => {
    const weighIns = [{ date: '2026-12-01', weight: 180 }, { date: '2026-12-10', weight: 179 }]
    const queue: PendingWrite[] = [
      { method: 'PUT', path: '/weigh-ins/2026-12-05', body: { weight: 181 } },
      { method: 'PUT', path: '/weigh-ins/2026-12-10', body: { weight: 178 } },
    ]
    expect(withPending('/weigh-ins', weighIns, queue)).toEqual([{ date: '2026-12-01', weight: 180 }, { date: '2026-12-05', weight: 181 }, { date: '2026-12-10', weight: 178 }])
  })

  it('leaves other reads, and nothing loaded yet, as they are', () => {
    const workouts = [{ id: 'w' }]
    expect(withPending('/workouts', workouts, [saveFood('a')])).toBe(workouts)
    expect(withPending(day, undefined, [saveFood('a')])).toBeUndefined()
  })
})
