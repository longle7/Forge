import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { achievementStats, newlyEarned } from '../achievements'
import { deleteWorkout, getExercises, getPlan, getProfile, getRoutines, getWorkouts, randomId, saveRoutine, type Exercise, type Routine, type Workout, type WorkoutSet } from '../api'
import { ChartTable, HeartRateChart } from '../charts'
import { BadgeIcon, BarRow, Card, dangerButton, field, Notice, NotFound, Page, plainButton, PrBadge, Sheet, Status, SupersetGroup, tintedButton } from '../components'
import { workoutDay, workoutStart } from '../dates'
import { editDraft, loadDraft, repeatDraft, routineUpdate, saveDraft, toSets, useStartWorkout, type Draft, type DraftExercise } from '../draft'
import { maxHeartRate, timeInZones, ZONES } from '../heartRate'
import { Icon } from '../icons'
import { LiftIcon } from '../LiftFigure'
import { haptic } from '../notify'
import { drawShareCard, shareImage, shareText, workoutText } from '../shareCard'
import { failure, useAction, usePolling, useSettled } from '../usePolling'
import { exerciseNames, formatClock, formatDay, formatDuration, formatSet, formatTime, groupSets, groupSupersets, personalRecords, plural, SET_KINDS, setLabels, workoutLength, workoutTotals } from '../workouts'

const BACK = { to: '/workouts/history', label: 'History' }

/**
 * One finished workout: its sets and PRs, and Repeat, Edit, Save as Routine, Share, and Delete. Straight from Finish, a
 * word of congrats, any badges it earned, and for a workout started from a routine, a way to update the routine with
 * today's sets.
 */
export default function WorkoutDetailPage() {
  const { id } = useParams()
  const workouts = usePolling(getWorkouts, '/workouts')
  const workout = workouts.data?.find((w) => w.id === id)
  const settled = useSettled(workouts)

  if (!workout && settled && workouts.data) {
    return <NotFound title="Workout not found" message="It may have been deleted." back={{ to: '/workouts/history', label: 'All Workouts' }} />
  }
  if (!workout) {
    return (
      <Page title="" back={BACK}>
        <Status loading={!workouts.error} error={failure(workouts)} onRetry={workouts.reload} />
      </Page>
    )
  }
  return <Details workout={workout} workouts={workouts.data!} />
}

