import { useState, type FormEvent } from 'react'
import { deleteTimeOutPlan, randomId, saveTimeOutPlan, type TimeOutPlan, type UnlockRules } from './api'
import { dangerButton, field, Group, Notice, plainButton, Sheet, Stepper, Switch } from './components'
import { haptic } from './notify'
import { BLOCKING_LATER, blockingSupported, chooseApps } from './screenTime'
import { limitLabel } from './timeout'
import { useAction } from './usePolling'

// The daily limit goes up in quarter hours, to 4 hours.
const LIMIT_STEP = 15
const LIMIT_STEPS = 16

const newPlan = (): TimeOutPlan => ({
  id: randomId(),
  name: '',
  goals: { unlockAfterWorkout: true, unlockAfterMeals: 0, unlockAfterWeighIn: false, unlockAfterHabits: false },
  dailyLimitMinutes: null,
  appCount: 0,
})

/**
 * A new Time Out plan, or one to change or delete (`plan`): its name, the apps it blocks (Apple's picker, iPhone app
 * only), the goals that unlock them each day, and an optional daily limit. Calls `onClose` once it's saved or deleted.
 */
export function TimeOutPlanSheet({ plan, onClose }: { plan?: TimeOutPlan; onClose: () => void }) {
  const [draft, setDraft] = useState(() => plan ?? newPlan())
  const [saved, setSaved] = useState(!!plan) // in your plans: a new one is saved before its apps are chosen
  const { busy, error, run } = useAction()
  const change = (update: Partial<TimeOutPlan>) => setDraft((d) => ({ ...d, ...update }))
  const changeGoals = (update: Partial<UnlockRules>) => setDraft((d) => ({ ...d, goals: { ...d.goals, ...update } }))
  const { goals } = draft
  const limitSteps = (draft.dailyLimitMinutes ?? 0) / LIMIT_STEP

  const pickApps = () =>
    void run(async () => {
      // The iPhone forgets apps chosen for a plan that isn't saved (see syncLocks), so a new plan is saved first.
      if (!saved) {
        await saveTimeOutPlan(draft)
        setSaved(true)
      }
      const count = await chooseApps(draft.id)
      if (count === undefined) return
      change({ appCount: count })
      // The iPhone blocks the new choice already, so it's kept even if the rest of the changes are cancelled.
      await saveTimeOutPlan({ ...(plan ?? draft), appCount: count })
    })
  const save = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await saveTimeOutPlan(draft)
      void haptic('success')
      onClose()
    })
  }
  const remove = () => {
    if (!confirm(`Delete ${draft.name || 'this plan'}? Its apps unblock.`)) return
    void run(async () => {
      await deleteTimeOutPlan(draft.id)
      void haptic('success')
      onClose()
    })
  }

  // Cancel on a new plan takes back the copy saved for the picker, so it doesn't go on blocking the apps just chosen.
  const cancel = () => {
    if (!plan && saved) void deleteTimeOutPlan(draft.id).catch(() => {})
    onClose()
  }

  const row = 'flex min-h-11 items-center gap-3 px-4 py-2.5'
  return (
    <Sheet
      title={plan ? 'Edit Plan' : 'New Plan'}
      onClose={cancel}
      action={
        <button type="submit" form="timeout-plan" disabled={busy} className={plainButton}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      }
    >
      <form id="timeout-plan" onSubmit={save} className="space-y-4">
        <input value={draft.name} onChange={(e) => change({ name: e.target.value })} placeholder="Time Out" aria-label="Plan name" className={field} />

        {blockingSupported() ? (
          <Group footer="Blocked until today's goals are done, and for the rest of the day once the daily limit is used.">
            <button type="button" onClick={pickApps} disabled={busy} className={`${row} w-full text-left active:bg-fill`}>
              <span className="flex-1 text-coral-ink">Choose Apps</span>
              <span className="text-muted">{draft.appCount ? `${draft.appCount} chosen` : 'None yet'}</span>
            </button>
          </Group>
        ) : (
          <Notice>{BLOCKING_LATER}</Notice>
        )}

        <Group title="Unlock goals">
          <div className={row}>
            <span className="flex-1">Finish today's workout</span>
            <Switch checked={goals.unlockAfterWorkout} onChange={(on) => changeGoals({ unlockAfterWorkout: on })} label="Finish today's workout" />
          </div>
          <div className={row}>
            <span className="flex-1">
              Log meals
              <span className="block text-[15px] text-muted">{goals.unlockAfterMeals ? `At least ${goals.unlockAfterMeals}` : 'Off'}</span>
            </span>
            <Stepper value={goals.unlockAfterMeals} onChange={(n) => changeGoals({ unlockAfterMeals: n })} min={0} max={4} label="meals to log" />
          </div>
          <div className={row}>
            <span className="flex-1">Weigh in</span>
            <Switch checked={goals.unlockAfterWeighIn} onChange={(on) => changeGoals({ unlockAfterWeighIn: on })} label="Weigh in" />
          </div>
          <div className={row}>
            <span className="flex-1">
              Finish today's habits
              <span className="block text-[15px] text-muted">Every habit due today</span>
            </span>
            <Switch checked={goals.unlockAfterHabits ?? false} onChange={(on) => changeGoals({ unlockAfterHabits: on })} label="Finish today's habits" />
          </div>
        </Group>

        <Group title="Daily limit" footer="Like Screen Time: once the apps are used this long, they stay blocked until midnight.">
          <div className={row}>
            <span className="flex-1">{draft.dailyLimitMinutes ? limitLabel(draft.dailyLimitMinutes) : 'No limit'}</span>
            <Stepper
              value={limitSteps}
              text={limitSteps ? String(limitSteps * LIMIT_STEP) : 'Off'}
              onChange={(n) => change({ dailyLimitMinutes: n ? n * LIMIT_STEP : null })}
              min={0}
              max={LIMIT_STEPS}
              label="minutes a day"
            />
          </div>
        </Group>

        {error && <Notice tone="error">{error}</Notice>}
        {saved && (
          <button type="button" onClick={remove} disabled={busy} className={dangerButton}>
            Delete Plan
          </button>
        )}
      </form>
    </Sheet>
  )
}
