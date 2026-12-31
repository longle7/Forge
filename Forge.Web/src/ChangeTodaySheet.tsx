import type { ReactNode } from 'react'
import { changePlan, type Exercise, type PlanChange, type PlanDay, type Routine, type Workout } from './api'
import { Group, Notice, plainButton, Sheet } from './components'
import { DAY_NAMES, weekday } from './dates'
import { routineDraft, useStartWorkout } from './draft'
import { Icon } from './icons'
import { workoutMuscles } from './lifts'
import { WorkoutMuscles } from './MuscleFigure'
import { changeOptions, planFor, restChanges, undoChanges } from './plan'
import { useAction } from './usePolling'

/**
 * Change, on today's card: do another of this week's workouts today, start a routine, or rest. The weekly plan stays as
 * it is; only this week's days change.
 */
export function ChangeTodaySheet({ plan, routines, workouts, exercises, today, onClose }: {
  plan: PlanDay[]
  routines: Routine[]
  workouts: Workout[]
  exercises: Exercise[]
  today: string
  onClose: () => void
}) {
  const startWorkout = useStartWorkout()
  const { busy, error, setError, run } = useAction()
  const options = changeOptions(plan, today)
  const undo = undoChanges(plan, today)
  const figure = (done: { exerciseId: number }[]) => <WorkoutMuscles muscles={workoutMuscles(done, exercises)} />
  const save = (changes: PlanChange[]) =>
    run(async () => {
      await changePlan(changes)
      onClose()
    })

  return (
    <Sheet title="Change Today" onClose={onClose}>
      {error && <Notice tone="error">{error}</Notice>}
      <Group title="This week">
        {options.map((option) => (
          <Choice
            key={option.plan.dayOfWeek}
            picture={figure(option.plan.exercises)}
            name={option.plan.name}
            effect={option.swapsWith ? `Swaps with ${DAY_NAMES[weekday(option.swapsWith)]}` : 'Just today'}
            disabled={busy}
            onClick={() => save(option.changes)}
          />
        ))}
        {planFor(plan, today) && (
          <Choice picture={<Icon name="moon" className="size-6 text-muted" />} name="Rest day" effect="Just today" disabled={busy} onClick={() => save(restChanges(plan, today))} />
        )}
      </Group>
      {routines.length > 0 && (
        <Group title="Routines">
          {routines.map((routine) => (
            <Choice key={routine.id} picture={figure(routine.sets)} name={routine.name} effect="Start now" disabled={busy} onClick={() => setError(startWorkout(routineDraft(routine, workouts)))} />
          ))}
        </Group>
      )}
      {undo && (
        <button onClick={() => save(undo)} disabled={busy} className={`w-full justify-center ${plainButton}`}>
          Back to the Usual Plan
        </button>
      )}
    </Sheet>
  )
}

/** One thing to do today instead: its picture, its name, and what picking it does. */
function Choice({ picture, name, effect, disabled, onClick }: { picture: ReactNode; name: string; effect: string; disabled: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-fill disabled:opacity-60">
      <span className="grid w-9 shrink-0 place-items-center">{picture}</span>
      <span className="min-w-0">
        <span className="block font-medium">{name}</span>
        <span className="block text-[15px] text-muted">{effect}</span>
      </span>
    </button>
  )
}
