import { getAllFoodLog, getExercises, getWeighIns, getWorkouts, type FoodEntry, type WeighIn, type Workout } from './api'
import { localDate, workoutDay } from './dates'
import { healthRestored } from './health'
import { shareFiles } from './shareCard'
import { COLLECTIONS, get, set, type Data } from './store'
import { plansFromProfile } from './timeout'
import { isCardioSet } from './workouts'

// Settings → Back Up All Data: everything you've logged (not settings or your Claude key), as one file that Restore from Backup reads back.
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

// A backup is every collection as it's stored, plus a format number: change BACKUP_FORMAT (and teach readBackup the
// old one) if the shape of a collection ever changes, so an old file is never read as the new shape.
const BACKUP_FORMAT = 1

export interface Backup {
  forgeBackup: number
  date: string // when it was made, ISO
  data: Data
}

export const makeBackup = (date = new Date()): Backup => ({
  forgeBackup: BACKUP_FORMAT,
  date: date.toISOString(),
  data: Object.fromEntries(COLLECTIONS.map((name) => [name, get(name)])) as unknown as Data,
})

/** Hands the backup file to the share sheet (Save to Files, iCloud Drive, …) or downloads it (website). */
export async function backUpAllData(): Promise<void> {
  const file = new File([JSON.stringify(makeBackup())], `forge-backup-${localDate(new Date())}.json`, { type: 'application/json' })
  await shareFiles([file], "Couldn't back up your data. Please try again.")
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// The fields pages rely on in each collection's records (ids, dates, lists they loop over, numbers they add up), so a
// broken file is turned away here instead of crashing a page after it's restored. Optional fields aren't checked.
type Kind = 'string' | 'number' | 'boolean' | 'array' | 'record'
const FIELDS: Record<keyof Data, Record<string, Kind>> = {
  exercises: { id: 'number', name: 'string', muscleGroup: 'string' },
  workouts: { id: 'string', name: 'string', startedAt: 'string', finishedAt: 'string', sets: 'array' },
  profile: { calorieGoal: 'number', proteinGoal: 'number', carbsGoal: 'number', fatGoal: 'number' },
  plan: { dayOfWeek: 'number', name: 'string', exercises: 'array' },
  habits: { id: 'string', name: 'string', dailyTarget: 'number', days: 'number', createdAt: 'string', checks: 'array' },
  weighIns: { date: 'string', weight: 'number' },
  activity: { date: 'string', kcal: 'number' },
  maxes: { id: 'string', exerciseId: 'number', date: 'string', weight: 'number', reps: 'number' },
  foodLog: { id: 'string', date: 'string', meal: 'string', name: 'string', serving: 'string', servings: 'number', calories: 'number', protein: 'number', carbs: 'number', fat: 'number' },
  savedMeals: { id: 'string', name: 'string', items: 'array' },
  routines: { id: 'string', name: 'string', sets: 'array' },
  timeoutPlans: { id: 'string', name: 'string', goals: 'record', appCount: 'number' },
}

const hasFields = (record: unknown, fields: Record<string, Kind>) =>
  isRecord(record) &&
  Object.entries(fields).every(([field, kind]) => {
    const value = record[field]
    // A number that's too big for JSON (1e999) parses as Infinity, which is saved as null.
    return kind === 'array' ? Array.isArray(value) : kind === 'record' ? isRecord(value) : kind === 'number' ? Number.isFinite(value) : typeof value === kind
  })

/**
 * A backup file's contents, checked before anything is replaced: the right format, and each collection a list of
 * records with the fields in FIELDS (your goals: one record, or none). Throws, saying what's wrong, for anything else.
 */
export function readBackup(text: string): Backup {
  const damaged = new Error("This file isn't a Forge backup, or it's damaged. Nothing was changed.")
  let backup: unknown
  try {
    backup = JSON.parse(text)
  } catch {
    throw damaged
  }
  if (!isRecord(backup) || !('forgeBackup' in backup)) throw damaged
  const { forgeBackup, date, data } = backup as Partial<Backup>
  if (typeof forgeBackup === 'number' && forgeBackup > BACKUP_FORMAT) throw new Error('This backup is from a newer version of Forge. Update Forge, then restore it. Nothing was changed.')
  if (forgeBackup !== BACKUP_FORMAT || typeof date !== 'string' || Number.isNaN(Date.parse(date)) || !isRecord(data)) throw damaged
  const collectionFits = (name: keyof Data) => {
    const value: unknown = data[name]
    const fits = (record: unknown) => hasFields(record, FIELDS[name])
    return name === 'profile' ? value === null || fits(value) : Array.isArray(value) && value.every(fits)
  }
  // A backup from before Time Out plans has none: its first plan is made from its profile, as at the first launch.
  const beforePlans = (name: keyof Data) => name === 'timeoutPlans' && data[name] === undefined
  if (!COLLECTIONS.every((name) => beforePlans(name) || collectionFits(name))) throw damaged
  return { forgeBackup, date, data: { ...data, timeoutPlans: data.timeoutPlans ?? plansFromProfile(data.profile) } }
}

/** Replaces everything on this phone with the backup's, or, if it can't all be saved (phone full), nothing. */
export async function restoreBackup({ data }: Backup): Promise<void> {
  const before = makeBackup().data
  try {
    await Promise.all(COLLECTIONS.map((name) => set(name, data[name])))
  } catch (error) {
    // Never half the backup and half what was there: put back what was there.
    await Promise.allSettled(COLLECTIONS.map((name) => set(name, before[name])))
    throw error
  }
  healthRestored(data.workouts)
}
