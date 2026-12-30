import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { getExercises, getMaxes, getWorkouts, isCardio, saveWorkout, type Exercise, type TestedMax, type Workout, type WorkoutSet } from '../api'
import { readJson, write } from '../cache'
import { Card, dangerButton, field, Notice, plainButton, primaryButton, Sheet, SupersetGroup, tintedButton } from '../components'
import { workoutStart } from '../dates'
import { blockOf, leaveSuperset, loadDraft, replaceExercise, restsAfter, sameName, saveDraft, supersetWithNext, toSet, toWorkout, type Draft, type DraftExercise, type DraftSet } from '../draft'
import { FULL_GYM, swapsFor } from '../equipment'
import { ExercisePicker } from '../ExercisePicker'
import { syncHealth } from '../health'
import { LiftIcon } from '../LiftFigure'
import { equipmentOf } from '../lifts'
import { ExerciseMenu, SetMenu, type ExerciseAction } from '../LoggerMenus'
import { haptic, notifyRestEnd } from '../notify'
import { activityState, endWorkout, isLive, showWorkout } from '../liveActivity'
import { Icon } from '../icons'
import { setsText, shareText } from '../shareCard'
import { DELETE_WIDTH, useSwipe } from '../swipe'
import { decimalText, loadUnit, toDisplay, toInputText, unitLabel, unitName, type Unit } from '../units'
import { useNow, usePolling, useTitle } from '../usePolling'
import { WeightInput } from '../WeightInput'
import {
  BARBELL,
  formatCardio,
  formatClock,
  formatDay,
  formatMiles,
  formatSet,
  formatWeight,
  groupSupersets,
  isCardioSet,
  isLift,
  livePr,
  move,
  oneRepMax,
  parseDuration,
  platesPerSide,
  plural,
  previousFor,
  recentExercises,
  recentSessions,
  role,
  SET_KINDS,
  setLabels,
  showWeight,
  suggestWeight,
} from '../workouts'
import { estimatedMax } from '../maxes'

/** `fn`, keeping each answer: for an exercise's history (and `block`, see blockOf), which stays the same while you log. */
function remember<T>(fn: (exerciseId: number, block: number) => T): (exerciseId: number, block?: number) => T {
  const answers = new Map<string, T>()
  return (exerciseId, block = 0) => {
    const key = `${exerciseId}-${block}`
    if (!answers.has(key)) answers.set(key, fn(exerciseId, block))
    return answers.get(key)!
  }
}

/**
 * What you did last time: an exercise's sets in your last 3 workouts with this name, so a heavy and a light day each go by
 * their own, or in any when there's none. `newer`: the workout with another name you've done it in since, with only its
 * sets. `workouts`: the ones before this one, newest first. `block`: see blockOf.
 */
function lastTime(workouts: Workout[], name: string, exerciseId: number, block: number): { history: WorkoutSet[][]; newer?: Workout } {
  const any = recentSessions(workouts, exerciseId, 3, block)
  // The second of an exercise that's in this workout twice goes by the first one's when no workout has had two.
  if (!any.length && block) return lastTime(workouts, name, exerciseId, 0)
  const history = recentSessions(sameName(workouts, name), exerciseId, 3, block)
  if (!history.length) return { history: any }
  const latest = workouts.find((w) => recentSessions([w], exerciseId, 1, block).length)!
  return { history, newer: sameName([latest], name).length ? undefined : { ...latest, sets: any[0] } }
}

/** Rest after a checked-off set: 90 seconds, unless you choose another length for the exercise (kept on this device). */
const REST_SECONDS = 90
const REST_CHOICES = [0, 30, 60, 90, 120, 180, 300]
const REST_KEY = 'forge.rest'
const restEndsAt = (seconds: number) => Date.now() + seconds * 1000

const loadRests = () => readJson<Record<number, number>>(REST_KEY) ?? {}

// The chime when a rest is up. Browsers only let a page play sound after a tap, so checking off a set wakes it up.
let audio: AudioContext | undefined
function wakeAudio() {
  try {
    audio ??= new AudioContext()
    void audio.resume()
  } catch {
    // no Web Audio: the timer still shows
  }
}
function chime() {
  const ctx = audio
  if (ctx?.state !== 'running') return
  for (const [i, frequency] of [880, 1175].entries()) {
    const start = ctx.currentTime + i * 0.2
    const tone = ctx.createOscillator()
    const volume = ctx.createGain()
    tone.frequency.value = frequency
    volume.gain.setValueAtTime(0.0001, start)
    volume.gain.exponentialRampToValueAtTime(0.25, start + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.6)
    tone.connect(volume).connect(ctx.destination)
    tone.start(start)
    tone.stop(start + 0.6)
  }
}

