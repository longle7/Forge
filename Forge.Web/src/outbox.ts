import { foodLogPath, type FoodEntry, type FoodEntryInput, type Habit, type WeighIn } from './api'

// Saves made with no connection wait on this phone and go once it's back (saveOrQueue and sendPending in api.ts).
// Only a PUT or DELETE of one thing waits: the server ends up the same however late, or however often, it arrives.

/** A save waiting to be sent: its API path and JSON body. */
export interface PendingWrite {
  method: 'PUT' | 'DELETE'
  path: string
  body?: unknown
}

/**
 * `queue` with `write` added last. An earlier write to the same path goes, since only the last one counts: a delete
 * after a save leaves just the delete.
 */
export const enqueue = (queue: PendingWrite[], write: PendingWrite) => [...queue.filter((w) => w.path !== write.path), write]

/**
 * What was read from `key` (an API path, as usePolling uses) as it will be once `queue` is sent, so a change saved
 * offline shows instead of vanishing when the page reloads.
 */
export const withPending = <T,>(key: string, data: T, queue: PendingWrite[]): T =>
  data === undefined ? data : (queue.reduce<unknown>((d, write) => apply(key, d, write), data) as T)

function apply(key: string, data: unknown, { method, path, body }: PendingWrite): unknown {
  const food = path.match(/^\/food-log\/([\w-]+)$/)
  if (food && key.startsWith(foodLogPath(''))) {
    const [, id] = food
    const entry = body as FoodEntryInput
    // A deleted entry, or one moved to another day, leaves this day's list.
    const kept = method === 'PUT' && key === foodLogPath(entry.date) ? { ...entry, id } : undefined
    return replace(data as FoodEntry[], (e) => e.id === id, kept)
  }
  const check = path.match(/^\/habits\/([\w-]+)\/checks\/([\d-]+)$/)
  if (check && key === '/habits') {
    const [, id, date] = check
    const { count } = body as { count: number }
    // The server keeps no check for a count of 0.
    return (data as Habit[]).map((h) => (h.id === id ? { ...h, checks: replace(h.checks, (c) => c.date === date, count ? { date, count } : undefined) } : h))
  }
  const weighIn = path.match(/^\/weigh-ins\/([\d-]+)$/)
  if (weighIn && key === '/weigh-ins') {
    const [, date] = weighIn
    const { weight } = body as { weight: number }
    // Oldest first, as the server sends them.
    return replace(data as WeighIn[], (w) => w.date === date, { date, weight }).sort((a, b) => a.date.localeCompare(b.date))
  }
  return data
}

/** `list` with the item `same` picks swapped for `item` (or taken out, with no `item`); else `item` added last. */
function replace<T>(list: T[], same: (item: T) => boolean, item: T | undefined): T[] {
  if (list.some(same)) return list.flatMap((x) => (!same(x) ? [x] : item ? [item] : []))
  return item ? [...list, item] : list
}
