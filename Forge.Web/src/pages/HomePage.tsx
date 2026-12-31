import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { weeklyStreak } from '../achievements'
import { activityPath, foodLogPath, getActivity, getExercises, getFoodLog, getHabits, getPlan, getProfile, getTimeOutPlans, getWeighIns, getWorkouts } from '../api'
import { Card, Page, primaryButton, Rings, Status } from '../components'
import { dayLabel, localDate, workoutDay } from '../dates'
import { RING } from '../colors'
import { ConnectHealthCard } from '../HealthSettings'
import { Icon } from '../icons'
import { dayBudget, exerciseCalories, formatKcal, remaining, totals, weekChange, weightOn } from '../nutrition'
import { remindHabits } from '../notify'
import { isUnlocked, TIME_OUT, todaySoFar, unlockGoals } from '../timeout'
import { failure, useNow, usePolling } from '../usePolling'
import { WeighInSheet } from '../WeighInSheet'
import { toDisplay, unitLabel } from '../units'
import { filterWorkouts, formatWeight, showWeight } from '../workouts'
import { TodayWorkoutCard } from './WorkoutsPage'

/** Home: today at a glance: your rings, today's workout, calories left, and your weight. */
export default function HomePage() {
  const now = useNow(60_000)
  const today = localDate(now)
  const profile = usePolling(getProfile, '/profile')
  const workouts = usePolling(getWorkouts, '/workouts')
  const plan = usePolling(getPlan, '/plan')
  const food = usePolling(() => getFoodLog(today), foodLogPath(today))
  const weighIns = usePolling(getWeighIns, '/weigh-ins')
  const habits = usePolling(getHabits, '/habits')
  const timeoutPlans = usePolling(getTimeOutPlans, '/timeout-plans')
  const exercises = usePolling(getExercises, '/exercises')
  const activity = usePolling(() => getActivity(today, today), activityPath(today, today))
  const [weighing, setWeighing] = useState(false)
  // Home is where the app opens, so it brings the week of habit reminders up to date (checking one off is on Time Out).
  useEffect(() => {
    if (habits.data) remindHabits(habits.data)
  }, [habits.data])
  const names = new Map(exercises.data?.map((e) => [e.id, e.name]))
  const retry = () => {
    profile.reload()
    workouts.reload()
  }

  const goals = profile.data
  const day = todaySoFar({ plan: plan.data, workouts: workouts.data, food: food.data, weighIns: weighIns.data, habits: habits.data }, today)
  const { planName, restDay, workedOut: done } = day
  const eaten = totals(food.data ?? []).calories
  const weight = weightOn(weighIns.data, today, goals?.startWeight ?? 0)
  const exercise = (workouts.data ?? []).filter((w) => workoutDay(w) === today).reduce((sum, w) => sum + exerciseCalories(w, weight, names), 0)
  const dayGoal = goals && dayBudget({ profile: goals, restDay, weightLb: weight, year: now.getFullYear(), activeKcal: activity.data?.[0]?.kcal, workoutEstimate: exercise })
  const budget = dayGoal ? dayGoal.goal + dayGoal.exercise : 0
  const left = dayGoal && remaining(dayGoal.goal, eaten, dayGoal.exercise)
  const latestWeighIn = weighIns.data?.at(-1)
  const change = weekChange(weighIns.data)
  // The Weight tile's one line (the goal is on Progress): the week's change once there's a weigh-in a week back, else the
  // unit; then the day unless it's today, so an old weigh-in can't pass for today's.
  const weightLine =
    latestWeighIn &&
    [change === undefined ? unitLabel() : `${change > 0 ? '+' : change < 0 ? '−' : '±'}${showWeight(Math.abs(change))} in a week`, latestWeighIn.date !== today && dayLabel(latestWeighIn.date, today)]
      .filter(Boolean)
      .join(' · ')

  // What you logged today, which needn't be what was planned.
  const logged = filterWorkouts(workouts.data ?? [], 'logged', today)[0]
  const moveDetail = logged ? `${logged.name} done` : planName ? `${planName}${done ? ' done' : ' to do'}` : restDay ? 'Rest day' : done ? 'Workout done' : 'No workout yet'
  // The plan sets each week's goal, so the streak waits for it.
  const streakWeeks = workouts.data && plan.data ? weeklyStreak(workouts.data, plan.data, today) : 0
  // Every Time Out plan's goals together, each goal once (one not yet met wins): unlocked once they're all done.
  const unlock = [...new Map(((TIME_OUT && timeoutPlans.data) || []).flatMap((p) => unlockGoals(p.goals, day)).sort((a, b) => Number(b.met) - Number(a.met)).map((g) => [g.id, g])).values()]
  const met = unlock.filter((g) => g.met).length
  const rings = [
    { label: 'Move', value: done || restDay ? 1 : 0, color: RING.move, detail: moveDetail, to: '/workouts', streak: streakWeeks >= 2 ? `${streakWeeks}-week streak` : undefined },
    { label: 'Eat', value: budget ? eaten / budget : 0, color: RING.eat, detail: goals ? `${formatKcal(eaten)} of ${formatKcal(budget)} kcal` : 'Set goal', to: goals ? '/calories' : '/setup' },
    // Unlock joins once Time Out has goals to meet.
    ...(unlock.length
      ? [{ label: 'Unlock', value: met / unlock.length, color: RING.unlock, to: '/timeout', detail: isUnlocked(unlock) ? 'Apps unlocked' : `Locked · ${met} of ${unlock.length} goals` }]
      : []),
  ]

  return (
    <Page
      eyebrow={now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
      title={greeting(now)}
      action={
        <Link to="/settings" aria-label="Settings" className="mb-1 grid size-11 place-items-center rounded-full bg-surface text-coral-ink shadow-[0_1px_2px_rgb(42_31_26/0.06)]">
          <Icon name="person" />
        </Link>
      }
    >
      {/* Hold the Welcome card's place while the profile loads; say so if it can't be read, rather than look brand new. */}
      <Status error={failure(profile) ?? failure(workouts)} loading={profile.data === undefined} rows={1} onRetry={retry} />
      {goals === null && (
        <Card>
          <p className="text-[13px] font-semibold tracking-wide text-coral-ink uppercase">Welcome to Forge</p>
          <p className="mt-0.5 text-[22px] font-bold">Set up your goals</p>
          <p className="text-[15px] text-muted">A minute of details, and Forge works out your daily calories and macros.</p>
          <Link to="/setup" className={`mt-4 ${primaryButton}`}>
            Get Started
          </Link>
        </Card>
      )}
      {/* After setup, so it doesn't crowd the Welcome card. */}
      {goals && <ConnectHealthCard />}

      <Card>
        <div className="flex items-center gap-5">
          <Rings rings={rings} size={112} />
          <ul className="min-w-0 flex-1 space-y-1">
            {rings.map((ring) => (
              <li key={ring.label}>
                <Link to={ring.to} className="-mx-2 block rounded-lg px-2 py-0.5 active:bg-fill">
                  <span className="flex items-center gap-2 text-[15px] font-semibold">
                    <span className="size-2.5 rounded-full" style={{ background: ring.color }} aria-hidden />
                    {ring.label}
                    {/* Beside the label, so a long plan name in the detail can't push it out of sight. */}
                    {ring.streak && <span className="ml-auto text-[13px] text-amber-ink">{ring.streak}</span>}
                  </span>
                  <span className="block truncate pl-[18px] text-[15px] text-muted">{ring.detail}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <TodayWorkoutCard quiet={goals === null} />

      <div className="grid grid-cols-2 gap-3">
        <Card to="/calories">
          <p className="text-[13px] font-semibold text-muted uppercase">Calories</p>
          {typeof left === 'number' ? (
            <>
              <p className="mt-1 text-[28px] leading-tight font-bold">{formatKcal(Math.abs(left))}</p>
              <p className={`text-[15px] ${left < 0 ? 'text-amber-ink' : 'text-muted'}`}>{left < 0 ? 'over today' : 'left today'}</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-[28px] leading-tight font-bold">{formatKcal(eaten)}</p>
              <p className="text-[15px] text-muted">eaten today</p>
            </>
          )}
        </Card>
        {/* The whole tile logs your weight; the + only says so. */}
        <Card onClick={() => setWeighing(true)}>
          <div className="flex items-start justify-between">
            <p className="text-[13px] font-semibold text-muted uppercase">Weight</p>
            <Icon name="plus" className="size-5 text-coral-ink" />
          </div>
          <p className="mt-3 text-[28px] leading-tight font-bold">{latestWeighIn ? formatWeight(toDisplay(latestWeighIn.weight)) : '–'}</p>
          <p className="text-[15px] text-muted">{weightLine || 'Tap to log'}</p>
        </Card>
      </div>

      {weighing && (
        <WeighInSheet
          day={today}
          current={latestWeighIn?.date === today ? latestWeighIn.weight : undefined}
          onSaved={() => {
            setWeighing(false)
            weighIns.reload()
          }}
          onClose={() => setWeighing(false)}
        />
      )}
    </Page>
  )
}

/** "Good morning", "Good afternoon", or "Good evening". */
function greeting(now: Date): string {
  const hour = now.getHours()
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}