/** The set table's columns, for its header and each row: set, previous, weight (or miles), reps (or time), done. */
const setColumns = 'grid grid-cols-[2rem_1fr_4.5rem_4rem_2.75rem] items-center gap-x-2 px-0.5'

const chip = 'flex min-h-9 items-center gap-1.5 rounded-full bg-fill px-3 text-[15px] font-medium active:opacity-70'

/** How long a deleted set can be brought back with Undo. */
const UNDO_SECONDS = 8

/** A set in short, as in the Previous column: "135 × 8", "12 reps", or for cardio "3.1 mi". */
const shortSet = (set: WorkoutSet) => (isCardioSet(set) ? formatCardio(set) : set.weight > 0 ? `${formatWeight(toDisplay(set.weight))} × ${set.reps}` : `${set.reps} reps`)

/** The workout in progress (/workouts/active). Started from Home or the Workouts tab, which put it on this phone. */
export default function LoggerPage() {
  const [draft, setDraft] = useState(loadDraft)
  const workouts = usePolling(getWorkouts, '/workouts')
  const exercises = usePolling(getExercises, '/exercises')
  const maxes = usePolling(getMaxes, '/maxes')

  // Every change is kept on this device at once, so a reload or a closed tab loses nothing.
  const update = (next: Draft) => {
    saveDraft(next)
    setDraft(next)
  }

  if (!draft) return <Navigate to="/workouts" replace />
  return <Logger draft={draft} update={update} workouts={workouts.data ?? []} exercises={exercises.data ?? []} tested={maxes.data ?? []} />
}