function Details({ workout, workouts }: { workout: Workout; workouts: Workout[] }) {
  const navigate = useNavigate()
  const { finished, routineId, exercises: logged } = (useLocation().state as { finished?: boolean; routineId?: string; exercises?: DraftExercise[] } | null) ?? {}
  // As you left them in the logger, with the sets you skipped. Edited since, what's saved is what you did.
  const today = logged && JSON.stringify(toSets(logged)) !== JSON.stringify(workout.sets) ? editDraft(workout).exercises : logged
  const exercises = usePolling(getExercises, '/exercises')
  const routines = usePolling(getRoutines, '/routines')
  const [message, setMessage] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  const [naming, setNaming] = useState(false) // the Save as Routine sheet is open
  const [replaced, setReplaced] = useState<Routine>() // the routine as it was before Update, for Undo
  const sharing = useAction()
  const updating = useAction()
  const startWorkout = useStartWorkout()
  const byId = new Map(exercises.data?.map((e) => [e.id, e]))
  const names = new Map(exercises.data?.map((e) => [e.id, e.name]))
  // groupSets keeps the same set objects, so PRs are looked up by object.
  const records = useMemo(() => personalRecords(workouts), [workouts])
  const prs = records.get(workout.id) ?? new Set()
  const routine = routines.data?.find((r) => r.id === routineId) // the one this workout was started from, if any
  const update = routine && today && exercises.data && !replaced ? routineUpdate(routine.sets, today) : undefined

  // Repeat and Edit both open a workout in the logger.
  const open = (draft: Draft) => setMessage(startWorkout(draft))

  const updateRoutine = (old: Routine, sets: WorkoutSet[]) =>
    updating.run(async () => {
      await saveRoutine(old.id, { ...old, sets })
      setReplaced(old)
    })
  const undoUpdate = (old: Routine) =>
    updating.run(async () => {
      await saveRoutine(old.id, old)
      setReplaced(undefined)
    })

  const remove = async () => {
    if (!confirm(`Delete ${workout.name} from ${formatDay(workoutStart(workout))}? This can't be undone.`)) return
    setDeleting(true)
    try {
      await deleteWorkout(workout.id)
      if (loadDraft()?.id === workout.id) saveDraft(undefined) // saving an edit in progress would bring it back
      navigate('/workouts/history', { replace: true })
    } catch (error) {
      setMessage((error as Error).message)
      setDeleting(false)
    }
  }

  // The workout as text or an image (shareCard.ts), to the share sheet on the iPhone; on the website, text is shared or
  // copied and the image downloaded.
  const share = (as: string) =>
    sharing.run(async () => {
      if (as === 'image') return shareImage(await drawShareCard(workout, { prCount: prs.size, names }), `forge-workout-${workoutDay(workout)}.png`)
      if (await shareText(workoutText(workout, names, prs))) setMessage('Copied. Paste it anywhere.')
    })
  // A menu under an invisible <select>, like the logger's (LoggerMenus.tsx).
  const shareButton = (className: string) => (
    <label className={`relative ${tintedButton} focus-within:ring-2 focus-within:ring-coral ${sharing.busy ? 'opacity-40' : ''} ${className}`}>
      <Icon name="share" className="size-5" />
      {sharing.busy ? 'Preparing…' : 'Share'}
      <select value="" onChange={(event) => share(event.target.value)} disabled={sharing.busy} aria-label="Share" className="absolute inset-0 opacity-0">
        <option value="" disabled>
          Share
        </option>
        <option value="text">Share text</option>
        <option value="image">Share image</option>
      </select>
    </label>
  )
  const notice = message ?? sharing.error

  return (
    <Page title={workout.name} back={BACK}>
      <p className="-mt-3 text-muted">
        {[formatDay(workoutStart(workout)), formatTime(workoutStart(workout)), formatDuration(workoutLength(workout)), workoutTotals(workout)].filter(Boolean).join(' · ')}
      </p>
      {workout.source === 'health' && <p className="-mt-3 text-[15px] text-muted">From Apple Health{workout.sets.length === 0 && ' · the Watch doesn’t record sets for strength training'}</p>}

      {finished && (
        <Card>
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-green/15 text-green-ink">
              <Icon name="check" className="size-6 stroke-[3]" />
            </span>
            <span>
              <span className="block font-semibold">Workout saved</span>
              <span className="block text-[15px] text-muted">
                {prs.size ? `${plural(prs.size, 'new PR')}. Nice work!` : `${plural(workout.sets.length, 'set')} done. Nice work!`}
              </span>
            </span>
          </div>
          <NewBadges workout={workout} workouts={workouts} />
          {shareButton('mt-3 w-full')}
          <div className="mt-4 space-y-2 empty:hidden">
            {routine && update && update.changed.length + update.added.length > 0 && (
              <>
                <p className="text-[15px] text-muted">{updateLine(update, names)}</p>
                <button onClick={() => updateRoutine(routine, update.sets)} disabled={updating.busy} className={`w-full ${tintedButton}`}>
                  <Icon name="repeat" className="size-5" />
                  {updating.busy ? 'Updating…' : `Update "${routine.name}"`}
                </button>
              </>
            )}
            {replaced && (
              <Notice>
                <span className="flex items-center justify-between gap-3">
                  Updated {replaced.name} with today's sets.
                  <button onClick={() => undoUpdate(replaced)} disabled={updating.busy} className={`-my-3 font-semibold ${plainButton}`}>
                    Undo
                  </button>
                </span>
              </Notice>
            )}
            {updating.error && <Notice tone="error">{updating.error}</Notice>}
          </div>
        </Card>
      )}

      {groupSupersets(groupSets(workout.sets), (group) => group.sets[0].superset).map((superset, g) => {
        const cards = superset.map((group, i) => <ExerciseSets key={i} group={group} exercise={byId.get(group.exerciseId)} prs={prs} />)
        return superset.length > 1 ? <SupersetGroup key={g}>{cards}</SupersetGroup> : <Fragment key={g}>{cards}</Fragment>
      })}

      {(!!workout.avgHeartRate || !!workout.heartRate?.length) && <HeartRateCard workout={workout} />}

      {notice && <Notice>{notice}</Notice>}

      <div className="grid grid-cols-2 gap-2">
        {workout.sets.length > 0 && (
          <>
            <button onClick={() => open(repeatDraft(workout, workouts))} className={tintedButton}>
              <Icon name="repeat" className="size-5" />
              Repeat
            </button>
            <button onClick={() => open(editDraft(workout))} className={tintedButton}>
              <Icon name="pencil" className="size-5" />
              Edit
            </button>
            <button onClick={() => setNaming(true)} className={tintedButton}>
              Save as Routine
            </button>
          </>
        )}
        {shareButton(workout.sets.length > 0 ? '' : 'col-span-2')}
      </div>
      <button onClick={remove} disabled={deleting} className={dangerButton}>
        {deleting ? 'Deleting…' : 'Delete Workout'}
      </button>

      {naming && (
        <SaveRoutineSheet
          workout={workout}
          names={names}
          onSaved={(name) => {
            setNaming(false)
            setMessage(`Saved ${name}. Start it from Workouts → Routines.`)
          }}
          onClose={() => setNaming(false)}
        />
      )}
    </Page>
  )
}

