import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getExercises, getWorkouts, type Workout } from '../api'
import { Group, Page, Segmented, Status, tintedButton, WorkoutRow } from '../components'
import { parseDate, realDay, workoutStart } from '../dates'
import { healthConnected } from '../health'
import { Icon } from '../icons'
import { failure, usePolling } from '../usePolling'
import { filterWorkouts, personalRecords, type WorkoutFilter } from '../workouts'

const SHOW: { value: WorkoutFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'logged', label: 'Logged' },
  { value: 'watch', label: 'Apple Watch' },
]

/** "October", or "October 2025" for another year: the title over each month's workouts. */
const month = (iso: string) => {
  const date = new Date(iso)
  return date.toLocaleDateString(undefined, { month: 'long', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

/**
 * Every finished workout, newest first, in a group for each month (Workouts → See All), and Log Past Workout. Shows
 * all of them, the ones you logged, or the ones from Apple Watch (`?show=`), and `?day=` keeps one day's, for a day
 * with several workouts on This Week or Progress's calendar.
 */
export default function HistoryPage() {
  const workouts = usePolling(getWorkouts, '/workouts')
  const exercises = usePolling(getExercises, '/exercises')
  const [params, setParams] = useSearchParams()
  const show = SHOW.find((o) => o.value === params.get('show'))?.value ?? 'all'
  const day = realDay(params.get('day')) // a bad link shows all days
  const setShow = (next: WorkoutFilter) =>
    setParams((p) => {
      if (next === 'all') p.delete('show')
      else p.set('show', next)
      return p
    }, { replace: true })
  // PRs against every workout, not just the ones shown; not worked out again when the filter changes.
  const records = useMemo(() => personalRecords(workouts.data ?? []), [workouts.data])
  const shown = filterWorkouts(workouts.data ?? [], show, day)
  // Newest first, so each month's workouts come one after another and the months stay in order.
  const months = new Map<string, Workout[]>()
  for (const workout of shown) {
    const title = month(workoutStart(workout))
    months.set(title, [...(months.get(title) ?? []), workout])
  }

  return (
    <Page
      title={day ? parseDate(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : 'History'}
      back={{ to: '/workouts', label: 'Workouts' }}
    >
      {!day && (
        <Link to="/workouts/log" className={`w-full ${tintedButton}`}>
          <Icon name="plus" className="size-5" />
          Log Past Workout
        </Link>
      )}
      <Segmented label="Show workouts" options={SHOW} value={show} onChange={setShow} />
      <Status loading={workouts.data === undefined && !workouts.error} error={failure(workouts)} onRetry={workouts.reload} />
      {workouts.data?.length === 0 && <p className="text-muted">No workouts yet. Finish one and it shows up here.</p>}
      {!!workouts.data?.length && shown.length === 0 && (
        <p className="text-muted">{show === 'watch' && !healthConnected() ? 'No Apple Watch workouts yet. Connect Apple Health in Settings to bring them in.' : 'No workouts here.'}</p>
      )}
      {[...months].map(([title, list]) => (
        <Group key={title} title={title}>
          {list.map((workout) => (
            <WorkoutRow key={workout.id} workout={workout} exercises={exercises.data ?? []} prs={records.get(workout.id)?.size ?? 0} />
          ))}
        </Group>
      ))}
    </Page>
  )
}