function Logger({ draft, update, workouts, exercises, tested }: {
  draft: Draft
  update: (draft: Draft) => void
  workouts: Workout[]
  exercises: Exercise[]
  tested: TestedMax[]
}) {
  const navigate = useNavigate()
  const now = useNow()
  const [picker, setPicker] = useState<{ replacing?: number }>() // open for Add Exercise, or to replace that exercise
  const [deleted, setDeleted] = useState<{ exercise: number; index: number; set: DraftSet }>() // for Undo, for a few seconds
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string>()
  const [rests, setRests] = useState(loadRests)
  const [plateWeight, setPlateWeight] = useState<string>() // the plate calculator is open, starting at this weight
  const [openRow, setOpenRow] = useState<string>() // the set row swiped open to its Delete button, as "exercise-set"
  const byId = new Map(exercises.map((e) => [e.id, e])) // one made in the picker is in it as soon as it's saved
  const names = new Map(exercises.map((e) => [e.id, e.name]))
  const cardio = new Set(exercises.filter(isCardio).map((e) => e.id))
  const legs = new Set(exercises.filter((e) => e.muscleGroup === 'Legs').map((e) => e.id))
  useTitle(draft.name || 'Workout')

  // The workout is done with this page: leave it, and stop keeping it on the phone.
  // `finished`: a new workout just saved, for the detail page to say so (and offer to update the routine it came from).
  const close = (to: string, finished = false) => {
    saveDraft(undefined)
    void notifyRestEnd(undefined)
    void endWorkout()
    navigate(to, { replace: true, state: finished ? { finished, routineId: draft.routineId, exercises: draft.exercises } : undefined })
  }

  // A change to the sets means the workout isn't over yet: a new Finish sets the end time again.
  const setExercises = (list: DraftExercise[], rest?: Pick<Draft, 'restEndsAt' | 'restTotal'>) =>
    update({ ...draft, exercises: list, ...rest, finishedAt: draft.editing ? draft.finishedAt : undefined })
  const withSet = (e: number, s: number, change: Partial<DraftSet>) =>
    draft.exercises.map((ex, i) => (i !== e ? ex : { ...ex, sets: ex.sets.map((set, j) => (j !== s ? set : { ...set, ...change })) }))

  // Your history doesn't change while you log, but the page renders on every keystroke and every second (the clock),
  // so each exercise's last 3 workouts and best before today are worked out once. A saved workout you edit goes by the
  // ones before it, not by later ones.
  const earlier = useMemo(() => workouts.filter((w) => w.startedAt < draft.startedAt), [workouts, draft.startedAt])
  const sessions = useMemo(() => remember((exerciseId, block) => lastTime(earlier, draft.name, exerciseId, block)), [earlier, draft.name])
  const bestBefore = useMemo(() => remember((exerciseId: number) => estimatedMax(workouts.filter((w) => w.id !== draft.id), tested, exerciseId)?.value), [workouts, tested, draft.id])
  // Set `s` of an exercise among all the sets last time's are matched with (see blockOf).
  const lookUp = (ex: DraftExercise, s: number) => {
    const { block, before } = blockOf(draft.exercises, draft.exercises.indexOf(ex))
    return { ...sessions(ex.exerciseId, block), sets: [...before, ...ex.sets], index: before.length + s }
  }
  // The weight to try for set `s`, from the last 3 workouts with this exercise and its own sets checked off so far.
  const suggestionFor = (ex: DraftExercise, s: number) => {
    const { history, sets, index } = lookUp(ex, s)
    const today = sets.map((set, i) => (i < index - s ? undefined : toSet(ex.exerciseId, set)))
    return suggestWeight({ history, today, index, sets, legs: legs.has(ex.exerciseId) })
  }
  // What last time says for set `s`: its set then, and the weight to try now.
  const hintFor = (ex: DraftExercise, s: number) => {
    const { history, sets, index } = lookUp(ex, s)
    const last = previousFor(history[0] ?? [], sets, index)
    return last && { last, weight: suggestionFor(ex, s)?.weight ?? last.weight }
  }
  // The same set in a newer workout with another name, when it had another weight.
  const newerFor = (ex: DraftExercise, s: number) => {
    const { history, newer, sets, index } = lookUp(ex, s)
    const set = newer && previousFor(newer.sets, sets, index)
    return set?.weight && set.weight !== previousFor(history[0], sets, index)?.weight ? `Newer: ${formatSet(set)} in ${newer!.name}, ${formatDay(workoutStart(newer!))}` : undefined
  }
  const restFor = (exerciseId: number) => rests[exerciseId] ?? REST_SECONDS
  const changeRest = (exerciseId: number, seconds: number) => {
    const next = { ...rests, [exerciseId]: seconds }
    setRests(next)
    write(REST_KEY, JSON.stringify(next))
  }

  // In the iPhone app you feel a set checked off: a tap, or a stronger buzz when it's a new PR.
  const checkOff = (e: number, s: number, change: Partial<DraftSet>, rest?: Pick<Draft, 'restEndsAt' | 'restTotal'>) => {
    const list = withSet(e, s, { ...change, done: true })
    const { exerciseId, sets } = list[e]
    const pr = livePr(workouts, exerciseId, sets.map((set) => toSet(exerciseId, set)), draft.editing ? draft.id : undefined)
    void haptic(pr === s ? 'success' : 'tap')
    setExercises(list, rest)
  }

  // Checking off a set fills empty fields from last time (like Strong), with the suggested weight (suggestWeight), and
  // starts the rest timer (in a superset, after each round). Cardio has no rest timer, and fills in last time's only
  // when both are empty.
  const toggleDone = (e: number, s: number) => {
    const ex = draft.exercises[e]
    const set = ex.sets[s]
    if (set.done) return setExercises(withSet(e, s, { done: false }))
    wakeAudio()
    const hint = hintFor(ex, s)
    if (cardio.has(ex.exerciseId)) {
      const last = !set.distance && !set.time ? hint?.last : undefined
      const distance = last ? (last.distance ? String(last.distance) : '') : (set.distance ?? '')
      const time = last ? (last.durationSeconds ? formatClock(last.durationSeconds * 1000) : '') : (set.time ?? '')
      if (!(Number(distance) > 0) && !(parseDuration(time) > 0)) return setMessage('Enter a distance or time first, then check it off.')
      setMessage(undefined)
      return checkOff(e, s, { distance, time })
    }
    const reps = set.reps || (hint ? String(hint.last.reps) : '')
    if (!(Number(reps) > 0)) return setMessage('Enter the reps first, then check the set off.')
    setMessage(undefined)
    const weight = set.weight || (hint ? String(hint.weight) : '')
    const rest = restFor(ex.exerciseId)
    const rests = !draft.editing && rest > 0 && restsAfter(draft.exercises, e)
    checkOff(e, s, { weight, reps }, rests ? { restEndsAt: restEndsAt(rest), restTotal: rest } : undefined)
  }

  const addSet = (e: number) => {
    const last = draft.exercises[e].sets.at(-1)
    setExercises(draft.exercises.map((ex, i) => (i !== e ? ex : { ...ex, sets: [...ex.sets, last ? { ...last, done: false } : { weight: '', reps: '', done: false }] })))
  }
  // Any set can go, and comes back where it was with Undo.
  const deleteSet = (e: number, s: number) => {
    setDeleted({ exercise: e, index: s, set: draft.exercises[e].sets[s] })
    setExercises(draft.exercises.map((ex, i) => (i !== e ? ex : { ...ex, sets: ex.sets.filter((_, j) => j !== s) })))
  }
  const undoDelete = ({ exercise, index, set }: NonNullable<typeof deleted>) => {
    setDeleted(undefined)
    setExercises(draft.exercises.map((ex, i) => (i !== exercise ? ex : { ...ex, sets: [...ex.sets.slice(0, index), set, ...ex.sets.slice(index)] })))
  }
  useEffect(() => {
    if (!deleted) return
    const timer = setTimeout(() => setDeleted(undefined), UNDO_SECONDS * 1000)
    return () => clearTimeout(timer)
  }, [deleted])

  // Removing or replacing an exercise loses its checked-off sets, so then it asks first. True when it may go ahead.
  const confirmLosingSets = (e: number, question: string) => !draft.exercises[e].sets.some((s) => s.done) || confirm(question)
  // An exercise's sets checked off so far, as text (shareCard.ts), to send mid-workout.
  const shareSets = async (e: number) => {
    const { exerciseId, sets } = draft.exercises[e]
    const text = setsText(sets.flatMap((s) => toSet(exerciseId, s) ?? []))
    if (!text) return setMessage('Check off a set first, then share it.')
    try {
      setMessage((await shareText(`${names.get(exerciseId) ?? 'Exercise'}: ${text}`)) ? 'Copied. Paste it anywhere.' : undefined)
    } catch (error) {
      setMessage((error as Error).message)
    }
  }
  const chooseForExercise = (e: number, action: ExerciseAction) => {
    if (action === 'share') return void shareSets(e)
    const name = names.get(draft.exercises[e].exerciseId) ?? 'this exercise'
    // The exercises are about to change places or sets, so Undo could put a deleted set back in the wrong one.
    setDeleted(undefined)
    switch (action) {
      case 'up':
      case 'down':
        return setExercises(move(draft.exercises, e, action === 'up' ? -1 : 1))
      case 'replace':
        if (confirmLosingSets(e, `Replace ${name}? Its checked-off sets are cleared.`)) setPicker({ replacing: e })
        return
      case 'superset':
        return setExercises(supersetWithNext(draft.exercises, e))
      case 'leave':
        return setExercises(leaveSuperset(draft.exercises, e))
      case 'remove':
        if (confirmLosingSets(e, `Remove ${name} and its sets?`)) setExercises(draft.exercises.filter((_, i) => i !== e))
    }
  }
  const pick = (exercise: Exercise) => {
    const replacing = picker?.replacing
    setPicker(undefined)
    setExercises(
      replacing === undefined
        ? [...draft.exercises, { exerciseId: exercise.id, sets: [{ weight: '', reps: '', done: false }] }]
        : draft.exercises.map((ex, i) => (i === replacing ? replaceExercise(ex, exercise.id, isCardio(exercise)) : ex)),
    )
  }
  // Replace lists the exercise's swaps first: all of them, since the picker hides the ones you lack equipment for.
  const replaced = picker?.replacing === undefined ? undefined : byId.get(draft.exercises[picker.replacing].exerciseId)
  const swaps = replaced && { title: 'Swaps', ids: swapsFor(replaced, exercises, FULL_GYM).map((e) => e.id) }
  // The plate calculator starts at the next set's weight: typed in, or the one to try from last time.
  const openPlates = (ex: DraftExercise) => {
    const next = Math.max(0, ex.sets.findIndex((set) => !set.done))
    const weight = ex.sets[next] && (ex.sets[next].weight || hintFor(ex, next)?.weight)
    setPlateWeight(weight ? toInputText(String(weight)) : '')
  }

  const finish = async () => {
    if (saving) return
    const finishedAt = draft.finishedAt ?? new Date().toISOString()
    const workout = toWorkout(draft, finishedAt)
    // A set you emptied after checking it off would be left out.
    const emptied = draft.exercises.find((ex) => ex.sets.some((s) => s.done && !toSet(ex.exerciseId, s)))?.exerciseId
    if (emptied) {
      const missing = cardio.has(emptied) ? 'a distance or time. Enter one' : 'reps. Enter them'
      return setMessage(`${names.get(emptied) ?? 'An exercise'} has a checked-off set without ${missing}, or uncheck it.`)
    }
    if (workout.sets.length === 0) return setMessage('Check off at least one set (✓) to save this workout.')
    // Keep the end time with the draft, so a retry after a failed save keeps the real one.
    const pending = { ...draft, finishedAt }
    update(pending)
    setSaving(true)
    setMessage(undefined)
    try {
      await saveWorkout(pending.id, workout)
      void syncHealth(true).catch(() => {}) // what the Watch recorded of it, if that's in Health already
      close(`/workouts/history/${pending.id}`, !pending.editing)
    } catch (error) {
      setSaving(false)
      setMessage((error as Error).message) // the phone couldn't save it (full): the draft stays, Finish tries again
    }
  }

  const discard = () => {
    if (!confirm(draft.editing ? 'Discard your changes to this workout?' : "Discard this workout? Its sets won't be saved.")) return
    close(draft.editing ? `/workouts/history/${draft.id}` : '/workouts')
  }

  const totalSets = draft.exercises.reduce((n, ex) => n + ex.sets.length, 0)
  const doneSets = draft.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.done).length, 0)

  // The clock now, not `now`: that's up to a second old, so a 90 s rest would start at 1:31. `now` still re-renders it.
  // Clamping to restTotal instead would freeze the timer after +30 s, which can take it past restTotal.
  // oxlint-disable-next-line react/purity
  const restLeft = draft.restEndsAt ? Math.ceil((draft.restEndsAt - Date.now()) / 1000) : 0
  // When the rest is up: a chime, and in the iPhone app a buzz. Then the timer goes away.
  // Coming back long after (the page was closed or in the background) only clears it.
  const restOver = !!draft.restEndsAt && restLeft <= 0
  const endRest = useEffectEvent(() => {
    if (Date.now() - (draft.restEndsAt ?? 0) < 5000) {
      chime()
      void haptic('warning')
    }
    update({ ...draft, restEndsAt: undefined, restTotal: undefined })
  })
  useEffect(() => {
    if (restOver) endRest()
  }, [restOver])
  // In the iPhone app, the end of the rest also comes as a notification, for a locked phone.
  useEffect(() => {
    void notifyRestEnd(draft.restEndsAt)
  }, [draft.restEndsAt])
  // In the iPhone app, the workout is on the Lock Screen, in the Dynamic Island, and on the Watch too. It's sent only
  // when what it shows changes (typing a weight doesn't), and comes down once the workout is finished.
  const liveActivity = isLive(draft) ? JSON.stringify(activityState(draft, names)) : undefined
  useEffect(() => {
    if (liveActivity) void showWorkout(JSON.parse(liveActivity))
    else void endWorkout()
  }, [liveActivity])

  // One exercise's card, and the Undo for a set deleted from it. `superset`: the exercises done with it as a superset,
  // itself included (only itself when it isn't in one).
  const exerciseCard = (e: number, superset: number[]) => {
    const ex = draft.exercises[e]
    const name = names.get(ex.exerciseId) ?? 'Exercise'
    const isCardioExercise = cardio.has(ex.exerciseId)
    // The weight to try next, for the first set not checked off yet (none for cardio, bodyweight, or a new exercise).
    const upNext = ex.sets.findIndex((s) => !s.done)
    const next = upNext >= 0 ? suggestionFor(ex, upNext) : undefined
    const rest = restFor(ex.exerciseId)
    const done = ex.sets.map((s) => toSet(ex.exerciseId, s))
    // For the first working set: the ones after it go by today's.
    const newer = next && role(ex.sets[upNext]) === 'working' && !done.some((s) => s && role(s) === 'working') ? newerFor(ex, upNext) : undefined
    const pr = livePr(workouts, ex.exerciseId, done, draft.editing ? draft.id : undefined)
    // The best estimated 1-rep max checked off so far, next to your best before this workout.
    const bestToday = Math.max(0, ...done.filter((s) => s && isLift(s)).map((s) => oneRepMax(s!.weight, s!.reps)))
    const best = bestToday ? bestBefore(ex.exerciseId) : undefined
    const labels = setLabels(ex.sets)
    const menu = (
      <ExerciseMenu
        name={name}
        canMoveUp={e > 0}
        canMoveDown={e < draft.exercises.length - 1}
        canSupersetWithNext={e < draft.exercises.length - 1 && !superset.includes(e + 1)}
        inSuperset={superset.length > 1}
        onChoose={(action) => chooseForExercise(e, action)}
      />
    )
    return (
      <Fragment key={`${ex.exerciseId}-${e}`}>
        <ExerciseCard name={name} exercise={byId.get(ex.exerciseId)} allDone={ex.sets.length > 0 && ex.sets.every((s) => s.done)} menu={menu}>
          {!isCardioExercise && (
            <div className="mt-1 flex flex-wrap gap-2">
              {/* The phone's own picker under a chip: a tap anywhere on the chip opens it. */}
              <label className={`relative ${chip} focus-within:ring-2 focus-within:ring-coral`}>
                <Icon name="clock" className="size-4 text-muted" />
                {rest ? `Rest ${formatClock(rest * 1000)}` : 'No rest timer'}
                <select
                  value={rest}
                  onChange={(event) => changeRest(ex.exerciseId, Number(event.target.value))}
                  aria-label={`Rest after each set of ${name}`}
                  className="absolute inset-0 opacity-0"
                >
                  {REST_CHOICES.map((seconds) => (
                    <option key={seconds} value={seconds}>
                      {seconds ? `Rest ${formatClock(seconds * 1000)}` : 'No rest timer'}
                    </option>
                  ))}
                </select>
              </label>
              {equipmentOf(name) === 'barbell' && (
                <button onClick={() => openPlates(ex)} className={chip}>
                  <Icon name="plates" className="size-4 text-muted" />
                  Plates
                </button>
              )}
            </div>
          )}
          {next && <p className="mt-2 text-[15px] text-green-ink">Next: {showWeight(next.weight)} × {next.reps} · {next.reason}</p>}
          {newer && <p className="text-[13px] text-muted">{newer}</p>}
          <div className="mt-2 text-center text-[15px]">
            <div className={`${setColumns} mb-0.75 text-[13px] font-semibold text-muted`}>
              <span>SET</span>
              <span>PREVIOUS</span>
              <span>{isCardioExercise ? 'MI' : unitLabel().toUpperCase()}</span>
              <span>{isCardioExercise ? 'TIME' : 'REPS'}</span>
              {/* A real cell: an sr-only element alone is taken out of the grid and would shift every row. */}
              <span>
                <span className="sr-only">Done</span>
              </span>
            </div>
            {ex.sets.map((set, s) => {
              const hint = hintFor(ex, s)
              const last = hint?.last
              // What screen readers call the set: a kind's name stands in for its letter.
              const setName = set.kind ? SET_KINDS[set.kind].name : `Set ${labels[s]}`
              const change = (patch: Partial<DraftSet>) => setExercises(withSet(e, s, patch))
              const row = `${e}-${s}`
              const label = (
                <SetMenu
                  label={labels[s]}
                  name={setName}
                  kind={set.kind}
                  pr={s === pr}
                  cardio={isCardioExercise}
                  onKind={(kind) => change({ kind })}
                  onDelete={() => deleteSet(e, s)}
                />
              )
              return (
                <SetRow
                  key={s}
                  name={setName}
                  label={label}
                  done={set.done}
                  previous={last && shortSet(last)}
                  fields={
                    isCardioExercise
                      ? [
                          { label: `${setName} distance in miles`, value: set.distance ?? '', placeholder: last?.distance ? formatMiles(last.distance) : undefined, mode: 'decimal', onChange: (distance) => change({ distance: decimalText(distance) }) },
                          { label: `${setName} time, in minutes or minutes:seconds`, value: set.time ?? '', placeholder: last?.durationSeconds ? formatClock(last.durationSeconds * 1000) : 'min', mode: 'decimal', onChange: (time) => change({ time: decimalText(time) }) },
                        ]
                      : [
                          { label: `${setName} weight in ${unitName()}`, value: set.weight, placeholder: hint && `${hint.weight > hint.last.weight ? '↑' : ''}${formatWeight(toDisplay(hint.weight))}`, mode: 'decimal', weight: true, onChange: (weight) => change({ weight }) },
                          { label: `${setName} reps`, value: set.reps, placeholder: last && String(last.reps), mode: 'numeric', onChange: (reps) => change({ reps }) },
                        ]
                  }
                  onToggle={() => toggleDone(e, s)}
                  open={openRow === row}
                  onOpen={(open) => setOpenRow(open ? row : undefined)}
                  onDelete={() => {
                    setOpenRow(undefined)
                    deleteSet(e, s)
                  }}
                />
              )
            })}
          </div>
          {bestToday > 0 && (
            <p className="mt-2 text-[13px] text-muted tabular-nums">
              Est. 1-rep max today {showWeight(bestToday, true)}{best ? ` · best ${showWeight(best, true)}` : ''}
            </p>
          )}
          <button onClick={() => addSet(e)} className={`mt-2 ${plainButton}`}>
            <Icon name="plus" className="size-5" />
            Add Set
          </button>
        </ExerciseCard>
        {deleted?.exercise === e && (
          <Notice>
            <span className="flex items-center justify-between gap-3">
              Deleted a set of {name}.
              <button onClick={() => undoDelete(deleted)} className={`-my-3 font-semibold ${plainButton}`}>
                Undo
              </button>
            </span>
          </Notice>
        )}
      </Fragment>
    )
  }

  const finishLabel = saving ? 'Saving…' : draft.editing ? 'Save' : 'Finish'

  return (
    <>
      {/* Like an iOS nav bar: Back keeps the workout going (it stays on this phone); Finish saves it. */}
      <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 flex items-center justify-between bg-canvas/85 px-2 backdrop-blur-md">
        <button onClick={() => navigate('/workouts')} className={plainButton}>
          <Icon name="chevronLeft" className="size-7" />
          Workouts
        </button>
        <button onClick={finish} disabled={saving} className={`${plainButton} px-3 font-semibold`}>
          {finishLabel}
        </button>
      </div>

      <div>
        <input
          value={draft.name}
          onChange={(e) => update({ ...draft, name: e.target.value })}
          aria-label="Workout name"
          maxLength={100}
          className="w-full rounded-lg bg-transparent text-[34px] leading-tight font-bold tracking-tight outline-none focus:ring-2 focus:ring-coral"
        />
        <p className="text-muted tabular-nums">
          {draft.editing ? `Editing · ${formatDay(workoutStart(draft))}` : formatClock(now.getTime() - Date.parse(draft.startedAt))}
          {totalSets > 0 && ` · ${doneSets} of ${plural(totalSets, 'set')}`}
        </p>
      </div>

      {draft.exercises.length === 0 && <p className="text-muted">Add your first exercise to get going.</p>}

      {groupSupersets([...draft.exercises.keys()], (e) => draft.exercises[e].superset).map((superset) =>
        superset.length > 1 ? <SupersetGroup key={`superset-${superset[0]}`}>{superset.map((e) => exerciseCard(e, superset))}</SupersetGroup> : exerciseCard(superset[0], superset),
      )}

      <button onClick={() => setPicker({})} className={`w-full ${tintedButton}`}>
        <Icon name="plus" className="size-5" />
        Add Exercise
      </button>

      {message && <Notice>{message}</Notice>}

      <button onClick={finish} disabled={saving} className={primaryButton}>
        {saving ? 'Saving…' : draft.editing ? 'Save Changes' : 'Finish Workout'}
      </button>
      <button onClick={discard} className={dangerButton}>
        {draft.editing ? 'Cancel Editing' : 'Discard Workout'}
      </button>

      {restLeft > 0 && (
        <>
          <div className="h-20" aria-hidden />
          <RestTimer
            seconds={restLeft}
            total={draft.restTotal ?? REST_SECONDS}
            onAdjust={(by) => update({ ...draft, restEndsAt: Math.max(Date.now(), draft.restEndsAt! + by * 1000) })}
            onSkip={() => update({ ...draft, restEndsAt: undefined, restTotal: undefined })}
          />
        </>
      )}

      {picker && (
        <ExercisePicker
          title={picker.replacing === undefined ? 'Add Exercise' : 'Replace Exercise'}
          exercises={exercises}
          suggested={swaps}
          recent={recentExercises(workouts)}
          onPick={pick}
          onClose={() => setPicker(undefined)}
        />
      )}
      {plateWeight !== undefined && <PlateSheet initial={plateWeight} onClose={() => setPlateWeight(undefined)} />}
    </>
  )
}

