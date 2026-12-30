import type { Habit } from './api'
import { readJson, write } from './cache'
import { addDays, DAY_NAMES, localDate, parseDateTime, weekday } from './dates'

export const EVERY_DAY = 127

/** What a habit asked for on `day`, its target and weekdays: changing them leaves the days before as they were. */
const askedOn = (habit: Habit, day: string) => habit.before?.find((b) => day < b.until) ?? habit

/** Whether a habit is for that day: one of its weekdays, and not before it was made. */
export const scheduledOn = (habit: Habit, day: string) => (askedOn(habit, day).days & (1 << weekday(day))) !== 0 && day >= localDate(new Date(habit.createdAt))

/** How many times it was done that day. */
export const countOn = (habit: Habit, day: string) => habit.checks.find((c) => c.date === day)?.count ?? 0

export const doneOn = (habit: Habit, day: string) => countOn(habit, day) >= askedOn(habit, day).dailyTarget

/** The habit with that day's count set to `count`: a tap, before it's saved. */
export const withCount = (habit: Habit, day: string, count: number): Habit => ({ ...habit, checks: [...habit.checks.filter((c) => c.date !== day), { date: day, count }] })

/**
 * Scheduled days in a row it was done, counting back from today. Today only adds once it's done (it isn't missed
 * yet); days it isn't scheduled are skipped, never break it.
 */
export function habitStreak(habit: Habit, today: string): number {
  let count = 0
  const start = localDate(new Date(habit.createdAt))
  for (let day = today; day >= start; day = addDays(day, -1)) {
    if (!scheduledOn(habit, day)) continue
    if (doneOn(habit, day)) count++
    else if (day !== today) break
  }
  return count
}

/** The active habits for today, and how many are done. */
export function today(habits: Habit[] | undefined, day: string) {
  const due = (habits ?? []).filter((h) => !h.archived && scheduledOn(h, day))
  return { due, done: due.filter((h) => doneOn(h, day)).length }
}

/** Days it was done of the days it was scheduled, from `from` through `to` (today counts only once done). */
export function completion(habit: Habit, from: string, to: string): { done: number; scheduled: number } {
  let done = 0
  let scheduled = 0
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (!scheduledOn(habit, day)) continue
    const hit = doneOn(habit, day)
    if (day === to && !hit) continue
    scheduled++
    if (hit) done++
  }
  return { done, scheduled }
}

/** "Every day", "Weekdays", "Weekends", or "Mon, Wed, Fri". */
export function daysLabel(days: number): string {
  if ((days & EVERY_DAY) === EVERY_DAY) return 'Every day'
  if (days === 0b0111110) return 'Weekdays'
  if (days === 0b1000001) return 'Weekends'
  return DAY_NAMES.filter((_, i) => days & (1 << i)).map((name) => name.slice(0, 3)).join(', ')
}

// ponytail: reminder times are kept on this phone only, so another phone has none; move them to Habit if that matters.
export const REMINDERS_KEY = 'forge.habitReminders'

/** Each habit's daily reminder time ("08:30"), by habit id; a habit without one has no reminder. */
export const loadReminders = () => readJson<Record<string, string>>(REMINDERS_KEY) ?? {}

/** Sets a habit's reminder time; '' clears it. */
export function saveReminder(habitId: string, time: string) {
  const reminders = loadReminders()
  if (time) reminders[habitId] = time
  else delete reminders[habitId]
  write(REMINDERS_KEY, JSON.stringify(reminders))
}

/**
 * The reminders to schedule from `now`: for each active habit with a time, one on each of its days in the next week,
 * except a day it's already done (today, once checked off) or a time already past. Scheduled a week ahead as one-offs,
 * not repeating, so checking it off can take back just today's.
 */
export function habitReminders(habits: Habit[], reminders: Record<string, string>, now: Date): { id: number; title: string; body: string; at: Date }[] {
  const today = localDate(now)
  return habits.flatMap((habit) => {
    const time = reminders[habit.id]
    if (!time || habit.archived) return []
    return Array.from({ length: 7 }, (_, i) => addDays(today, i))
      .filter((day) => scheduledOn(habit, day) && !doneOn(habit, day))
      .map((day) => ({ id: reminderId(habit.id, day), title: `${habit.emoji} ${habit.name}`.trim(), body: 'Not done yet today.', at: parseDateTime(day, time) }))
      .filter((reminder) => reminder.at > now)
  })
}

/** Reminders' notification ids start here, clear of the rest timer's (notify.ts). */
export const FIRST_REMINDER_ID = 1000

/**
 * A notification id for a habit's reminder that day: the same each week, so rescheduling replaces it. Ids are whole
 * numbers, so the habit's id is hashed: two habits sharing one is a 1-in-100-million chance.
 */
function reminderId(habitId: string, day: string) {
  let hash = 0
  for (const c of habitId) hash = (hash * 31 + c.charCodeAt(0)) % 100_000_000
  return FIRST_REMINDER_ID + hash * 7 + weekday(day) // under 2^31, the most an id can be
}

/** Ideas for a first habit. */
export const SUGGESTIONS: { name: string; emoji: string; dailyTarget: number }[] = [
  { name: 'Water', emoji: '💧', dailyTarget: 8 },
  { name: '10k steps', emoji: '👟', dailyTarget: 1 },
  { name: 'Stretch', emoji: '🧘', dailyTarget: 1 },
  { name: 'Read', emoji: '📖', dailyTarget: 1 },
  { name: 'Sleep by 11', emoji: '🌙', dailyTarget: 1 },
  { name: 'Vitamins', emoji: '💊', dailyTarget: 1 },
]
