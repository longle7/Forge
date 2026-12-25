import { describe, expect, it } from 'vitest'
import type { Workout, WorkoutSet } from './api'
import { cardStats, fitList, fitText, heartRateLine, liftText, setsText, workoutText } from './shareCard'

// Every character is half the font size wide.
const measure = (text: string, size: number) => text.length * size * 0.5

// Times are local (1 pm), so each workout falls on the day it says in every time zone.
const workout = (fields: Partial<Workout>): Workout => ({
  id: 'w',
  name: 'Push Day',
  startedAt: new Date(2026, 9, 17, 13, 0).toISOString(),
  finishedAt: new Date(2026, 9, 17, 14, 5).toISOString(),
  sets: [],
  ...fields,
})

describe('fitText', () => {
  it('keeps the largest size that fits', () => {
    expect(fitText('Push Day', 1000, 104, 64, measure)).toEqual({ text: 'Push Day', size: 104 })
  })

  it('shrinks in 4 px steps until it fits', () => {
    expect(fitText('Push Day', 8 * 0.5 * 88, 104, 64, measure)).toEqual({ text: 'Push Day', size: 88 })
  })

  it('cuts it short with an ellipsis at the smallest size', () => {
    expect(fitText('Upper Body Power', 6 * 0.5 * 64, 104, 64, measure)).toEqual({ text: 'Upper…', size: 64 })
  })
})

describe('fitList', () => {
  const fits = (text: string) => text.length <= 24

  it('lists them all when they fit', () => {
    expect(fitList(['Bench', 'Squat', 'Row'], fits)).toBe('Bench · Squat · Row')
  })

  it('counts the rest when they don’t', () => {
    expect(fitList(['Bench Press', 'Squat', 'Deadlift', 'Row'], fits)).toBe('Bench Press +3 more')
  })

  it('is empty with nothing to list', () => {
    expect(fitList([], fits)).toBe('')
  })
})

describe('heartRateLine', () => {
  const box = { x: 10, y: 20, width: 100, height: 50 }

  it('runs across the box, the highest reading at the top', () => {
    const line = heartRateLine([{ s: 0, bpm: 100 }, { s: 30, bpm: 160 }, { s: 60, bpm: 130 }], box)
    expect(line).toEqual([[10, 70], [60, 20], [110, 45]])
  })

  it('draws a steady heart rate across the middle', () => {
    expect(heartRateLine([{ s: 0, bpm: 120 }, { s: 30, bpm: 120 }], box)).toEqual([[10, 45], [110, 45]])
  })
})

describe('cardStats', () => {
  it('shows a lifting session’s time, volume, and sets', () => {
    const sets = [{ exerciseId: 1, weight: 135, reps: 8 }, { exerciseId: 1, weight: 145, reps: 6 }]
    expect(cardStats(workout({ sets }))).toEqual([
      { label: 'Time', value: '1h 5m' },
      { label: 'Volume', value: '1,950 lb' },
      { label: 'Sets', value: '2' },
    ])
  })

  it('leaves warm-ups out of the volume and sets', () => {
    const sets: WorkoutSet[] = [{ exerciseId: 1, weight: 95, reps: 10, kind: 'warmup' }, { exerciseId: 1, weight: 135, reps: 8 }]
    expect(cardStats(workout({ sets }))).toEqual([
      { label: 'Time', value: '1h 5m' },
      { label: 'Volume', value: '1,080 lb' },
      { label: 'Sets', value: '1' },
    ])
  })

  it('keeps four tiles, the Watch’s calories before its heart rate', () => {
    const sets = [{ exerciseId: 1, weight: 135, reps: 8 }]
    expect(cardStats(workout({ sets, activeCalories: 312.4, avgHeartRate: 128 })).map((s) => s.label)).toEqual(['Time', 'Volume', 'Sets', 'Active calories'])
  })

  it('shows a Watch run’s distance, calories, and heart rate', () => {
    const run = workout({ sets: [{ exerciseId: 36, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1620 }], activeCalories: 340, avgHeartRate: 152, source: 'health' })
    expect(cardStats(run)).toEqual([
      { label: 'Time', value: '1h 5m' },
      { label: 'Distance', value: '3.1 mi' },
      { label: 'Active calories', value: '340 kcal' },
      { label: 'Avg heart rate', value: '152 bpm' },
    ])
  })
})