/**
 * An exercise's card: its icon (once the exercise list has loaded), name and ⋯ menu over its sets. Once every set is
 * checked off its name gets a check, and the card stays open so Add Set is one tap away for another.
 */
function ExerciseCard({ name, exercise, allDone, menu, children }: {
  name: string
  exercise: Exercise | undefined
  allDone: boolean
  menu: ReactNode
  children: ReactNode
}) {
  return (
    <Card>
      <div className="flex items-center gap-3">
        {exercise && <LiftIcon exercise={exercise} />}
        <h2 className="flex min-w-0 flex-1 items-center gap-1.5 font-semibold text-coral-ink">
          {name}
          {allDone && (
            <>
              <Icon name="check" className="size-5 shrink-0 stroke-[3] text-green-ink" />
              <span className="sr-only">, all sets done</span>
            </>
          )}
        </h2>
        {menu}
      </div>
      {children}
    </Card>
  )
}

/** One input in a set row: weight and reps, or a cardio distance and time. */
interface SetField {
  label: string
  value: string
  placeholder: string | undefined
  mode: 'decimal' | 'numeric'
  weight?: boolean // a draft's weight in pounds, typed in your unit
  onChange: (value: string) => void
}

/**
 * A set's row. It swipes left to show its Delete button, as in iOS lists (`open`: swiped open, one row at a time).
 * VoiceOver deletes from the set's menu instead.
 */
