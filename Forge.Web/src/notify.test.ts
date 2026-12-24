import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Habit } from './api'

// The iPhone's notification center, haptics, and localStorage (reminder times), standing in for the real ones. Every
// call to the phone takes a moment, as over Capacitor's bridge, so calls made close together can interleave.
const phone = vi.hoisted(() => ({
  native: true,
  permission: 'granted',
  pending: new Map<number, { id: number; title: string; body: string; sound?: string; schedule: { at: Date } }>(),
  fail: false,
  haptics: [] as string[],
}))
const bridge = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve()
  if (phone.fail) throw new Error('The notification center is unavailable')
}
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => phone.native } }))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    cancel: vi.fn(async ({ notifications }: { notifications: { id: number }[] }) => {
      await bridge()
      for (const { id } of notifications) phone.pending.delete(id)
    }),
    requestPermissions: vi.fn(async () => {
      await bridge()
      return { display: phone.permission }
    }),
    schedule: vi.fn(async ({ notifications }: { notifications: { id: number; title: string; body: string; schedule: { at: Date } }[] }) => {
      await bridge()
      for (const n of notifications) phone.pending.set(n.id, n)
    }),
    getPending: vi.fn(async () => {
      await bridge()
      return { notifications: [...phone.pending.values()] }
    }),
  },
}))
vi.mock('@capacitor/haptics', () => ({
  ImpactStyle: { Light: 'LIGHT' },
  NotificationType: { Success: 'SUCCESS', Warning: 'WARNING' },
  Haptics: {
    impact: async ({ style }: { style: string }) => {
      await bridge()
      phone.haptics.push(style)
    },
    notification: async ({ type }: { type: string }) => {
      await bridge()
      phone.haptics.push(type)
    },
  },
}))
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) })

const { haptic, notifyRestEnd, remindHabits } = await import('./notify')
const { FIRST_REMINDER_ID, REMINDERS_KEY } = await import('./habits')
const { LocalNotifications } = await import('@capacitor/local-notifications')

// Noon UTC: the same date in every time zone from UTC-11 to UTC+11.
const NOW = new Date('2026-12-13T12:00:00Z')
const REST = 1
// The fake phone answers in microtasks, so after one turn of the event loop everything sent to it has landed.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  Object.assign(phone, { native: true, permission: 'granted', fail: false, haptics: [] })
  phone.pending.clear()
  storage.clear()
  vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

describe('notifyRestEnd', () => {
  const in90s = NOW.getTime() + 90_000

  it('schedules "Rest is up" for when the rest ends, with a sound: the phone is often locked by then', async () => {
    await notifyRestEnd(in90s)
    expect([...phone.pending.values()]).toEqual([{ id: REST, title: 'Rest is up', body: 'Time for your next set.', sound: 'default', schedule: { at: new Date(in90s) } }])
  })

  it('moves the notification when the rest changes (+15s), keeping one', async () => {
    await notifyRestEnd(in90s)
    await notifyRestEnd(in90s + 15_000)
    expect([...phone.pending.values()].map((n) => n.schedule.at.getTime())).toEqual([in90s + 15_000])
  })

  it.each([
    ['rest skipped', undefined],
    ['a time already past', NOW.getTime() - 1],
    ['now', NOW.getTime()],
  ])('cancels it, scheduling nothing, for %s', async (_, at) => {
    await notifyRestEnd(in90s)
    await notifyRestEnd(at)
    expect(phone.pending.size).toBe(0)
  })

  it('leaves habit reminders alone', async () => {
    phone.pending.set(FIRST_REMINDER_ID + 5, { id: FIRST_REMINDER_ID + 5, title: 'Walk', body: '', schedule: { at: NOW } })
    await notifyRestEnd(undefined)
    expect([...phone.pending.keys()]).toEqual([FIRST_REMINDER_ID + 5])
  })

  it("schedules nothing when notifications aren't allowed", async () => {
    phone.permission = 'denied'
    await notifyRestEnd(in90s)
    expect(phone.pending.size).toBe(0)
  })

  it("doesn't throw when the phone refuses, so the timer on screen carries on", async () => {
    phone.fail = true
    await expect(notifyRestEnd(in90s)).resolves.toBeUndefined()
  })

  it('does nothing on the website', async () => {
    phone.native = false
    await notifyRestEnd(in90s)
    expect(LocalNotifications.cancel).not.toHaveBeenCalled()
    expect(LocalNotifications.schedule).not.toHaveBeenCalled()
  })

  // Regression: the rest starting (the last set checked off) and the workout closing right after both reach the phone
  // at once. The cancel finished first, then the earlier call scheduled its notification: "Rest is up" after the workout.
  it('ends with no notification when the rest is cancelled right after it starts', async () => {
    void notifyRestEnd(in90s)
    await notifyRestEnd(undefined)
    await settle()
    expect(phone.pending.size).toBe(0)
  })

  it('ends with the latest rest when it changes quickly', async () => {
    const calls = [notifyRestEnd(in90s), notifyRestEnd(in90s + 15_000), notifyRestEnd(in90s + 30_000)]
    await Promise.all(calls)
    expect([...phone.pending.values()].map((n) => n.schedule.at.getTime())).toEqual([in90s + 30_000])
  })
})

