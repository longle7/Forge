import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { deleteRoutine, getExercises, getPlan, getRoutines, getWorkouts, isCardio, type PlanDay, type Routine, type Workout } from '../api'
import { ChangeTodaySheet } from '../ChangeTodaySheet'
import { Card, dangerButton, DayDot, Group, Notice, Page, plainButton, primaryButton, SectionTitle, Sheet, Status, tintedButton, WorkoutRow } from '../components'
import { addDays, DAY_NAMES, localDate, weekday, workoutStart } from '../dates'
import { emptyDraft, loadDraft, planDraft, repeatDraft, routineDraft, saveDraft, useStartWorkout, type Draft } from '../draft'
import { Icon } from '../icons'
import { planFor, planToShow, workedOut } from '../plan'
import { dayLink, DOT_LABELS, weekStatuses } from '../progress'
import { failure, useAction, useNow, usePolling } from '../usePolling'
import { exerciseNames, filterWorkouts, formatDay, formatTime, groupSets, personalRecords, plural, setsSummary } from '../workouts'

/** The Workouts tab: today's workout, this week's plan, your routines, recent history, the exercise list, and your maxes. */
export default function WorkoutsPage() {
  const today = localDate(useNow(60_000))
  const workouts = usePolling(getWorkouts, '/workouts')
  const plan = usePolling(getPlan, '/plan')
  const exercises = usePolling(getExercises, '/exercises')
  const records = useMemo(() => personalRecords(workouts.data ?? []), [workouts.data])
  // Logged and Apple Watch workouts apart, so a month of Watch walks can't push your lifts out of sight.
  const logged = filterWorkouts(workouts.data ?? [], 'logged').slice(0, 3)
  const watch = filterWorkouts(workouts.data ?? [], 'watch').slice(0, 3)

  // "All routines" on the Today card (here or on Home) links to #routines. The key changes on every tap, even a second.
  const location = useLocation()
  useEffect(() => {
    if (location.hash === '#routines') document.getElementById('routines')?.scrollIntoView()
  }, [location.hash, location.key])

  return (
    <Page title="Workouts">
      <TodayWorkoutCard />

      <SectionTitle title="This Week" />
      <Group>
        <WeekStrip plan={planToShow(plan.data)} workouts={workouts.data ?? []} today={today} />
      </Group>

      <Routines />

      {workouts.data?.length !== 0 && <SectionTitle title="Your Workouts" link={logged.length ? { to: '/workouts/history?show=logged', label: 'See All' } : undefined} />}
      <Status loading={workouts.data === undefined && !workouts.error} error={failure(workouts)} rows={2} onRetry={workouts.reload} />
      {logged.length > 0 && (
        <Group>
          {logged.map((w) => (
            <WorkoutRow key={w.id} workout={w} exercises={exercises.data ?? []} prs={records.get(w.id)?.size ?? 0} />
          ))}
        </Group>
      )}
      {!!workouts.data?.length && logged.length === 0 && <p className="text-[15px] text-muted">None logged in Forge yet.</p>}

      {watch.length > 0 && (
        <>
          <SectionTitle title="From Apple Watch" link={{ to: '/workouts/history?show=watch', label: 'See All' }} />
          <Group>
            {watch.map((w) => (
              <WorkoutRow key={w.id} workout={w} exercises={exercises.data ?? []} prs={records.get(w.id)?.size ?? 0} />
            ))}
          </Group>
        </>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Card to="/workouts/exercises" className="flex items-center gap-3 font-medium">
          <Icon name="list" className="size-6 text-coral-ink" />
          Exercises
        </Card>
        <Card to="/workouts/maxes" className="flex items-center gap-3 font-medium">
          <Icon name="trophy" className="size-6 text-coral-ink" />
          Maxes
        </Card>
      </div>
    </Page>
  )
}

/**
 * This week, Monday first: each day's dot as on Progress, under its initial. A tap on a day you trained opens that
 * workout, as on Progress's calendar; any other day opens its plan.
 */
function WeekStrip({ plan, workouts, today }: { plan: PlanDay[]; workouts: Workout[]; today: string }) {
  const days = weekStatuses(plan, workouts, today, 1)[0].map(({ day, status, workoutIds }) => {
    const name = DAY_NAMES[weekday(day)]
    // "Monday (today), Push Day, trained". Before the plan began (or with none yet), a day says only its name.
    const label = [`${name}${day === today ? ' (today)' : ''}`, planFor(plan, day)?.name, status !== 'none' && DOT_LABELS[status]].filter(Boolean).join(', ')
    return { day, status, initial: name[0], label, to: dayLink(day, workoutIds) ?? `/workouts/plan/${weekday(day)}` }
  })
  return (
    <div className="grid grid-cols-7 p-2">
      {days.map(({ day, status, initial, label, to }) => (
        <Link key={day} to={to} aria-label={label} className="flex min-h-11 flex-col items-center gap-1 rounded-xl py-1 active:bg-fill">
          <span aria-hidden className={`text-[13px] ${day === today ? 'font-bold text-coral-ink' : 'text-muted'}`}>
            {initial}
          </span>
          <DayDot status={status} />
        </Link>
      ))}
    </div>
  )
}

/** Your routines, by name, each with its exercises, and New Routine. A tap opens one to start, edit, or delete. */
function Routines() {
  const routines = usePolling(getRoutines, '/routines')
  const workouts = usePolling(getWorkouts, '/workouts') // here, not in the sheet, so they've loaded before you can start one
  const exercises = usePolling(getExercises, '/exercises')
  const [openId, setOpenId] = useState<string>()
  const names = new Map(exercises.data?.map((e) => [e.id, e.name]))
  const open = routines.data?.find((r) => r.id === openId)

  return (
    <section id="routines" className="scroll-mt-4 space-y-4">
      <SectionTitle title="Routines" link={{ to: '/workouts/routines/new', label: 'New Routine' }} />
      <Status loading={routines.data === undefined && !routines.error} error={failure(routines)} rows={1} />
      {!!routines.data?.length && (
        <Group>
          {routines.data.map((routine) => (
            <button key={routine.id} onClick={() => setOpenId(routine.id)} className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-fill">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{routine.name}</span>
                <span className="block truncate text-[15px] text-muted">{exerciseNames(routine.sets, names).join(' · ')}</span>
              </span>
              <Icon name="chevronRight" className="size-5 text-muted/60" />
            </button>
          ))}
        </Group>
      )}
      {open && <RoutineSheet routine={open} workouts={workouts.data ?? []} names={names} onChanged={routines.reload} onClose={() => setOpenId(undefined)} />}
    </section>
  )
}

/** A routine's exercises and sets, with Start, Edit (its name and exercises), and Delete. */
function RoutineSheet({ routine, workouts, names, onChanged, onClose }: { routine: Routine; workouts: Workout[]; names: Map<number, string>; onChanged: () => void; onClose: () => void }) {
  const startWorkout = useStartWorkout()
  const { busy, error, setError, run } = useAction()
  const exercises = groupSets(routine.sets).map((group) => ({ name: names.get(group.exerciseId) ?? 'Exercise', sets: setsSummary(group.sets) }))

  const remove = async () => {
    if (!confirm(`Delete ${routine.name}? Workouts you did from it stay.`)) return
    await run(async () => {
      await deleteRoutine(routine.id)
      onChanged()
      onClose()
    })
  }

  return (
    <Sheet title={routine.name} onClose={onClose}>
      <Card>
        <ol className="space-y-2">
          {exercises.map((exercise, i) => (
            <li key={i}>
              <span className="block font-medium">{exercise.name}</span>
              <span className="block text-[15px] text-muted">{exercise.sets}</span>
            </li>
          ))}
        </ol>
      </Card>
      {error && <Notice>{error}</Notice>}
      <button onClick={() => setError(startWorkout(routineDraft(routine, workouts)))} className={primaryButton}>
        <Icon name="play" className="size-5 fill-current" />
        Start {routine.name}
      </button>
      <Link to={`/workouts/routines/${routine.id}`} className={`w-full ${tintedButton}`}>
        <Icon name="pencil" className="size-5" />
        Edit
      </Link>
      <button onClick={remove} disabled={busy} className={dangerButton}>
        Delete Routine
      </button>
    </Sheet>
  )
}

/**
 * Today's workout, on Home and the Workouts tab: Continue the one in progress; see what you did today; start today's
 * planned workout, or see that it's a rest day, and change either (ChangeTodaySheet); or, with no plan yet, start one (empty, a repeat of the last, or one of your first three routines).
 * The workout itself opens at /workouts/active.
 */
export function TodayWorkoutCard({ quiet = false }: { quiet?: boolean }) {
  const navigate = useNavigate()
  const today = localDate(useNow(60_000))
  const workouts = usePolling(getWorkouts, '/workouts')
  const plan = usePolling(getPlan, '/plan')
  const exercises = usePolling(getExercises, '/exercises')
  const routines = usePolling(getRoutines, '/routines')
  const draft = loadDraft()
  const planned = planFor(plan.data, today)
  const done = workedOut(workouts.data, today)
  const logged = filterWorkouts(workouts.data ?? [], 'logged', today)[0]
  // What you did, which needn't be what was planned. A Watch workout doesn't say, so then it's the plan's name.
  const doneName = (planToShow(plan.data).length && logged?.name) || (done && planned?.name)
  const [changing, setChanging] = useState(false)
  const last = workouts.data?.find((w) => w.sets.length > 0) // a Watch strength session has none to repeat
  const names = new Map(exercises.data?.map((e) => [e.id, e.name]))
  const cardio = new Set(exercises.data?.filter(isCardio).map((e) => e.id))
  const firstRoutines = routines.data?.slice(0, 3) ?? []
  // First visit, before the plan and workouts load: hold the card's place rather than offer the wrong workout. If
  // they can't load, the card still offers a workout to start.
  const loading = (plan.data === undefined && !plan.error) || (workouts.data === undefined && !workouts.error)

  const start = (next: Draft) => {
    saveDraft(next)
    navigate('/workouts/active')
  }
  const eyebrow = (text: string) => <p className="text-[13px] font-semibold tracking-wide text-coral-ink uppercase">{text}</p>
  const routineButtons = firstRoutines.map((routine) => (
    <button key={routine.id} onClick={() => start(routineDraft(routine, workouts.data ?? []))} className={`mt-2 w-full ${tintedButton}`}>
      <Icon name="play" className="size-5 fill-current" />
      Start {routine.name}
    </button>
  ))
  const allRoutines = firstRoutines.length > 0 && (
    <Link to="/workouts#routines" className={plainButton}>
      <Icon name="list" className="size-5" />
      All routines
    </Link>
  )

  if (draft) {
    return (
      <Card>
        {eyebrow(draft.editing ? 'Editing' : 'In progress')}
        <p className="mt-0.5 text-[22px] font-bold">{draft.name}</p>
        <p className="text-[15px] text-muted">
          {draft.editing ? formatDay(workoutStart(draft)) : `Started ${formatTime(draft.startedAt)}`} ·{' '}
          {plural(draft.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0), 'set')} done
        </p>
        <button onClick={() => navigate('/workouts/active')} className={`mt-4 ${primaryButton}`}>
          <Icon name="play" className="size-5 fill-current" />
          Continue
        </button>
      </Card>
    )
  }

  if (loading) return <Status loading rows={1} />

  const change = (
    <>
      <button onClick={() => setChanging(true)} className={plainButton}>
        <Icon name="repeat" className="size-5" />
        Change
      </button>
      {changing && (
        <ChangeTodaySheet plan={plan.data ?? []} routines={routines.data ?? []} workouts={workouts.data ?? []} exercises={exercises.data ?? []} today={today} onClose={() => setChanging(false)} />
      )}
    </>
  )

  if (doneName) {
    return (
      <Card>
        {eyebrow('Today')}
        <p className="mt-0.5 flex items-center gap-2 text-[22px] font-bold">
          {doneName} <Icon name="check" className="size-6 text-green-ink" />
        </p>
        <p className="text-[15px] text-muted">Done for today.</p>
        <button onClick={() => start(emptyDraft())} className={`mt-3 -ml-1 ${plainButton}`}>
          Start another workout
        </button>
      </Card>
    )
  }

  if (planned) {
    return (
      <Card>
        {eyebrow("Today's plan")}
        <p className="mt-0.5 text-[22px] font-bold">{planned.name}</p>
        <p className="text-[15px] text-muted">
          {planned.exercises.map((e) => `${names.get(e.exerciseId) ?? 'Exercise'}${cardio.has(e.exerciseId) ? '' : ` ${e.sets}×${e.reps}`}`).join(' · ')}
        </p>
        <button onClick={() => start(planDraft(planned, cardio))} className={`mt-4 ${primaryButton}`}>
          <Icon name="play" className="size-5 fill-current" />
          Start {planned.name}
        </button>
        <div className="mt-2 -ml-1">{change}</div>
      </Card>
    )
  }

  if (planToShow(plan.data).length) {
    const next = [1, 2, 3, 4, 5, 6].map((n) => addDays(today, n)).find((day) => planFor(plan.data, day)) ?? today
    const nextPlan = planFor(plan.data, next)
    return (
      <Card>
        <p className="flex items-center gap-2 text-[22px] font-bold">
          Rest day <Icon name="moon" className="size-5 text-muted" />
        </p>
        {nextPlan && <p className="text-[15px] text-muted">Next: {nextPlan.name}, {DAY_NAMES[weekday(next)]}</p>}
        <div className="mt-3 -ml-1 flex flex-wrap gap-x-5">
          {change}
          <button onClick={() => start(emptyDraft())} className={plainButton}>
            Start a workout anyway
          </button>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      {/* quiet: another card on the page has the main action (Home's Get Started), so this one steps back. */}
      <button onClick={() => start(emptyDraft())} className={quiet ? `w-full ${tintedButton}` : primaryButton}>
        <Icon name="play" className="size-5 fill-current" />
        Start Workout
      </button>
      {last && (
        <button onClick={() => start(repeatDraft(last, workouts.data ?? []))} className={`mt-2 w-full ${tintedButton}`}>
          <Icon name="repeat" className="size-5" />
          <span className="truncate">Repeat {last.name}</span>
        </button>
      )}
      {routineButtons}
      <div className="mt-2 -ml-1 flex flex-wrap gap-x-5">
        {allRoutines}
        <Link to={`/workouts/plan/${weekday(today)}`} className={plainButton}>
          <Icon name="calendar" className="size-5" />
          Plan your week
        </Link>
      </div>
    </Card>
  )
}
