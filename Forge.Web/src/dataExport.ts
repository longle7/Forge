import { getAllFoodLog, getExercises, getWeighIns, getWorkouts, type FoodEntry, type WeighIn, type Workout } from './api'
import { localDate, workoutDay } from './dates'
import { shareFiles } from './shareCard'
import { isCardioSet } from './workouts'

// Settings → Export My Data: your workouts, food log, and weigh-ins as CSV files for Numbers, Excel, or Google Sheets.
// Weights are pounds, as stored.

type Cell = string | number | null | undefined

/** Rows as CSV: a cell with a comma, quote, or line break is quoted, its quotes doubled; a missing value is empty. */
export function toCsv(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    const text = value == null ? '' : String(value)
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** One row per set. A workout without sets (a Watch session from Apple Health) is one row, so it isn't lost. */
export function workoutsCsv(workouts: Workout[], names: Map<number, string>): string {
  const header = ['date', 'workout', 'exercise', 'set_kind', 'weight_lb', 'reps', 'distance_mi', 'duration_seconds']
  const rows = workouts.flatMap((w): Cell[][] => {
    const day = workoutDay(w)
    if (!w.sets.length) return [[day, w.name]]
    return w.sets.map((s) =>
      isCardioSet(s)
        ? [day, w.name, names.get(s.exerciseId), '', '', '', s.distance, s.durationSeconds]
        : [day, w.name, names.get(s.exerciseId), s.kind ?? 'normal', s.weight, s.reps],
    )
  })
  return toCsv([header, ...rows])
}

/** One row per food logged, its nutrition per serving as stored (multiply by servings for what you ate). */
export function foodLogCsv(entries: FoodEntry[]): string {
  const header = ['date', 'meal', 'food', 'serving', 'servings', 'calories_per_serving', 'protein_g_per_serving', 'carbs_g_per_serving', 'fat_g_per_serving', 'fiber_g_per_serving', 'sugar_g_per_serving', 'sodium_mg_per_serving']
  return toCsv([header, ...entries.map((f) => [f.date, f.meal, f.name, f.serving, f.servings, f.calories, f.protein, f.carbs, f.fat, f.fiber, f.sugar, f.sodium])])
}

export const weighInsCsv = (weighIns: WeighIn[]) => toCsv([['date', 'weight_lb'], ...weighIns.map((w) => [w.date, w.weight])])

/** Reads everything and hands the three files to the share sheet (iPhone app) or downloads them (website). */
export async function exportMyData(): Promise<void> {
  const [workouts, exercises, food, weighIns] = await Promise.all([getWorkouts(), getExercises(), getAllFoodLog(), getWeighIns()])
  const names = new Map(exercises.map((e) => [e.id, e.name]))
  const today = localDate(new Date())
  // The byte order mark tells Excel the file is UTF-8, so a food like "Café au lait" doesn't come out garbled.
  const csv = (name: string, text: string) => new File(['﻿', text], `forge-${name}-${today}.csv`, { type: 'text/csv' })
  await shareFiles(
    [csv('workouts', workoutsCsv(workouts, names)), csv('food-log', foodLogCsv(food)), csv('weigh-ins', weighInsCsv(weighIns))],
    "Couldn't export your data. Please try again.",
  )
}
