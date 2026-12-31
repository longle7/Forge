/// <reference types="node" />
// Node's types, for reading the lift animations below; the app itself never sees them.
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { MUSCLE_GROUPS } from './api'
import { builtInExercises } from './builtInExercises'
import {
  equipmentOf,
  filterChips,
  GROUP_MUSCLES,
  inFilter,
  liftInfo,
  workoutMuscles,
  LIFTS,
  MUSCLE_GROUP,
  muscleDetail,
  musclesWorked,
  nameWithEquipment,
  REGIONS,
  searchMatches,
  tapChip,
  type Muscle,
  type MuscleFilter,
} from './lifts'
import { POSES } from './poses'

const builtIns = builtInExercises.map((exercise) => exercise.name)

it('has a catalog entry for every built-in, and none for anything else', () => {
  expect(builtIns).toHaveLength(202) // 179 originals, and 23 machine and Smith machine lifts
  expect(new Set(builtInExercises.map((exercise) => exercise.id)).size).toBe(202)
  expect(Object.keys(LIFTS).sort()).toEqual([...builtIns].sort())
})

it.each(Object.entries(LIFTS))('%s: pose, muscles, equipment, and cues', (name, lift) => {
  expect(POSES).toHaveProperty(lift.pose)
  expect(lift.primary.length).toBeGreaterThan(0)
  for (const muscle of [...lift.primary, ...lift.secondary]) expect(MUSCLE_GROUP).toHaveProperty(muscle)
  expect(lift.equipment).toBe(equipmentOf(name))
  expect(lift.cues.length).toBeGreaterThanOrEqual(2)
  expect(lift.cues.length).toBeLessThanOrEqual(4)
  for (const region of lift.regions ?? []) expect(lift.primary).toContain(REGIONS[region].muscle)
})

it('puts every muscle in one of the six groups on the body', () => {
  expect(new Set(Object.values(MUSCLE_GROUP))).toEqual(new Set(MUSCLE_GROUPS.filter((group) => group !== 'Cardio' && group !== 'Other')))
})

it('narrows each group by its own muscles, every muscle under one group (lower back under Core too)', () => {
  for (const [group, muscles] of Object.entries(GROUP_MUSCLES)) {
    for (const muscle of muscles) expect(MUSCLE_GROUP[muscle] === group || (muscle === 'lowerBack' && group === 'Core')).toBe(true)
  }
  expect(new Set(Object.values(GROUP_MUSCLES).flat())).toEqual(new Set(Object.keys(MUSCLE_GROUP)))
})

it.each([
  ['Bench Press (Barbell)', 'barbell'],
  ['Row (Dumbbell)', 'dumbbell'],
  ['Lat Pulldown (Cable)', 'cable'],
  ['Leg Press (Machine)', 'machine'],
  ['Kettlebell Swing (Kettlebell)', 'kettlebell'],
  ['Pull Apart (Band)', 'band'],
  ['zercher squat (barbell)', 'barbell'],
  ['Squat (Smith Machine)', 'machine'],
  ['Pull Up', 'bodyweight'],
  ['Barbell Shrug', 'bodyweight'], // only equipment in parentheses counts
  ['Squat (Paused)', 'bodyweight'],
])('equipmentOf(%s) is %s', (name, equipment) => {
  expect(equipmentOf(name)).toBe(equipment)
})

it.each([
  { muscleGroup: 'Chest', pose: 'bench', primary: ['chest'] },
  { muscleGroup: 'Back', pose: 'row', primary: ['lats', 'upperBack'] },
  { muscleGroup: 'Legs', pose: 'squat', primary: ['quads', 'glutes'] },
  { muscleGroup: 'Shoulders', pose: 'overheadPress', primary: ['frontDelts', 'sideDelts'] },
  { muscleGroup: 'Arms', pose: 'curl', primary: ['biceps', 'triceps'] },
  { muscleGroup: 'Core', pose: 'crunch', primary: ['abs'] },
  { muscleGroup: 'Cardio', pose: 'run', primary: ['quads'] },
  { muscleGroup: 'Other', pose: 'walk', primary: [] },
])('a lift you added under $muscleGroup gets its group’s pose and muscles', ({ muscleGroup, pose, primary }) => {
  const lift = liftInfo({ name: 'Zercher Thing (Barbell)', muscleGroup })
  expect(lift).toMatchObject({ pose, primary, equipment: 'barbell', cues: [] })
})

