import type { PlanChange, PlanDay, Workout } from './api'
import { localDate, weekday, weekDays, workoutDay } from './dates'

/** Whether a weekday's plan counted on `day`: it was planned by then, and wasn't a rest day again yet. */
export const counted = (p: PlanDay, day: string) => !(p.createdAt && localDate(new Date(p.createdAt)) > day) && !(p.until && p.until <= day)

/** The weekdays planned on `day`, by the plan as it was then. */
export const planOn = (plan: PlanDay[] | undefined, day: string) => (plan ?? []).filter((p) => counted(p, day))

/** A day's usual workout, whatever was changed: its weekday's. `dayOfWeek` spares working it out again. */
export const usualPlan = (plan: PlanDay[] | undefined, day: string, dayOfWeek = weekday(day)) => plan?.find((p) => p.dayOfWeek === dayOfWeek && counted(p, day))

/** The plan for a day: the workout moved to it, else its usual one unless that was moved away; undefined on a rest day. */
export function planFor(plan: PlanDay[] | undefined, day: string, dayOfWeek = weekday(day)): PlanDay | undefined {
  const usual = usualPlan(plan, day, dayOfWeek)
  return plan?.find((p) => p.movedTo?.includes(day) && counted(p, day)) ?? (usual?.movedFrom?.includes(day) ? undefined : usual)
}

/** Whether a day was changed from the usual plan. */
export const isChanged = (plan: PlanDay[] | undefined, day: string) => !!plan?.some((p) => counted(p, day) && (p.movedTo?.includes(day) || p.movedFrom?.includes(day)))

/** There was a weekly plan on `day`, and that weekday wasn't in it. */
export const isRestDay = (plan: PlanDay[] | undefined, day: string) => planOn(plan, day).length > 0 && !planFor(plan, day)

const NO_PLAN: PlanDay[] = []
/** The plan to show: none once every weekday is a rest day again, as before the first one. (Streaks still go by its past.) */
export const planToShow = (plan: PlanDay[] | undefined) => (plan?.some((p) => !p.until) ? plan : NO_PLAN)

/** Whether you finished a workout on `day`. */
export const workedOut = (workouts: Workout[] | undefined, day: string) => (workouts ?? []).some((w) => workoutDay(w) === day)

/** The plan with single days changed. */
export function withChanges(plan: PlanDay[], changes: PlanChange[]): PlanDay[] {
  const changed = new Set(changes.map((c) => c.date))
  const without = (days: string[] = []) => days.filter((day) => !changed.has(day))
  return plan.map((p) => {
    if (p.until) return p // over: nothing from today on goes by it
    const usual = (c: PlanChange) => weekday(c.date) === p.dayOfWeek
    const movedTo = changes.filter((c) => c.dayOfWeek === p.dayOfWeek && !usual(c))
    const movedFrom = changes.filter((c) => c.dayOfWeek !== p.dayOfWeek && usual(c))
    return { ...p, movedTo: [...without(p.movedTo), ...movedTo.map((c) => c.date)], movedFrom: [...without(p.movedFrom), ...movedFrom.map((c) => c.date)] }
  })
}

/**
 * `changes`, and a day still ahead that an earlier swap emptied gets its workout back if they leave it out of the week:
 * resting after all puts back the workout you'd moved to today.
 */
function andPutBack(plan: PlanDay[], today: string, changes: PlanChange[]): PlanChange[] {
  const changed = withChanges(plan, changes)
  const week = weekDays(today)
  const shown = week.map((day) => planFor(changed, day)?.dayOfWeek)
  const emptied = week.filter((day) => day > today && !planFor(changed, day) && usualPlan(changed, day) && !shown.includes(weekday(day)))
  return [...changes, ...emptied.map((date) => ({ date, dayOfWeek: weekday(date) }))]
}

/** The changes that make today a rest day. */
export const restChanges = (plan: PlanDay[], today: string) => andPutBack(plan, today, [{ date: today, dayOfWeek: null }])

/** A workout to do today instead, and the changes that make it so. `swapsWith` is the day that gets one in return. */
export interface PlanOption {
  plan: PlanDay
  swapsWith?: string
  changes: PlanChange[]
}

/**
 * This week's other workouts, to do today instead, each once. One still ahead swaps days with today's (from a rest day,
 * it leaves a rest day behind). One from a day that's passed, or that an earlier change left out of the week, is only
 * done today. Days count as already changed, and a workout left out goes to the other day of the next swap, so changing
 * your mind never loses one.
 */
export function changeOptions(plan: PlanDay[], today: string): PlanOption[] {
  const week = weekDays(today)
  const ahead = week.filter((day) => day > today)
  const shown = week.map((day) => planFor(plan, day)?.dayOfWeek)
  const leftOut = [today, ...ahead].map((day) => usualPlan(plan, day)?.dayOfWeek).find((d) => d !== undefined && !shown.includes(d))
  const todays = planFor(plan, today)?.dayOfWeek
  // Swapped off a day that's passed, then left out: given back only when today has nothing of its own to give.
  const swappedOff = week.filter((day) => day < today && isChanged(plan, day) && planFor(plan, day)).map(weekday).find((d) => !shown.includes(d) && plan.some((p) => p.dayOfWeek === d && !p.until))
  const inReturn = leftOut ?? todays ?? swappedOff ?? null

  const offered = new Set([todays])
  const options: PlanOption[] = []
  const offer = (other: PlanDay | undefined, swapsWith?: string) => {
    if (!other || other.until || offered.has(other.dayOfWeek)) return
    offered.add(other.dayOfWeek)
    const change = { date: today, dayOfWeek: other.dayOfWeek }
    options.push({ plan: other, swapsWith, changes: swapsWith ? [change, { date: swapsWith, dayOfWeek: inReturn }] : andPutBack(plan, today, [change]) })
  }
  for (const day of ahead) offer(planFor(plan, day), day)
  for (const other of plan) offer(other)
  return options
}

/**
 * The changes that put today and the rest of this week back to the usual plan. Undefined when nothing's changed, or when
 * one of their usual workouts was moved to a day that's passed: putting it back would have you do it twice.
 */
export function undoChanges(plan: PlanDay[], today: string): PlanChange[] | undefined {
  const week = weekDays(today)
  const days = week.filter((day) => day >= today)
  const passed = week.filter((day) => day < today)
  if (!days.some((day) => isChanged(plan, day))) return undefined
  if (days.some((day) => usualPlan(plan, day)?.movedTo?.some((moved) => passed.includes(moved)))) return undefined
  return days.map((date) => ({ date, dayOfWeek: weekday(date) }))
}