function SetRow({ name, label, done, previous, fields, onToggle, open, onOpen, onDelete }: {
  name: string // what screen readers call the set: "Set 2", "Warm-up"
  label: ReactNode // the first cell: the set's label and its menu
  done: boolean
  previous: string | undefined
  fields: SetField[]
  onToggle: () => void
  open: boolean
  onOpen: (open: boolean) => void
  onDelete: () => void
}) {
  const input = `${field} px-1 text-center ${done ? 'bg-green/15' : ''}`
  const deleteButton = useRef<HTMLButtonElement>(null)
  const swipe = useSwipe(open, onOpen, deleteButton)
  // The padding keeps focus rings clear of the edges, which clip the row as it slides.
  const row = `${setColumns} relative touch-pan-y bg-surface py-0.75 ${swipe.dragging ? '' : 'motion-safe:transition-transform'}`
  return (
    <div className="relative overflow-hidden rounded-xl">
      {swipe.offset < 0 && (
        <button ref={deleteButton} onClick={onDelete} aria-label={`Delete ${name}`} style={{ width: DELETE_WIDTH }} className="absolute inset-y-0 right-0 bg-red-600 font-semibold text-white active:opacity-70">
          Delete
        </button>
      )}
      <div {...swipe.row} style={{ transform: `translateX(${swipe.offset}px)` }} className={row}>
        {label}
        <span className="truncate text-muted">{previous ?? '–'}</span>
        {fields.map((f) => {
          const props = { inputMode: f.mode, placeholder: f.placeholder, 'aria-label': f.label, className: input }
          return f.weight ? (
            <WeightInput key={f.label} value={f.value} onChange={f.onChange} {...props} />
          ) : (
            <input key={f.label} value={f.value} onChange={(e) => f.onChange(e.target.value)} {...props} />
          )
        })}
        <button
          onClick={onToggle}
          role="checkbox"
          aria-checked={done}
          aria-label={`${name} done`}
          className={`grid size-11 place-items-center rounded-xl transition ${done ? 'bg-green-strong text-white' : 'bg-fill text-muted'}`}
        >
          <Icon name="check" className="size-5 stroke-[3]" />
        </button>
      </div>
    </div>
  )
}

