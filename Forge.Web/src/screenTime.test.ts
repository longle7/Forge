import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Habit, TimeOutPlan, UnlockRules } from './api'

// The browser build of store.ts (localStorage, change events on window), a page that can be hidden, and the Screen Time
// plugin standing in for the iPhone's. timeout.test.ts covers which plans syncLocks locks; this covers the plugin calls.
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())
const page = Object.assign(new EventTarget(), { hidden: false })
vi.stubGlobal('document', page)
const plugin = vi.hoisted(() => ({ available: true, requestAccess: vi.fn(), chooseApps: vi.fn(), sync: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, isPluginAvailable: (name: string) => plugin.available && name === 'ScreenTime', getPlatform: () => 'web' },
  registerPlugin: () => plugin,
}))

const { get, openStore, set } = await import('./store')
const { blockingSupported, chooseApps, syncLocks, watchLocks } = await import('./screenTime')

const NONE: UnlockRules = { unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false, unlockAfterHabits: false }
const plan = (id: string, goals: Partial<UnlockRules> = {}, appCount = 2): TimeOutPlan => ({ id, name: id, goals: { ...NONE, ...goals }, appCount })
// Noon UTC: the same date in every time zone from UTC-11 to UTC+11.
const NOW = new Date('2026-12-13T12:00:00Z')

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  storage.clear()
  plugin.available = true
  page.hidden = false
  for (const fn of [plugin.requestAccess, plugin.chooseApps, plugin.sync]) fn.mockReset()
  plugin.sync.mockResolvedValue({ counts: {} })
  await openStore()
})
afterEach(() => vi.useRealTimers())

describe('chooseApps', () => {
  it("asks for Screen Time access first, then gives the number chosen in Apple's picker", async () => {
    plugin.chooseApps.mockResolvedValue({ count: 3 })
    expect(await chooseApps('social')).toBe(3)
    expect(plugin.requestAccess.mock.invocationCallOrder[0]).toBeLessThan(plugin.chooseApps.mock.invocationCallOrder[0])
    expect(plugin.chooseApps).toHaveBeenCalledWith({ id: 'social' })
  })

  it('gives undefined when the picker is cancelled', async () => {
    plugin.chooseApps.mockResolvedValue({})
    expect(await chooseApps('social')).toBeUndefined()
  })

  it("doesn't open the picker when access is refused, and says so", async () => {
    plugin.requestAccess.mockRejectedValue(new Error('Screen Time access was denied'))
    await expect(chooseApps('social')).rejects.toThrow('denied')
    expect(plugin.chooseApps).not.toHaveBeenCalled()
  })
})