it('workoutMuscles lists each muscle once, main muscles ahead of helping ones, for the exercises done', () => {
  const exercises = [
    { id: 1, name: 'Bench Thing', muscleGroup: 'Chest', isCustom: true }, // helps the triceps
    { id: 2, name: 'Triceps Thing', muscleGroup: 'Arms', isCustom: true }, // is for them
    { id: 3, name: 'Leg Thing', muscleGroup: 'Legs', isCustom: true },
  ]
  const muscles = workoutMuscles([{ exerciseId: 1 }, { exerciseId: 1 }, { exerciseId: 2 }], exercises)
  expect(muscles.primary).toEqual(['chest', 'biceps', 'triceps'])
  expect(muscles.secondary).toEqual(['frontDelts', 'forearms'])
  expect(workoutMuscles([], exercises)).toEqual({ primary: [], secondary: [] })
})

it('knows a built-in by its name, and only by its own entries', () => {
  expect(liftInfo({ name: 'Push Up', muscleGroup: 'Chest' })).toBe(LIFTS['Push Up'])
  expect(liftInfo({ name: 'constructor', muscleGroup: 'Core' }).pose).toBe('crunch')
})

// The animations ship inside the app, so each one a lift names must be there, and nothing else.
it('has a WebP in public/lifts for every lift animation, and none for a lift you added', () => {
  const folder = new URL('../public/lifts/', import.meta.url)
  const named = Object.values(LIFTS).flatMap((lift) => (lift.animation ? [`${lift.animation}.webp`] : []))
  expect(readdirSync(folder).sort()).toEqual(named.sort())
  for (const file of named) expect(readFileSync(new URL(file, folder)).toString('latin1', 8, 12)).toBe('WEBP')
  expect(liftInfo({ name: 'Zercher Thing (Barbell)', muscleGroup: 'Legs' }).animation).toBeUndefined()
})

it.each([
  ['deltoid fly', 'Reverse Pec Deck (Machine)', true], // by another name
  ['delt fly machine', 'Reverse Pec Deck (Machine)', true], // words from both names, in any order
  ['smith squat', 'Squat (Smith Machine)', true],
  ['smith squat', 'Split Squat (Smith Machine)', true],
  ['squat smith', 'Romanian Deadlift (Smith Machine)', false],
  ['ench', 'Bench Press (Barbell)', false], // the start of a word, not the middle
  ['', 'Push Up', true],
  ['жим лёжа', 'Жим лёжа (Barbell)', true], // a lift you named in another alphabet
])('searching %j finds %s: %s', (query, name, found) => {
  expect(searchMatches({ name }, query)).toBe(found)
})

it.each([
  ['Zercher Squat', 'barbell', 'Zercher Squat (Barbell)'],
  ['Sled Push', 'machine', 'Sled Push (Machine)'],
  ['Sissy Squat', 'bodyweight', 'Sissy Squat'],
  ['Zercher Squat (Barbell)', 'barbell', 'Zercher Squat (Barbell)'], // already named
] as const)('nameWithEquipment(%s, %s) is %s', (name, equipment, expected) => {
  expect(nameWithEquipment(name, equipment)).toBe(expected)
})

it.each([
  ['Bench Press (Barbell)', 'Works chest · helps triceps, front delts'],
  ['Leg Extension (Machine)', 'Works quads'],
  ['Deadlift (Barbell)', 'Works hamstrings, glutes, lower back · helps lats, upper back, quads, forearms'],
])('musclesWorked for %s', (name, text) => {
  expect(musclesWorked(LIFTS[name])).toBe(text)
})

it('musclesWorked says nothing when nothing is known', () => {
  expect(musclesWorked({ primary: [], secondary: [] })).toBe('')
})