/** Counts down above the tab bar. It counts to a saved end time, so it stays right across reloads and backgrounding. */
function RestTimer({ seconds, total, onAdjust, onSkip }: { seconds: number; total: number; onAdjust: (by: number) => void; onSkip: () => void }) {
  const button = 'min-h-11 rounded-xl bg-coral/12 px-3 text-[15px] font-semibold text-coral-ink active:opacity-70'
  return (
    <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 border-t border-line bg-surface/95 backdrop-blur-md">
      {/* How much rest is left, as a Sunrise bar along the top, thick enough to read at a glance from the bench. */}
      <div className="h-1.5 bg-linear-to-r from-coral to-pink motion-safe:transition-[width] motion-safe:duration-1000 motion-safe:ease-linear" style={{ width: `${Math.min(100, (seconds / total) * 100)}%` }} />
      <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-4 py-2.5">
        <p role="timer" aria-live="off" className="text-[28px] leading-tight font-bold tabular-nums">
          Rest {formatClock(seconds * 1000)}
        </p>
        <div className="flex gap-2">
          <button onClick={() => onAdjust(-15)} className={button} aria-label="15 seconds less">
            −15s
          </button>
          <button onClick={() => onAdjust(15)} className={button} aria-label="15 seconds more">
            +15s
          </button>
          <button onClick={onSkip} className={button}>
            Skip
          </button>
        </div>
      </div>
    </div>
  )
}

