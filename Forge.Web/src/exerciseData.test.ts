/// <reference types="node" />
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MUSCLE_GROUPS } from './api'
import { builtInExercises } from './builtInExercises'
import { GROUP_MUSCLES, LIFTS, liftInfo, MUSCLE_GROUP, searchMatches } from './lifts'
import { BIG_THREE } from './maxes'
import { POSES, type Point } from './poses'

// The built-in catalog is data saved workouts point into by ID, so it has to hold together: an ID reused or a name
// that no longer matches its catalog entry quietly changes what old workouts mean.

const lower = (name: string) => name.toLowerCase()

describe('built-in exercises', () => {
  it('have unique IDs and names (ignoring case), in a muscle group the app knows', () => {
    expect(new Set(builtInExercises.map((e) => e.id)).size).toBe(builtInExercises.length)
    expect(new Set(builtInExercises.map((e) => lower(e.name))).size).toBe(builtInExercises.length)
    for (const e of builtInExercises) {
      expect(MUSCLE_GROUPS, e.name).toContain(e.muscleGroup)
      expect(e.name, e.name).toBe(e.name.trim())
      expect(e.isCustom).toBe(false)
    }
  })

  it('keep their IDs clear of the ones given to lifts you add (10,000 up to the built-ins at 1,000,000)', () => {
    for (const { id, name } of builtInExercises) expect(id < 10_000 || id >= 1_000_000, name).toBe(true)
  })

  it('keep the big three at the IDs badges and maxes count them by', () => {
    const byId = new Map(builtInExercises.map((e) => [e.id, e.name]))
    expect(BIG_THREE.map((l) => byId.get(l.id))).toEqual(['Squat (Barbell)', 'Bench Press (Barbell)', 'Deadlift (Barbell)'])
  })

  it('each work a muscle of their own group (cardio and other aside)', () => {
    for (const e of builtInExercises) {
      const muscles = GROUP_MUSCLES[e.muscleGroup]
      if (!muscles) continue
      const lift = liftInfo(e)
      expect([...lift.primary, ...lift.secondary].some((m) => muscles.includes(m)), `${e.name} (${e.muscleGroup}): ${lift.primary}`).toBe(true)
    }
  })
})

describe('lift catalog', () => {
  it('gives each lift other names that are its own: not another lift’s name or alias, and not repeated', () => {
    const owner = new Map<string, string>()
    for (const name of Object.keys(LIFTS)) owner.set(lower(name), name)
    for (const [name, lift] of Object.entries(LIFTS)) {
      for (const aka of lift.aka ?? []) {
        expect(aka, name).toBe(aka.trim())
        expect(owner.get(lower(aka)), `"${aka}" on ${name}`).toBeUndefined()
        owner.set(lower(aka), name)
        expect(searchMatches({ name }, aka)).toBe(true)
      }
    }
  })

  it('names an animation that ships in public/lifts for every lift that has one, each file used once', () => {
    const animations = Object.values(LIFTS).flatMap((l) => (l.animation ? [l.animation] : []))
    for (const file of animations) expect(existsSync(new URL(`../public/lifts/${file}.webp`, import.meta.url)), file).toBe(true)
    expect(new Set(animations).size).toBe(animations.length)
  })

  it('maps every muscle it uses to one of the body map’s groups', () => {
    for (const lift of Object.values(LIFTS)) for (const m of [...lift.primary, ...lift.secondary]) expect(Object.keys(MUSCLE_GROUP)).toContain(m)
  })
})

describe('poses', () => {
  it('are each used by a lift, and keep every joint inside the 48 × 48 drawing', () => {
    const used = new Set(Object.values(LIFTS).map((l) => l.pose))
    for (const [pose, figure] of Object.entries(POSES)) {
      expect(used.has(pose as keyof typeof POSES) || ['run', 'walk'].includes(pose), `${pose} unused`).toBe(true)
      const points = Object.entries(figure)
        .filter(([key]) => !['front', 'support', 'machine'].includes(key))
        .flatMap(([, value]) => (typeof (value as Point[])[0] === 'number' ? [value as Point] : (value as Point[])))
      for (const [x, y] of points) {
        expect(x, pose).toBeGreaterThanOrEqual(0)
        expect(x, pose).toBeLessThanOrEqual(48)
        expect(y, pose).toBeGreaterThanOrEqual(0)
        expect(y, pose).toBeLessThanOrEqual(48)
      }
    }
  })
})
