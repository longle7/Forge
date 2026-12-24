import type { PlanDay, Workout } from './api'
import { localDate, weekday, workoutDay } from './dates'

/** Whether a weekday's plan counted on `day`: it was planned by then, and wasn't a rest day again yet. */
export const counted = (p: PlanDay, day: string) => !(p.createdAt && localDate(new Date(p.createdAt)) > day) && !(p.until && p.until <= day)

/** The weekdays planned on `day`, by the plan as it was then. */
export const planOn = (plan: PlanDay[] | undefined, day: string) => (plan ?? []).filter((p) => counted(p, day))

/** The plan for a day: its weekday's planned workout, or undefined on a rest day. */
export const planFor = (plan: PlanDay[] | undefined, day: string) => plan?.find((p) => p.dayOfWeek === weekday(day) && counted(p, day))

/** There was a weekly plan on `day`, and that weekday wasn't in it. */
export const isRestDay = (plan: PlanDay[] | undefined, day: string) => planOn(plan, day).length > 0 && !planFor(plan, day)

const NO_PLAN: PlanDay[] = []
/** The plan to show: none once every weekday is a rest day again, as before the first one. (Streaks still go by its past.) */
export const planToShow = (plan: PlanDay[] | undefined) => (plan?.some((p) => !p.until) ? plan : NO_PLAN)

/** Whether you finished a workout on `day`. */
export const workedOut = (workouts: Workout[] | undefined, day: string) => (workouts ?? []).some((w) => workoutDay(w) === day)