/** Plate heights, as a share of the heaviest plate's. */
const PLATE_HEIGHT: Record<Unit, Record<number, number>> = {
  lb: { 45: 100, 35: 88, 25: 76, 10: 58, 5: 46, 2.5: 36 },
  kg: { 25: 100, 20: 92, 15: 82, 10: 68, 5: 52, 2.5: 40, 1.25: 32 },
}

/** Which plates go on each side of the bar for a total weight in your unit (Plates, on a barbell exercise). */
function PlateSheet({ initial, onClose }: { initial: string; onClose: () => void }) {
  const [weight, setWeight] = useState(initial)
  const unit = loadUnit()
  const { bar } = BARBELL[unit]
  const total = Number(weight) || 0
  const { plates, loaded } = platesPerSide(total, unit)
  return (
    <Sheet title="Plates" onClose={onClose}>
      <input
        value={weight}
        onChange={(e) => setWeight(decimalText(e.target.value))}
        inputMode="decimal"
        placeholder={`Total weight, ${unit}`}
        aria-label={`Total weight in ${unitName(unit)}`}
        className={`${field} text-center text-[22px] font-semibold`}
      />
      <Card>
        <p className="text-[13px] font-semibold text-muted uppercase">Each side of a {bar} {unit} bar</p>
        {plates.length > 0 ? (
          <>
            {/* One end of the bar: its middle on the left, plates loaded heaviest first from the inside out. */}
            <div className="mt-3 flex h-24 items-center" aria-hidden>
              <span className="h-2.5 flex-1 rounded-l-full bg-line" />
              {plates.map((plate, i) => (
                <span key={i} className="ml-0.5 w-3.5 rounded-[4px] bg-linear-to-b from-coral to-pink" style={{ height: `${PLATE_HEIGHT[unit][plate]}%` }} />
              ))}
              <span className="h-2.5 w-6 rounded-r-full bg-line" />
            </div>
            <p className="mt-2 text-[22px] font-bold">{plates.map(formatWeight).join(' + ')}</p>
          </>
        ) : (
          <p className="mt-1">{total === 0 ? 'Enter the total weight.' : total < bar ? `That's less than the bar alone (${bar} ${unit}).` : 'Just the bar.'}</p>
        )}
        {total > bar && loaded !== total && <p className="mt-1 text-[15px] text-muted">That can't be loaded exactly with standard plates. This makes {formatWeight(loaded)} {unit}.</p>}
      </Card>
    </Sheet>
  )
}
