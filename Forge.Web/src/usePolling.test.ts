import { expect, test } from 'vitest'
import { COLLECTIONS } from './store'
import { readsOf } from './usePolling'

test('a key re-reads only when the collections it reads change', () => {
  expect(readsOf('/workouts')).toEqual(['workouts'])
  expect(readsOf('/food-log?date=2026-12-19')).toEqual(['foodLog'])
  expect(readsOf('/food-log/recent')).toEqual(['foodLog'])
  expect(readsOf('/activity?from=2026-12-01&to=2026-12-19')).toEqual(['activity'])
  expect(readsOf('health:recovery:2026-12-19')).toEqual(['activity'])
  // One it doesn't know reads again after every save, as before.
  expect(readsOf('/something-new')).toBe(COLLECTIONS)
})