describe('setsText', () => {
  const set = (weight: number, reps: number, fields: Partial<WorkoutSet> = {}): WorkoutSet => ({ exerciseId: 1, weight, reps, ...fields })

  it('collapses equal sets in a row', () => {
    expect(setsText([set(185, 5), set(185, 5), set(185, 5)])).toBe('3×5 @ 185 lb')
  })

  it('lists the reps for one weight', () => {
    expect(setsText([set(95, 8), set(95, 8), set(95, 7)])).toBe('95 lb × 8, 8, 7')
  })

  it('lists each weight in turn, leaving warm-ups out', () => {
    expect(setsText([set(95, 10, { kind: 'warmup' }), set(135, 5), set(135, 5), set(155, 3)])).toBe('2×5 @ 135 lb, 155 lb × 3')
  })

  it('shows bodyweight sets by their reps', () => {
    expect(setsText([set(0, 10), set(0, 10)])).toBe('2×10')
    expect(setsText([set(0, 10), set(0, 8)])).toBe('10, 8 reps')
  })

  it('shows each cardio set in full', () => {
    expect(setsText([set(0, 0, { distance: 3.1, durationSeconds: 1620 })])).toBe('3.1 mi · 27:00 · 8:42 /mi')
  })

  it('marks a PR', () => {
    const pr = set(205, 1)
    expect(setsText([set(185, 5), pr], new Set([pr]))).toBe('185 lb × 5, 205 lb × 1 (PR)')
  })

  it('is empty with only warm-ups', () => {
    expect(setsText([set(95, 10, { kind: 'warmup' })])).toBe('')
  })
})

describe('workoutText', () => {
  const names = new Map([[1, 'Bench Press'], [2, 'Overhead Press'], [36, 'Run']])

  it('sums up a workout, one exercise to a line', () => {
    const pr: WorkoutSet = { exerciseId: 1, weight: 185, reps: 5 }
    const sets: WorkoutSet[] = [
      { exerciseId: 1, weight: 95, reps: 10, kind: 'warmup' },
      { exerciseId: 1, weight: 185, reps: 5 },
      { exerciseId: 1, weight: 185, reps: 5 },
      pr,
      { exerciseId: 2, weight: 95, reps: 8 },
      { exerciseId: 2, weight: 95, reps: 7 },
      { exerciseId: 36, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1620 },
    ]
    expect(workoutText(workout({ sets }), names, new Set([pr]))).toBe(
      ['Push Day · Sat, Oct 17 · 1h 5m', 'Bench Press: 3×5 @ 185 lb (PR)', 'Overhead Press: 95 lb × 8, 7', 'Run: 3.1 mi · 27:00 · 8:42 /mi', '4,200 lb · 3.1 mi · 1 PR', '— Forge'].join('\n'),
    )
  })

  it('leaves out an exercise of only warm-ups', () => {
    const sets: WorkoutSet[] = [{ exerciseId: 1, weight: 95, reps: 10, kind: 'warmup' }]
    expect(workoutText(workout({ sets }), names, new Set())).toBe('Push Day · Sat, Oct 17 · 1h 5m\n— Forge')
    expect(workoutText(workout({ sets, startedLocal: '2026-10-16T21:30' }), names, new Set())).toContain('Fri, Oct 16') // done in another zone
  })
})

describe('liftText', () => {
  const session = (day: number, sets: [number, number][]) =>
    workout({ id: `w${day}`, startedAt: new Date(2026, 11, day, 13).toISOString(), sets: sets.map(([weight, reps]) => ({ exerciseId: 1, weight, reps })) })

  it('lists the last 5 sessions oldest first, then the best set and estimated max', () => {
    const workouts = [11, 9, 7, 5, 3, 1].map((day) => session(day, day === 1 ? [[205, 1]] : [[185, 5], [185, 5], [185, 5]])) // newest first
    expect(liftText(workouts, 1, 'Bench Press', [])).toBe(
      ['Bench Press', 'Dec 3: 3×5 @ 185 lb', 'Dec 5: 3×5 @ 185 lb', 'Dec 7: 3×5 @ 185 lb', 'Dec 9: 3×5 @ 185 lb', 'Dec 11: 3×5 @ 185 lb', 'Best 185 lb × 5 · Est. 1RM 216 lb', '— Forge'].join('\n'),
    )
  })

  it('counts a tested max toward the estimate', () => {
    expect(liftText([session(11, [[185, 5]])], 1, 'Bench Press', [{ id: 't', exerciseId: 1, date: '2026-12-01', weight: 235, reps: 1 }])).toBe(
      ['Bench Press', 'Dec 11: 185 lb × 5', 'Best 185 lb × 5 · Est. 1RM 235 lb', '— Forge'].join('\n'),
    )
  })
})