describe('syncLocks', () => {
  it('does nothing where blocking is unsupported (the website)', async () => {
    plugin.available = false
    expect(blockingSupported()).toBe(false)
    await syncLocks(NOW)
    expect(plugin.sync).not.toHaveBeenCalled()
  })

  it("counts only today's meals and unlocks once today's habits are done", async () => {
    const habit: Habit = { id: 'h', name: 'Walk', emoji: '🚶', dailyTarget: 1, days: 127, archived: false, createdAt: '2026-12-01T12:00:00Z', checks: [] }
    const food = (id: string, date: string, meal: 'lunch' | 'dinner') => ({ id, date, meal, name: 'Oats', serving: '1 cup', servings: 1, calories: 300, protein: 10, carbs: 50, fat: 5, source: 'manual' as const })
    await set('timeoutPlans', [plan('meals', { unlockAfterMeals: 2 }), plan('habits', { unlockAfterHabits: true })])
    await set('foodLog', [food('a', '2026-12-12', 'dinner'), food('b', '2026-12-13', 'lunch')])
    await set('habits', [habit])
    await syncLocks(NOW)
    expect(plugin.sync).toHaveBeenLastCalledWith({ plans: [expect.objectContaining({ id: 'meals', locked: true }), expect.objectContaining({ id: 'habits', locked: true })] })

    await set('foodLog', [...get('foodLog'), food('c', '2026-12-13', 'dinner')])
    await set('habits', [{ ...habit, checks: [{ date: '2026-12-13', count: 1 }] }])
    await syncLocks(NOW)
    expect(plugin.sync).toHaveBeenLastCalledWith({ plans: [expect.objectContaining({ id: 'meals', locked: false }), expect.objectContaining({ id: 'habits', locked: false })] })
  })

  // Regression: the iPhone locked every plan at midnight, rest days too, until Forge was opened.
  it("tells the iPhone which days of the week ahead need nothing done, so it doesn't lock at their midnight", async () => {
    const planned = (dayOfWeek: number) => ({ dayOfWeek, name: 'Push Day', createdAt: '2026-11-02T12:00:00Z', exercises: [] })
    await set('plan', [1, 3, 5].map(planned)) // Monday, Wednesday, Friday; NOW is a Sunday
    await set('timeoutPlans', [plan('workout', { unlockAfterWorkout: true }), plan('meals too', { unlockAfterWorkout: true, unlockAfterMeals: 1 }), plan('no goals')])
    await syncLocks(NOW)
    const freeDays = Object.fromEntries(plugin.sync.mock.lastCall![0].plans.map((p: { id: string; freeDays: string[] }) => [p.id, p.freeDays]))
    expect(freeDays).toEqual({ workout: ['2026-12-15', '2026-12-17', '2026-12-19', '2026-12-20'], 'meals too': [], 'no goals': [] })
  })

  it("ignores counts for plans it doesn't have, and saves nothing when the counts already match", async () => {
    await set('timeoutPlans', [plan('social', {}, 2)])
    const saved = storage.get('forge.data.timeoutPlans')
    let changes = 0
    window.addEventListener('forge:changed', () => changes++)
    plugin.sync.mockResolvedValue({ counts: { social: 2, deleted: 5 } })
    await syncLocks(NOW)
    expect(get('timeoutPlans')).toEqual([plan('social', {}, 2)])
    expect(storage.get('forge.data.timeoutPlans')).toBe(saved)
    expect(changes).toBe(0)
  })

  it('passes on a refusal from the iPhone (Screen Time not allowed), changing nothing', async () => {
    await set('timeoutPlans', [plan('social')])
    plugin.sync.mockRejectedValue(new Error('Not authorized'))
    await expect(syncLocks(NOW)).rejects.toThrow('Not authorized')
    expect(get('timeoutPlans')).toEqual([plan('social')])
  })
})

describe('watchLocks', () => {
  let stop: () => void = () => {}
  afterEach(() => stop())

  it('syncs once at the start, and once for changes made together (a restore changes every collection)', async () => {
    stop = watchLocks()
    vi.runAllTimers()
    expect(plugin.sync).toHaveBeenCalledTimes(1)
    await Promise.all([set('weighIns', [{ date: '2026-12-13', weight: 180 }]), set('workouts', []), set('habits', [])])
    vi.runAllTimers()
    expect(plugin.sync).toHaveBeenCalledTimes(2)
  })

  it('syncs when the app comes back (it may be a new day), but not while it is hidden', async () => {
    stop = watchLocks()
    vi.runAllTimers()
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    await set('weighIns', [])
    vi.runAllTimers()
    expect(plugin.sync).toHaveBeenCalledTimes(1)
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))
    vi.runAllTimers()
    expect(plugin.sync).toHaveBeenCalledTimes(2)
  })

  it("keeps watching when Screen Time isn't allowed yet", async () => {
    plugin.sync.mockRejectedValue(new Error('Not authorized'))
    stop = watchLocks()
    vi.runAllTimers()
    await vi.runAllTimersAsync() // the refusal is caught, not left unhandled
    await set('weighIns', [])
    vi.runAllTimers()
    expect(plugin.sync).toHaveBeenCalledTimes(2)
  })

  it('stops syncing once unsubscribed, including a sync still waiting', async () => {
    stop = watchLocks()
    stop()
    await set('weighIns', [])
    page.dispatchEvent(new Event('visibilitychange'))
    vi.runAllTimers()
    expect(plugin.sync).not.toHaveBeenCalled()
  })

  it('does nothing where blocking is unsupported', async () => {
    plugin.available = false
    stop = watchLocks()
    await set('weighIns', [])
    vi.runAllTimers()
    expect(plugin.sync).not.toHaveBeenCalled()
  })
})
