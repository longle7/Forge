import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile, TimeOutPlan, UnlockRules } from './api'

// The browser build of store.ts (localStorage, change events on window), with the Screen Time plugin standing in for
// the iPhone's.
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())
const screenTime = { requestAccess: vi.fn(), chooseApps: vi.fn(), sync: vi.fn() }
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, isPluginAvailable: (name: string) => name === 'ScreenTime', getPlatform: () => 'web' },
  registerPlugin: () => screenTime,
}))

const { get, openStore, set } = await import('./store')
const { makeBackup, readBackup } = await import('./dataExport')
const { syncLocks } = await import('./screenTime')
const { MAX_TIMEOUT_PLANS, saveTimeOutPlan } = await import('./api')

const NONE: UnlockRules = { unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false, unlockAfterHabits: false }
const profile = (rules: Partial<UnlockRules>) => ({ calorieGoal: 2000, proteinGoal: 150, carbsGoal: 200, fatGoal: 70, ...NONE, ...rules }) as Profile
const plan = (id: string, goals: Partial<UnlockRules>, dailyLimitMinutes?: number): TimeOutPlan => ({ id, name: id, goals: { ...NONE, ...goals }, dailyLimitMinutes, appCount: 2 })

beforeEach(async () => {
  storage.clear()
  screenTime.sync.mockReset()
  screenTime.sync.mockResolvedValue({ counts: {} })
  await openStore()
})

describe('the first plan', () => {
  it("is made from the profile's unlock goals the first time, until plans are saved", async () => {
    await set('profile', profile({ unlockAfterWorkout: true, unlockAfterMeals: 2 }))
    await openStore() // the first launch with plans
    expect(get('timeoutPlans')).toEqual([{ id: 'time-out', name: 'Time Out', goals: { ...NONE, unlockAfterWorkout: true, unlockAfterMeals: 2 }, appCount: 0 }])

    await set('timeoutPlans', []) // deleted: it stays deleted
    await openStore()
    expect(get('timeoutPlans')).toEqual([])
  })

  it("isn't made without unlock goals", async () => {
    await set('profile', profile({}))
    await openStore()
    expect(get('timeoutPlans')).toEqual([])
  })

  it('comes from the profile in a backup from before plans', async () => {
    await set('profile', profile({ unlockAfterWeighIn: true }))
    const old = makeBackup() as unknown as { data: Record<string, unknown> }
    delete old.data.timeoutPlans
    expect(readBackup(JSON.stringify(old)).data.timeoutPlans.map((p) => p.goals.unlockAfterWeighIn)).toEqual([true])
  })

  it('is backed up and restored like the rest', async () => {
    await set('timeoutPlans', [plan('social', { unlockAfterWorkout: true }, 30)])
    expect(readBackup(JSON.stringify(makeBackup())).data.timeoutPlans).toEqual(get('timeoutPlans'))
  })
})

describe('syncLocks', () => {
  const now = new Date('2026-12-13T12:00')

  it('locks each plan until its own goals are met, and sends its limit', async () => {
    await set('timeoutPlans', [plan('workout', { unlockAfterWorkout: true }), plan('weigh-in', { unlockAfterWeighIn: true }, 45), plan('limit only', {}, 60)])
    await set('weighIns', [{ date: '2026-12-13', weight: 180 }])
    await syncLocks(now)
    expect(screenTime.sync).toHaveBeenLastCalledWith({
      plans: [
        { id: 'workout', locked: true, hasGoals: true, freeDays: [], dailyLimitMinutes: null },
        { id: 'weigh-in', locked: false, hasGoals: true, freeDays: [], dailyLimitMinutes: 45 },
        { id: 'limit only', locked: false, hasGoals: false, freeDays: [], dailyLimitMinutes: 60 },
      ],
    })
  })

  it('unlocks once the workout is logged', async () => {
    await set('timeoutPlans', [plan('workout', { unlockAfterWorkout: true })])
    await set('workouts', [{ id: 'w', name: 'Push', startedAt: '2026-12-13T10:00', finishedAt: '2026-12-13T11:00', sets: [] }])
    await syncLocks(now)
    expect(screenTime.sync).toHaveBeenLastCalledWith({ plans: [{ id: 'workout', locked: false, hasGoals: true, freeDays: [], dailyLimitMinutes: null }] })
  })

  it("takes each plan's app count from the iPhone (a backup restored on another phone has none chosen)", async () => {
    await set('timeoutPlans', [plan('social', {}), plan('games', {})])
    screenTime.sync.mockResolvedValue({ counts: { social: 0, games: 2 } })
    await syncLocks(now)
    expect(get('timeoutPlans').map((p) => p.appCount)).toEqual([0, 2])
  })

  it('sends every plan, so a deleted one stops blocking', async () => {
    await set('timeoutPlans', [])
    await syncLocks(now)
    expect(screenTime.sync).toHaveBeenLastCalledWith({ plans: [] })
  })
})

it(`allows up to ${MAX_TIMEOUT_PLANS} plans, which Screen Time can watch`, async () => {
  await set('timeoutPlans', Array.from({ length: MAX_TIMEOUT_PLANS }, (_, i) => plan(`p${i}`, {})))
  await expect(saveTimeOutPlan(plan('one more', {}))).rejects.toThrow(`up to ${MAX_TIMEOUT_PLANS} plans`)
  await saveTimeOutPlan({ ...plan('p0', {}), name: 'Renamed' })
  expect(get('timeoutPlans')[0].name).toBe('Renamed')
})
