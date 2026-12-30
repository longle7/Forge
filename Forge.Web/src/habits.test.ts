import { expect, it } from 'vitest'
import type { Habit } from './api'
import { completion, countOn, daysLabel, doneOn, FIRST_REMINDER_ID, habitReminders, habitStreak, scheduledOn, today, withCount } from './habits'

// Made Thursday, Oct 1, 2026. Water: 8 a day, every day. Gym-days stretch: Mon/Wed/Fri.
const water: Habit = {
  id: 'w',
  name: 'Water',
  emoji: '💧',
  dailyTarget: 8,
  days: 127,
  archived: false,
  createdAt: new Date(2026, 9, 1, 8).toISOString(),
  checks: [
    { date: '2026-10-06', count: 8 },
    { date: '2026-10-07', count: 8 },
    { date: '2026-10-08', count: 8 },
    { date: '2026-10-09', count: 5 }, // short of 8
    { date: '2026-10-10', count: 8 },
    { date: '2026-10-11', count: 8 },
  ],
}
const stretch: Habit = { ...water, id: 's', name: 'Stretch', dailyTarget: 1, days: 0b0101010, checks: [{ date: '2026-10-05', count: 1 }, { date: '2026-10-07', count: 1 }] }

it('counts and done-ness per day, against the daily target', () => {
  expect(countOn(water, '2026-10-09')).toBe(5)
  expect(doneOn(water, '2026-10-09')).toBe(false)
  expect(doneOn(water, '2026-10-10')).toBe(true)
  expect(countOn(water, '2026-10-12')).toBe(0)
})

it('is scheduled on its weekdays, from the day it was made', () => {
  expect(scheduledOn(stretch, '2026-10-05')).toBe(true) // Monday
  expect(scheduledOn(stretch, '2026-10-06')).toBe(false) // Tuesday
  expect(scheduledOn(water, '2026-09-30')).toBe(false) // before it existed
})

it('streaks count back from today, waiting on today, skipping unscheduled days', () => {
  expect(habitStreak(water, '2026-10-11')).toBe(2) // 10/10 and 10/11; 10/9 fell short
  expect(habitStreak(water, '2026-10-12')).toBe(2) // today not done yet: doesn't break it
  // Stretch: Wed 10/7 ✓, Fri 10/9 ✗ → on Sat the streak is 0; Mon 10/5 and Wed 10/7 count back from Thursday.
  expect(habitStreak(stretch, '2026-10-08')).toBe(2)
  expect(habitStreak(stretch, '2026-10-10')).toBe(0)
})

// Regression: a new target or other weekdays counted for every day before the change, too, and a long streak was gone.
it('goes by the target and weekdays each day had', () => {
  const since = (day: string, was: { dailyTarget: number; days: number }) => ({ before: [{ until: day, ...was }] })
  const harder = { ...water, dailyTarget: 10, ...since('2026-10-11', water) }
  expect(doneOn(harder, '2026-10-10')).toBe(true) // 8 of 8 then
  expect(habitStreak(harder, '2026-10-11')).toBe(1) // 8 of 10 today, not done yet
  const easier = { ...water, dailyTarget: 5, ...since('2026-10-11', water) }
  expect(habitStreak(easier, '2026-10-11')).toBe(2) // 5 of 8 on 10/9 was short, and still is
  const daily = { ...stretch, days: 127, ...since('2026-10-08', stretch) }
  expect(habitStreak(daily, '2026-10-08')).toBe(2) // Tuesday 10/6 wasn't one of its days yet
  expect(completion(daily, '2026-10-05', '2026-10-09')).toEqual({ done: 2, scheduled: 3 })
  // Twice changed: 10/6 to 10/8 went by the first rule, 10/9 by the second.
  const twice = { ...water, dailyTarget: 1, before: [{ until: '2026-10-09', dailyTarget: 9, days: 127 }, { until: '2026-10-10', dailyTarget: 5, days: 127 }] }
  expect(['2026-10-08', '2026-10-09', '2026-10-10'].map((day) => doneOn(twice, day))).toEqual([false, true, true])
})

it('today lists active scheduled habits and how many are done', () => {
  expect(today([water, stretch, { ...water, id: 'old', archived: true }], '2026-10-12')).toMatchObject({ due: [water, stretch], done: 0 })
  expect(today([water, stretch], '2026-10-11').done).toBe(1) // Sunday: only water is due, and it's done
})

it('completion is done of scheduled days in a range', () => {
  expect(completion(water, '2026-10-06', '2026-10-11')).toEqual({ done: 5, scheduled: 6 })
  expect(completion(water, '2026-10-06', '2026-10-12')).toEqual({ done: 5, scheduled: 6 }) // today, not done yet, left out
})

it('daysLabel names the schedule', () => {
  expect(daysLabel(127)).toBe('Every day')
  expect(daysLabel(0b0111110)).toBe('Weekdays')
  expect(daysLabel(0b0101010)).toBe('Mon, Wed, Fri')
})

it('reminds on each due day of the next week, skipping today once done or once past', () => {
  // Monday, Oct 12, 2026, 9 am. Stretch (Mon/Wed/Fri) at 8 pm: today, Wed, Fri, then next Mon is 7 days out.
  const now = new Date(2026, 9, 12, 9)
  const reminders = habitReminders([water, stretch], { s: '20:00' }, now)
  expect(reminders.map((r) => r.at)).toEqual([new Date(2026, 9, 12, 20), new Date(2026, 9, 14, 20), new Date(2026, 9, 16, 20)])
  expect(reminders[0]).toMatchObject({ title: '💧 Stretch', body: 'Not done yet today.' })

  expect(habitReminders([withCount(stretch, '2026-10-12', 1)], { s: '20:00' }, now)).toHaveLength(2) // done today
  expect(habitReminders([stretch], { s: '08:00' }, now)).toHaveLength(2) // today's 8 am is past
  expect(habitReminders([{ ...stretch, archived: true }], { s: '20:00' }, now)).toEqual([])
  expect(habitReminders([water], { s: '20:00' }, now)).toEqual([]) // no time set
})

it('gives each habit a stable reminder id per weekday, clear of the rest timer', () => {
  const now = new Date(2026, 9, 12, 9)
  const ids = (n: Date) => habitReminders([water, stretch], { w: '07:30', s: '20:00' }, n).map((r) => r.id)
  expect(new Set(ids(now)).size).toBe(ids(now).length)
  expect(Math.min(...ids(now))).toBeGreaterThanOrEqual(FIRST_REMINDER_ID)
  expect(Math.max(...ids(now))).toBeLessThan(2 ** 31)
  // A week later the same weekdays get the same ids, so rescheduling replaces rather than doubles them.
  expect(ids(new Date(2026, 9, 19, 9)).sort()).toEqual(ids(now).sort())
})
