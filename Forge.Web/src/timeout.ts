import type { FoodEntry, Habit, PlanDay, Profile, TimeOutPlan, UnlockRules, WeighIn, Workout } from './api'
import { today as habitsToday } from './habits'
import { isRestDay, planFor, workedOut } from './plan'
import { formatDuration, plural } from './workouts'

/**
 * Blocking apps needs Apple's Family Controls in the build's signing (docs/family-controls-request.md). Turned off, its
 * tab is Habits, and nothing mentions Time Out; plans already saved stay in your data.
 */
export const TIME_OUT: boolean = true

/** What today looks like, as far as Time Out's goals go. */
export interface TodaySoFar {
  planName: string | undefined // today's planned workout, if any
  restDay: boolean // you have a weekly plan, and today isn't in it
  workedOut: boolean
  meals: number // breakfast, lunch, dinner, and snacks with something logged
  weighedIn: boolean
  habitsDue?: number // habits scheduled today
  habitsDone?: number
}

/** TodaySoFar from what's loaded (anything still loading counts as nothing yet). */
export function todaySoFar(
  { plan, workouts, food, weighIns, habits }: { plan?: PlanDay[]; workouts?: Workout[]; food?: FoodEntry[]; weighIns?: WeighIn[]; habits?: Habit[] },
  today: string,
): TodaySoFar {
  const { due, done } = habitsToday(habits, today)
  return {
    planName: planFor(plan, today)?.name,
    restDay: isRestDay(plan, today),
    workedOut: workedOut(workouts, today),
    meals: new Set((food ?? []).map((e) => e.meal)).size,
    weighedIn: (weighIns ?? []).some((w) => w.date === today),
    habitsDue: due.length,
    habitsDone: done,
  }
}

export interface UnlockGoal {
  id: 'workout' | 'meals' | 'weighIn' | 'habits'
  label: string
  met: boolean
}

/**
 * Today's Time Out goals: what has to be done before your chosen apps unlock. A rest day counts as a done workout;
 * with no weekly plan at all, any workout counts.
 */
export function unlockGoals(rules: UnlockRules, today: TodaySoFar): UnlockGoal[] {
  const goals: UnlockGoal[] = []
  if (rules.unlockAfterWorkout) {
    goals.push(
      today.restDay
        ? { id: 'workout', label: 'Rest day: no workout needed', met: true }
        : { id: 'workout', label: today.planName ? `Finish ${today.planName}` : 'Work out', met: today.workedOut },
    )
  }
  if (rules.unlockAfterMeals > 0) {
    const n = rules.unlockAfterMeals
    goals.push({ id: 'meals', label: `Log ${plural(n, 'meal')} (${Math.min(today.meals, n)} of ${n})`, met: today.meals >= n })
  }
  if (rules.unlockAfterWeighIn) goals.push({ id: 'weighIn', label: 'Weigh in', met: today.weighedIn })
  if (rules.unlockAfterHabits) {
    const [done, due] = [today.habitsDone ?? 0, today.habitsDue ?? 0]
    goals.push(due === 0 ? { id: 'habits', label: 'No habits due today', met: true } : { id: 'habits', label: `Finish today's habits (${done} of ${due})`, met: done >= due })
  }
  return goals
}

/** Unlocked when every goal is met (with no goals, nothing is locked). */
export const isUnlocked = (goals: UnlockGoal[]) => goals.every((g) => g.met)

/** A daily limit as words: "1h 30m a day". */
export const limitLabel = (minutes: number) => `${formatDuration(minutes * 60_000)} a day`

/**
 * A plan's line under its name: locked or not (by its goals), how many apps it blocks, and its daily limit. With a limit
 * it only says the goals are done: the limit may have blocked the apps again, which only the iPhone knows.
 */
export function planSummary(plan: TimeOutPlan, goals: UnlockGoal[]): string {
  const state = goals.length === 0 ? 'No goals' : !isUnlocked(goals) ? 'Locked' : plan.dailyLimitMinutes ? 'Goals done' : 'Unlocked'
  const apps = plan.appCount ? `${plan.appCount} chosen` : 'No apps chosen'
  return [state, apps, plan.dailyLimitMinutes && `Limit ${limitLabel(plan.dailyLimitMinutes)}`].filter(Boolean).join(' · ')
}

/**
 * Before plans, Time Out's goals were in your profile: they become your first plan, with no apps chosen yet. Used when
 * there's no saved list of plans at all (the first launch with plans, or a backup from before them); none if no goal
 * was set.
 */
export function plansFromProfile(profile: Profile | null): TimeOutPlan[] {
  if (!profile) return []
  const { unlockAfterWorkout, unlockAfterMeals, unlockAfterWeighIn, unlockAfterHabits } = profile
  const goals = { unlockAfterWorkout, unlockAfterMeals, unlockAfterWeighIn, unlockAfterHabits: unlockAfterHabits ?? false }
  return unlockAfterWorkout || unlockAfterMeals > 0 || unlockAfterWeighIn || unlockAfterHabits ? [{ id: 'time-out', name: 'Time Out', goals, appCount: 0 }] : []
}