describe('remindHabits', () => {
  const habit = (id: string, over: Partial<Habit> = {}): Habit => ({ id, name: id, emoji: '💧', dailyTarget: 1, days: 127, archived: false, createdAt: '2026-12-01T00:00:00Z', checks: [], ...over })
  const reminderTitles = () => [...new Set([...phone.pending.values()].filter((n) => n.id >= FIRST_REMINDER_ID).map((n) => n.title))]

  it('schedules reminders a week ahead for habits with a time, leaving the rest timer alone', async () => {
    storage.set(REMINDERS_KEY, JSON.stringify({ water: '23:59' }))
    phone.pending.set(REST, { id: REST, title: 'Rest is up', body: '', schedule: { at: NOW } })
    remindHabits([habit('water'), habit('no time')])
    await settle()
    expect(reminderTitles()).toEqual(['💧 water'])
    expect([...phone.pending.values()].filter((n) => n.id !== REST && n.sound !== 'default')).toEqual([]) // each with a sound
    expect(phone.pending.has(REST)).toBe(true)
    expect(phone.pending.size).toBeGreaterThanOrEqual(1 + 6) // the rest timer, and at least the next six days
  })

  it('drops the reminders of a habit archived or no longer reminded', async () => {
    storage.set(REMINDERS_KEY, JSON.stringify({ water: '23:59', walk: '23:59' }))
    remindHabits([habit('water'), habit('walk')])
    await settle()
    storage.set(REMINDERS_KEY, JSON.stringify({ water: '23:59' }))
    remindHabits([habit('water', { archived: true }), habit('walk')])
    await settle()
    expect(phone.pending.size).toBe(0)
  })

  it('ends with the reminders for the latest habits after quick changes (taps on Water)', async () => {
    storage.set(REMINDERS_KEY, JSON.stringify({ water: '23:59', walk: '23:59' }))
    remindHabits([habit('water'), habit('walk')])
    remindHabits([habit('walk')])
    remindHabits([habit('water')])
    await settle()
    expect(reminderTitles()).toEqual(['💧 water'])
  })

  it('carries on after the phone refuses once', async () => {
    storage.set(REMINDERS_KEY, JSON.stringify({ water: '23:59' }))
    phone.fail = true
    remindHabits([habit('water')])
    await settle()
    phone.fail = false
    remindHabits([habit('water')])
    await settle()
    expect(reminderTitles()).toEqual(['💧 water'])
  })

  it("asks nothing and schedules nothing when there's nothing to remind", async () => {
    remindHabits([habit('water')])
    await settle()
    expect(LocalNotifications.requestPermissions).not.toHaveBeenCalled()
    expect(phone.pending.size).toBe(0)
  })

  it('does nothing on the website', async () => {
    phone.native = false
    storage.set(REMINDERS_KEY, JSON.stringify({ water: '23:59' }))
    remindHabits([habit('water')])
    await settle()
    expect(LocalNotifications.getPending).not.toHaveBeenCalled()
  })
})

describe('haptic', () => {
  it('taps lightly, and buzzes for success and warnings', async () => {
    await haptic('tap')
    await haptic('success')
    await haptic('warning')
    expect(phone.haptics).toEqual(['LIGHT', 'SUCCESS', 'WARNING'])
  })

  it("does nothing on the website, and doesn't throw on a phone without haptics", async () => {
    phone.native = false
    await haptic('tap')
    expect(phone.haptics).toEqual([])
    phone.native = true
    phone.fail = true
    await expect(haptic('success')).resolves.toBeUndefined()
  })
})
