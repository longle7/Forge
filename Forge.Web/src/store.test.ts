import { expect, it, vi } from 'vitest'
import type { WeighIn } from './api'

// The browser build of store.ts: localStorage, and change events on window.
const writes: string[] = []
vi.stubGlobal('localStorage', {
  getItem: () => null,
  setItem: (k: string, v: string) => void (k === 'forge.data.weighIns' && writes.push(v)),
  removeItem: () => {},
})
vi.stubGlobal('window', new EventTarget())

const { openStore, update } = await import('./store')
const add = (weight: number) => update('weighIns', (list): WeighIn[] => [...list, { date: `2026-12-1${weight}`, weight }])

it('writes quick changes to a collection once, newest last, with no timer to wait for', async () => {
  await openStore()
  vi.useFakeTimers() // never advanced: a save held for a delay would never land, as if the app were closed
  const saves = [add(1), add(2), add(3)]
  await Promise.all(saves)
  expect(writes.map((w) => JSON.parse(w).length)).toEqual([3])

  await add(4) // a change after that save is a save of its own
  expect(writes.map((w) => JSON.parse(w).length)).toEqual([3, 4])
  vi.useRealTimers()
})