it.each([
  [{}, [], []],
  [{ group: 'Cardio' }, [], []],
  [{ group: 'Back' }, ['lats', 'upperBack', 'lowerBack'], []],
  [{ group: 'Arms' }, ['biceps', 'triceps', 'forearms'], []],
  [{ group: 'Arms', muscle: 'triceps' }, ['biceps', 'triceps', 'forearms'], ['tricepsLongHead', 'tricepsLateralHead', 'tricepsMedialHead']],
  [{ group: 'Arms', muscle: 'forearms' }, ['biceps', 'triceps', 'forearms'], []],
  [{ group: 'Chest' }, [], ['upperChest', 'middleChest', 'lowerChest']], // one muscle, so straight to its regions
] as [MuscleFilter, Muscle[], string[]][])('the chips under %j', (filter, muscles, regions) => {
  expect(filterChips(filter)).toEqual({ muscles, regions })
})

it.each([
  [{}, { group: 'Arms' }, { group: 'Arms' }],
  [{ group: 'Arms', muscle: 'triceps', region: 'tricepsLongHead' }, { group: 'Legs' }, { group: 'Legs' }], // starts over
  [{ group: 'Arms', muscle: 'biceps', region: 'brachialis' }, { muscle: 'triceps' }, { group: 'Arms', muscle: 'triceps' }],
  [{ group: 'Arms', muscle: 'triceps' }, { muscle: 'triceps' }, { group: 'Arms' }], // tapped again: off
  [{ group: 'Arms', muscle: 'triceps' }, { region: 'tricepsLongHead' }, { group: 'Arms', muscle: 'triceps', region: 'tricepsLongHead' }],
  [{ group: 'Chest', region: 'upperChest' }, { region: 'upperChest' }, { group: 'Chest' }],
] as [MuscleFilter, Parameters<typeof tapChip>[1], MuscleFilter][])('tapping %j then %j', (filter, chip, expected) => {
  expect(tapChip(filter, chip)).toEqual(expected)
})

it('lists a lift under its group, its main muscles, and the regions it favors', () => {
  const lift = (name: string) => ({ name, muscleGroup: name.includes('Fly') ? 'Chest' : 'Arms' })
  const under = (filter: MuscleFilter) => ['Overhead Triceps Extension (Cable)', 'Triceps Pushdown (Cable)', 'Hammer Curl (Dumbbell)', 'Incline Fly (Dumbbell)'].filter((name) => inFilter(lift(name), filter))
  expect(under({ group: 'Arms' })).toEqual(['Overhead Triceps Extension (Cable)', 'Triceps Pushdown (Cable)', 'Hammer Curl (Dumbbell)'])
  expect(under({ group: 'Arms', muscle: 'triceps' })).toEqual(['Overhead Triceps Extension (Cable)', 'Triceps Pushdown (Cable)'])
  expect(under({ group: 'Arms', muscle: 'triceps', region: 'tricepsLongHead' })).toEqual(['Overhead Triceps Extension (Cable)'])
  expect(under({ group: 'Arms', muscle: 'biceps', region: 'brachialis' })).toEqual(['Hammer Curl (Dumbbell)'])
  expect(under({ group: 'Chest', region: 'upperChest' })).toEqual(['Incline Fly (Dumbbell)'])
  expect(under({ group: 'Legs' })).toEqual([])
})

it('lists a lift you added only under its muscle group', () => {
  const yours = { name: 'Tate Press (Dumbbell)', muscleGroup: 'Arms' }
  expect(inFilter(yours, {})).toBe(true)
  expect(inFilter(yours, { group: 'Arms' })).toBe(true)
  expect(inFilter(yours, { group: 'Arms', muscle: 'triceps' })).toBe(false)
})

it.each([
  ['Overhead Triceps Extension (Cable)', 'Arms', 'Triceps · Long head'],
  ['Hammer Curl (Dumbbell)', 'Arms', 'Biceps · Brachialis'],
  ['Incline Bench Press (Barbell)', 'Chest', 'Chest · Upper'],
  ['Dip', 'Arms', 'Chest · Lower'], // its region's muscle, though triceps comes first
  ['Lat Pulldown (Cable)', 'Back', 'Lats'],
  ['Shrug (Barbell)', 'Back', 'Traps / Upper back'],
  ['Running', 'Cardio', 'Cardio'],
  ['Tate Press (Dumbbell)', 'Arms', 'Arms'], // yours
])('muscleDetail(%s) is %s', (name, muscleGroup, detail) => {
  expect(muscleDetail({ name, muscleGroup })).toBe(detail)
})