/** What Update would do to the routine: "Changes Bench Press (Barbell), adds Cable Fly, keeps 3 you skipped." */
function updateLine({ changed, added, kept }: ReturnType<typeof routineUpdate>, names: Map<number, string>) {
  const list = (ids: number[]) => (ids.length > 2 ? plural(ids.length, 'exercise') : ids.map((id) => names.get(id) ?? 'an exercise').join(' and '))
  return `${[
    changed.length && `Changes ${list(changed)}`,
    added.length && `${changed.length ? 'adds' : 'Adds'} ${list(added)}`,
    kept && `keeps ${kept} you skipped`,
  ]
    .filter(Boolean)
    .join(', ')}.`
}

/** The badges a just-finished workout earned (your workouts without it, then with it), with a buzz. Nothing when none. */
function NewBadges({ workout, workouts }: { workout: Workout; workouts: Workout[] }) {
  const plan = usePolling(getPlan, '/plan')
  // The plan sets each week's streak goal, so badges wait for it.
  // Worked out once, not again each time the page around it renders (Share, a message).
  const badges = useMemo(
    () => (plan.data ? newlyEarned(achievementStats(workouts.filter((w) => w.id !== workout.id), plan.data), achievementStats(workouts, plan.data)) : []),
    [workouts, workout.id, plan.data],
  )
  const earned = badges.length > 0
  useEffect(() => {
    if (earned) void haptic('success')
  }, [earned])

  if (!earned) return null
  return (
    <section className="mt-4">
      <h2 className="text-[13px] font-semibold tracking-wide text-amber-ink uppercase">{badges.length === 1 ? 'New badge' : 'New badges'}</h2>
      <ul className="mt-2 space-y-2">
        {badges.map((badge) => (
          <li key={badge.id} className="flex items-center gap-3">
            <BadgeIcon icon={badge.icon} />
            <span>
              <span className="block font-semibold">{badge.title}</span>
              <span className="block text-[15px] text-muted">{badge.description}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Saves a workout's exercises and sets under a name, to start again in one tap from Workouts → Routines. */
function SaveRoutineSheet({ workout, names, onSaved, onClose }: { workout: Workout; names: Map<number, string>; onSaved: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(workout.name.slice(0, 50)) // a workout's name can be longer than a routine's
  const { busy: saving, error, setError, run } = useAction()

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return setError('Give it a name, like Push A.')
    await run(async () => {
      // Dated by the workout, so it starts at these weights, not at those of an older workout with the same name.
      await saveRoutine(randomId(), { name: name.trim(), sets: workout.sets, editedAt: workout.startedAt })
      void haptic('success')
      onSaved(name.trim())
    })
  }

  return (
    <Sheet
      title="Save as Routine"
      onClose={onClose}
      action={
        <button type="submit" form="save-routine" disabled={saving} className={plainButton}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      }
    >
      <form id="save-routine" onSubmit={save} className="space-y-3">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Push A" aria-label="Routine name" maxLength={50} className={field} />
        <p className="text-[15px] text-muted">
          {exerciseNames(workout.sets, names).join(', ')} · {plural(workout.sets.length, 'set')}
        </p>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Sheet>
  )
}

/** One exercise's sets, marked W, D, or F or numbered among the normal sets, with their PRs. */
function ExerciseSets({ group, exercise, prs }: { group: { exerciseId: number; sets: WorkoutSet[] }; exercise: Exercise | undefined; prs: Set<WorkoutSet> }) {
  const labels = setLabels(group.sets)
  return (
    <Card>
      <Link to={`/workouts/exercises/${group.exerciseId}`} className="flex items-center gap-3 font-semibold text-coral-ink">
        {exercise && <LiftIcon exercise={exercise} />}
        {exercise?.name ?? 'Exercise'}
      </Link>
      <ol className="mt-2 space-y-1.5">
        {group.sets.map((set, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="w-5 text-[15px] font-semibold text-muted">
              {/* A letter alone means little read aloud, so screen readers get the kind's name. */}
              {set.kind ? (
                <>
                  <span aria-hidden>{labels[i]}</span>
                  <span className="sr-only">{SET_KINDS[set.kind].name}</span>
                </>
              ) : (
                labels[i]
              )}
            </span>
            <span>{formatSet(set)}</span>
            {prs.has(set) && <PrBadge />}
          </li>
        ))}
      </ol>
    </Card>
  )
}

/** From the Watch: average and max, the curve, and time in each zone (zones need your birth year, from Setup). */
function HeartRateCard({ workout }: { workout: Workout }) {
  const profile = usePolling(getProfile, '/profile')
  const points = workout.heartRate ?? []
  const max = profile.data ? maxHeartRate(profile.data.birthYear, new Date(workout.startedAt).getFullYear()) : undefined
  const zones = max && points.length ? timeInZones(points, max) : undefined
  const recorded = points.length ? points.at(-1)!.s - points[0].s + 30 : 0
  return (
    <Card>
      <p className="text-[13px] font-semibold text-muted uppercase">Heart rate</p>
      <div className="mt-2 grid grid-cols-2 gap-3">
        {workout.avgHeartRate && <Stat label="Average" value={`${workout.avgHeartRate} bpm`} />}
        {workout.maxHeartRate && <Stat label="Max" value={`${workout.maxHeartRate} bpm`} />}
      </div>
      {points.length > 1 && (
        <>
          <HeartRateChart points={points} max={max} label="Heart rate through the workout" />
          <ChartTable caption="Heart rate" rows={points.map((p) => [formatClock(p.s * 1000), `${p.bpm} bpm`])} />
        </>
      )}
      {zones && (
        <>
          <p className="mt-3 text-[13px] text-muted">Time in each zone, from your estimated max of {max} bpm</p>
          <ul className="mt-2 space-y-2 text-[15px]">
            {ZONES.map((zone, i) => (
              <BarRow
                key={zone.name}
                label={
                  <>
                    <span className="font-semibold">{zone.name}</span> <span className="text-muted">{zone.label}</span>
                  </>
                }
                share={zones[i] / recorded}
                color={zone.color}
                value={zones[i] ? formatDuration(zones[i] * 1000) : '0m'}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

/** A stat: label, then the value (as on Progress). */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[13px] text-muted">{label}</p>
      <p className="text-[24px] leading-tight font-bold">{value}</p>
    </div>
  )
}
