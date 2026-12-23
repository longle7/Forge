import { useState } from 'react'
import { foodLogPath, getFoodLog, getHabits, getPlan, getTimeOutPlans, getWeighIns, getWorkouts, MAX_TIMEOUT_PLANS, type TimeOutPlan } from '../api'
import { Card, Page, plainButton, SectionTitle, Status, tintedButton } from '../components'
import { localDate } from '../dates'
import { HabitsCard } from '../HabitsCard'
import { Icon } from '../icons'
import { BLOCKING_LATER, blockingSupported } from '../screenTime'
import { isUnlocked, planSummary, TIME_OUT, todaySoFar, unlockGoals, type TodaySoFar } from '../timeout'
import { TimeOutPlanSheet } from '../TimeOutPlanSheet'
import { failure, useNow, usePolling } from '../usePolling'

/** The Time Out tab, or, while that's off, the Habits tab: today's habits only. */
export default function TimeOutPage() {
  if (TIME_OUT) return <TimeOut />
  return (
    <Page title="Habits">
      <HabitsCard />
    </Page>
  )
}

/**
 * Time Out: today's habits to check off, then your plans: each blocks the apps you chose until that day's
 * goals are done, or once its daily limit is used. Blocking itself is Apple's Screen Time, in the iPhone app.
 */
function TimeOut() {
  const today = localDate(useNow(60_000))
  const plans = usePolling(getTimeOutPlans, '/timeout-plans')
  const workouts = usePolling(getWorkouts, '/workouts')
  const plan = usePolling(getPlan, '/plan')
  const food = usePolling(() => getFoodLog(today), foodLogPath(today))
  const weighIns = usePolling(getWeighIns, '/weigh-ins')
  const habits = usePolling(getHabits, '/habits')
  const [editing, setEditing] = useState<TimeOutPlan | 'new'>()
  const full = (plans.data?.length ?? 0) >= MAX_TIMEOUT_PLANS
  const day = todaySoFar({ plan: plan.data, workouts: workouts.data, food: food.data, weighIns: weighIns.data, habits: habits.data }, today)

  return (
    <Page title="Time Out">
      {/* First, since checking off habits can be what unlocks your apps. */}
      <HabitsCard />
      <SectionTitle title="Plans" />
      {!plans.data ? (
        <Status loading={!plans.error} error={failure(plans)} rows={2} onRetry={plans.reload} />
      ) : plans.data.length === 0 ? (
        <Card>
          <p className="font-semibold">Earn your screen time.</p>
          <p className="mt-1 text-[15px] text-muted">Block the apps you choose until you've worked out, logged your meals, or done your habits.</p>
        </Card>
      ) : (
        plans.data.map((p) => <PlanCard key={p.id} plan={p} day={day} onEdit={() => setEditing(p)} />)
      )}
      <button onClick={() => setEditing('new')} disabled={full} className={`w-full ${tintedButton}`}>
        <Icon name="plus" className="size-5" />
        New Plan
      </button>
      {full && <p className="px-4 text-[13px] text-muted">You can have up to {MAX_TIMEOUT_PLANS} plans.</p>}
      {!blockingSupported() && <p className="px-4 text-[13px] text-muted">{BLOCKING_LATER}</p>}
      {editing && <TimeOutPlanSheet plan={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} />}
    </Page>
  )
}

/** A plan: locked or unlocked, and today's goals, each checked off once it's done. */
function PlanCard({ plan, day, onEdit }: { plan: TimeOutPlan; day: TodaySoFar; onEdit: () => void }) {
  const goals = unlockGoals(plan.goals, day)
  const unlocked = isUnlocked(goals)
  return (
    <Card>
      <div className="flex items-center gap-3">
        <span className={`grid size-12 shrink-0 place-items-center rounded-full ${unlocked ? 'bg-green/15 text-green-ink' : 'bg-coral/12 text-coral-ink'}`}>
          <Icon name={unlocked ? 'unlock' : 'lock'} className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[20px] font-bold">{plan.name}</p>
          <p className="text-[15px] text-muted">{planSummary(plan, goals)}</p>
        </div>
        <button onClick={onEdit} aria-label={`Edit ${plan.name}`} className={plainButton}>
          Edit
        </button>
      </div>
      {goals.length > 0 && (
        <ul className="mt-4 space-y-2">
          {goals.map((goal) => (
            <li key={goal.id} className="flex items-center gap-3">
              <span className={`grid size-6 place-items-center rounded-full ${goal.met ? 'bg-green-strong text-white' : 'border-2 border-line'}`}>
                {goal.met && <Icon name="check" className="size-4 stroke-[3]" />}
              </span>
              <span className={goal.met ? 'text-muted line-through decoration-muted/50' : ''}>{goal.label}</span>
              <span className="sr-only">{goal.met ? '(done)' : '(not yet)'}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
