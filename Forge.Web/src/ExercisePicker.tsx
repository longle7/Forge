import { useState, type ReactNode } from 'react'
import { addExercise, MUSCLE_GROUPS, type Exercise } from './api'
import { Card, Notice, SearchInput, Sheet, tapArea, tintedButton } from './components'
import { available, FULL_GYM, loadEquipment, sameEquipment } from './equipment'
import { Icon } from './icons'
import { LiftIcon } from './LiftFigure'
import { EQUIPMENT_LABELS, filterChips, inFilter, muscleDetail, MUSCLE_LABELS, nameWithEquipment, REGIONS, tapChip, type Equipment, type MuscleFilter } from './lifts'
import { haptic } from './notify'
import { useAction } from './usePolling'

/**
 * Choose an exercise, or add a new one by name: for the workout logger and the plan editor. Chips narrow it to a muscle
 * group, then a muscle and a region of it (MuscleChips), and pick the group of a new one, then its equipment;
 * `suggested` (the logger's swaps) and `recent` (exercise IDs, most recent first) are listed on top. Once you've set your
 * equipment in Settings, the "Only my equipment" chip hides lifts you can't do. A full-screen Sheet, titled `title` (the
 * logger's Replace says so).
 */
export function ExercisePicker({ title = 'Add Exercise', exercises, suggested, recent = [], onPick, onClose }: {
  title?: string
  exercises: Exercise[]
  suggested?: { title: string; ids: number[] }
  recent?: number[]
  onPick: (exercise: Exercise) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<MuscleFilter>({})
  const [equipment, setEquipment] = useState<Equipment>('bodyweight')
  const [onlyMyEquipment, setOnlyMyEquipment] = useState(true)
  const { busy: adding, error, run } = useAction()
  const { group } = filter

  const myEquipment = loadEquipment()
  const limited = !sameEquipment(myEquipment, FULL_GYM)
  const shown = (e: Exercise) => !limited || !onlyMyEquipment || available(e, myEquipment)
  const q = query.trim()
  const matches = exercises.filter((e) => e.name.toLowerCase().includes(q.toLowerCase()) && inFilter(e, filter) && shown(e))
  // The lists on top, until you search or pick a muscle group.
  const listed = (ids: number[]) => (q || group ? [] : ids.map((id) => exercises.find((e) => e.id === id)).filter((e) => e !== undefined).filter(shown))
  const suggestedShown = listed(suggested?.ids ?? [])
  const recentShown = listed(recent)
  const isNew = !!q && !exercises.some((e) => e.name.toLowerCase() === q.toLowerCase())
  const newName = nameWithEquipment(q, equipment)
  // Enter picks the lift named exactly what you typed: "squat (barbell)" is Squat (Barbell), not Box Squat (Barbell).
  const best = matches.find((e) => e.name.toLowerCase() === q.toLowerCase()) ?? matches[0]

  const add = async (muscleGroup: string) => {
    await run(async () => {
      const exercise = await addExercise(newName, muscleGroup)
      void haptic('success')
      onPick(exercise)
    })
  }

  return (
    <Sheet title={title} full onClose={onClose}>
      <SearchInput value={query} onChange={setQuery} placeholder="Search exercises" onSubmit={() => best && onPick(best)} />
      <MuscleChips
        filter={filter}
        onChange={setFilter}
        first={
          limited && (
            <Chip on={onlyMyEquipment} onClick={() => setOnlyMyEquipment(!onlyMyEquipment)}>
              {onlyMyEquipment && <Icon name="check" className="size-4 stroke-[3]" />}
              Only my equipment
            </Chip>
          )
        }
      />
      {/* A new exercise goes in the muscle group you pick with the chips above, with the equipment you pick here. */}
      {isNew && group && (
        <Card>
          <EquipmentChips value={equipment} onChange={setEquipment} />
          <button onClick={() => add(group)} disabled={adding} className={`mt-3 w-full ${tintedButton}`}>
            {adding ? 'Adding…' : `Add “${newName}” to ${group}`}
          </button>
        </Card>
      )}
      {isNew && !group && <p className="px-1 text-[15px] text-muted">To add “{q}” as a new exercise, pick its muscle group above.</p>}
      {error && <Notice tone="error">{error}</Notice>}
      {suggested && suggestedShown.length > 0 && <List title={suggested.title} exercises={suggestedShown} onPick={onPick} />}
      {recentShown.length > 0 && <List title="Recent" exercises={recentShown} onPick={onPick} />}
      <List title={suggestedShown.length || recentShown.length ? 'All exercises' : undefined} exercises={matches} onPick={onPick} />
      {exercises.length === 0 && <p className="text-[15px] text-muted">The exercise list needs a connection the first time. Check your signal.</p>}
    </Sheet>
  )
}

/** Exercises to pick from, under a small `title` when there's one. */
function List({ title, exercises, onPick }: { title?: string; exercises: Exercise[]; onPick: (exercise: Exercise) => void }) {
  return (
    <>
      {title && <h3 className="px-1 pt-1 text-[13px] font-semibold text-muted uppercase">{title}</h3>}
      <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
        {exercises.map((exercise) => (
          <li key={exercise.id}>
            <button onClick={() => onPick(exercise)} className="flex min-h-12 w-full items-center gap-3 px-4 py-1 text-left active:bg-fill">
              <LiftIcon exercise={exercise} />
              <span className="min-w-0 flex-1">{exercise.name}</span>
              <span className="text-[15px] text-muted">{muscleDetail(exercise)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

/** A row of chips that scrolls sideways on a phone; py-1 makes room for the tap areas, which it would cut off. */
const chipRow = '-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]'

/**
 * Up to three rows of chips to narrow exercises by: the muscle groups, then the chosen group's muscles (Arms → Biceps,
 * Triceps, Forearms), then the chosen muscle's regions (Triceps → Long head, Lateral head, Medial head). `first` starts
 * the group row, like the picker's "Only my equipment".
 */
export function MuscleChips({ filter, onChange, first }: { filter: MuscleFilter; onChange: (filter: MuscleFilter) => void; first?: ReactNode }) {
  const { muscles, regions } = filterChips(filter)
  return (
    <div>
      <div className={chipRow}>
        {first}
        <div role="group" aria-label="Muscle group" className="flex gap-2">
          {[undefined, ...MUSCLE_GROUPS].map((group) => (
            <Chip key={group ?? 'All'} on={filter.group === group} onClick={() => onChange(tapChip(filter, { group }))}>
              {group ?? 'All'}
            </Chip>
          ))}
        </div>
      </div>
      {muscles.length > 0 && (
        <div role="group" aria-label="Muscle" className={chipRow}>
          {muscles.map((muscle) => (
            <Chip key={muscle} on={filter.muscle === muscle} onClick={() => onChange(tapChip(filter, { muscle }))}>
              {MUSCLE_LABELS[muscle]}
            </Chip>
          ))}
        </div>
      )}
      {regions.length > 0 && (
        <div role="group" aria-label="Region" className={chipRow}>
          {regions.map((region) => (
            <Chip key={region} on={filter.region === region} onClick={() => onChange(tapChip(filter, { region }))}>
              {REGIONS[region].label}
            </Chip>
          ))}
        </div>
      )}
    </div>
  )
}

/** A chip that's on or off, like a muscle group to narrow the list to. */
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`${tapArea} inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-[15px] font-medium ${on ? 'bg-coral/15 text-coral-ink' : 'bg-surface text-muted'}`}
    >
      {children}
    </button>
  )
}

/** Chips for a new lift's equipment, which goes in its name like the built-ins': "Zercher Squat (Barbell)". */
export function EquipmentChips({ value, onChange }: { value: Equipment; onChange: (equipment: Equipment) => void }) {
  return (
    <div role="group" aria-label="Equipment" className="flex flex-wrap gap-2">
      {(Object.keys(EQUIPMENT_LABELS) as Equipment[]).map((equipment) => (
        <button
          key={equipment}
          type="button"
          onClick={() => onChange(equipment)}
          aria-pressed={value === equipment}
          className={`${tapArea} min-h-9 rounded-full px-3.5 text-[15px] font-medium ${value === equipment ? 'bg-coral/15 text-coral-ink' : 'bg-fill text-muted'}`}
        >
          {EQUIPMENT_LABELS[equipment]}
        </button>
      ))}
    </div>
  )
}
