import { describe, expect, it } from 'vitest'
import type { FoodEntry, Workout } from './api'
import { foodLogCsv, toCsv, weighInsCsv, workoutsCsv } from './dataExport'

const lines = (csv: string) => csv.trimEnd().split('\r\n')

describe('toCsv', () => {
  it('quotes commas, quotes, and line breaks, and leaves missing values empty', () => {
    expect(toCsv([['plain', 'a, b', 'say "hi"', 'two\nlines', null, undefined, 0]])).toBe('plain,"a, b","say ""hi""","two\nlines",,,0\r\n')
  })
})

describe('workoutsCsv', () => {
  const workout = (fields: Partial<Workout>): Workout => ({ id: 'w', name: 'Push, Day', startedAt: '2026-10-17T17:00:00', finishedAt: '2026-10-17T18:00:00', sets: [], ...fields })
  const names = new Map([[1, 'Bench Press (Barbell)'], [2, 'Running']])

  it('writes a row per set: lifts with their kind, weight, and reps; cardio with its distance and time', () => {
    const csv = workoutsCsv(
      [workout({ sets: [{ exerciseId: 1, weight: 135, reps: 8, kind: 'warmup' }, { exerciseId: 1, weight: 185, reps: 5 }, { exerciseId: 2, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1500 }] })],
      names,
    )
    expect(lines(csv)).toEqual([
      'date,workout,exercise,set_kind,weight_lb,reps,distance_mi,duration_seconds',
      '2026-10-17,"Push, Day",Bench Press (Barbell),warmup,135,8',
      '2026-10-17,"Push, Day",Bench Press (Barbell),normal,185,5',
      '2026-10-17,"Push, Day",Running,,,,3.1,1500',
    ])
  })

  it('keeps a workout without sets as one row', () => {
    expect(lines(workoutsCsv([workout({ name: 'Outdoor Run' })], names))[1]).toBe('2026-10-17,Outdoor Run')
  })
})

describe('foodLogCsv and weighInsCsv', () => {
  it('writes each entry as stored, unknown micros empty', () => {
    const entry: FoodEntry = { id: 'f', date: '2026-10-17', meal: 'snack', name: 'Greek Yogurt', brand: 'Chobani', serving: '1 cup (227 g)', servings: 1.5, calories: 150, protein: 20, carbs: 9, fat: 4, sugar: 7, source: 'search' }
    const [header, row] = lines(foodLogCsv([entry]))
    expect(row).toBe('2026-10-17,snack,Greek Yogurt,1 cup (227 g),1.5,150,20,9,4,,7,,Chobani')
    expect(header).toMatch(/,sodium_mg_per_serving,brand$/) // last, so the columns people know stay where they were
  })

  it('writes weights in pounds', () => {
    expect(weighInsCsv([{ date: '2026-10-17', weight: 182.4 }])).toBe('date,weight_lb\r\n2026-10-17,182.4\r\n')
  })
})
