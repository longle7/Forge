import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveWorkout, type Exercise, type Workout, type WorkoutSet } from './api'
import { addDays, localDate } from './dates'
import { editDraft, saveDraft, toWorkout } from './draft'
import { disconnectHealth, forgetHealth, healthNights, healthRestored, matchWorkout, newWeighIns, recovery, sleepByNight, syncHealth, toForgeWorkout, workoutHealth, type WatchWorkout } from './health'
import { CHANGED, eraseAll, get, openStore, set } from './store'
import { workoutTotals } from './workouts'

// The iPhone app's Health plugin, and the browser build of store.ts (localStorage, change events on window), for sync.
const health = vi.hoisted(() => ({ workouts: vi.fn(), heartRate: vi.fn(), daily: vi.fn() }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'ios' }, registerPlugin: () => health }))
const storage = new Map<string, string>()
const saves: string[] = []
let full = false // the phone has no room for your data
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => {
    const data = k.startsWith('forge.data.')
    if (data && full) throw new Error('QuotaExceededError')
    storage.set(k, v)
    if (data) saves.push(k.slice(11))
  },
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())

const at = (time: string) => Date.parse(`2026-10-10T${time}:00Z`)
const watch = (activity: string, start: string, end: string, extra: Partial<WatchWorkout> = {}): WatchWorkout => ({
  uuid: 'ABC-123',
  activity,
  start: at(start),
  end: at(end),
  source: 'Workout',
  ...extra,
})
const logged = (id: string, start: string, end: string, source?: Workout['source']): Workout => ({
  id,
  name: 'Push Day',
  startedAt: new Date(at(start)).toISOString(),
  finishedAt: new Date(at(end)).toISOString(),
  sets: [{ exerciseId: 1, weight: 185, reps: 5 }],
  source,
})
const exercises: Exercise[] = [
  { id: 36, name: 'Running', muscleGroup: 'Cardio', isCustom: false },
  { id: 37, name: 'Walking', muscleGroup: 'Cardio', isCustom: false },
  { id: 90, name: 'Cycling', muscleGroup: 'Cardio', isCustom: true }, // someone's own, not the built-in
]

describe('matchWorkout', () => {
  it('finds the Forge workout that is the same session: overlapping by half of the shorter one', () => {
    const workouts = [logged('a', '17:00', '18:00'), logged('b', '18:30', '19:30')]
    expect(matchWorkout(watch('strength', '17:05', '18:02'), workouts)?.id).toBe('a')
    expect(matchWorkout(watch('strength', '17:50', '18:40'), workouts)?.id).toBeUndefined() // 10 min of 50 with each
    expect(matchWorkout(watch('running', '20:00', '20:30'), workouts)).toBeUndefined()
  })

  it('takes the bigger overlap, and never a workout that came from Health itself', () => {
    const workouts = [logged('a', '17:00', '17:40'), logged('b', '17:30', '18:30'), logged('w', '17:00', '18:30', 'health')]
    expect(matchWorkout(watch('strength', '17:35', '18:30'), workouts)?.id).toBe('b')
  })
})

describe('toForgeWorkout', () => {
  it('makes a run one cardio set with its distance and time', () => {
    const run = toForgeWorkout(watch('running', '07:00', '07:27', { distanceMiles: 3.1049, activeCalories: 312.4, avgHeartRate: 151, maxHeartRate: 172 }), exercises, [])
    expect(run).toMatchObject({ name: 'Run', source: 'health', activity: 'running', activeCalories: 312, avgHeartRate: 151, maxHeartRate: 172 })
    expect(run.sets).toEqual([{ exerciseId: 36, weight: 0, reps: 0, distance: 3.1, durationSeconds: 1620 }])
    expect(run.startedAt).toBe('2026-10-10T07:00:00.000Z')
  })

  it('gives strength training, and cardio without a built-in match, no sets', () => {
    expect(toForgeWorkout(watch('strength', '17:00', '18:00'), exercises, []).sets).toEqual([])
    expect(toForgeWorkout(watch('cycling', '17:00', '18:00'), exercises, []).sets).toEqual([]) // only a custom "Cycling"
    expect(toForgeWorkout(watch('surfing', '17:00', '18:00'), exercises, []).name).toBe('Workout')
  })
})

describe('workoutHealth', () => {
  it('works out average and max from the curve when Health had no summary, and drops impossible readings', () => {
    const health = workoutHealth(watch('strength', '17:00', '18:00'), [
      { s: 0, bpm: 100 },
      { s: 30, bpm: 400 }, // a glitch
      { s: 60, bpm: 140 },
    ])
    expect(health).toEqual({ activeCalories: null, avgHeartRate: 120, maxHeartRate: 140, heartRate: [{ s: 0, bpm: 100 }, { s: 60, bpm: 140 }] })
  })

  it('keeps at most 600 points, for the API', () => {
    const points = Array.from({ length: 1500 }, (_, i) => ({ s: i * 30, bpm: 120 }))
    expect(workoutHealth(watch('hiit', '17:00', '18:00'), points).heartRate!.length).toBeLessThanOrEqual(600)
  })
})

it('workoutTotals adds the Watch calories and average heart rate', () => {
  const workout: Workout = { ...logged('a', '17:00', '18:00'), activeCalories: 1312.6, avgHeartRate: 128 }
  expect(workoutTotals(workout)).toBe('925 lb · 1,313 kcal · 128 bpm avg')
})

describe('sleepByNight', () => {
  // Local times, as the phone sees them.
  const stretch = (start: string, end: string, value: number) => ({ start: Date.parse(start), end: Date.parse(end), value })

  it.each([
    {
      name: 'adds up core, deep, and REM, but not in bed or awake',
      samples: [
        stretch('2026-10-23T22:30', '2026-10-24T07:00', 0), // in bed
        stretch('2026-10-23T23:00', '2026-10-24T01:00', 3),
        stretch('2026-10-24T01:00', '2026-10-24T01:10', 2), // awake
        stretch('2026-10-24T01:10', '2026-10-24T02:00', 4),
        stretch('2026-10-24T02:00', '2026-10-24T03:00', 5),
        stretch('2026-10-24T03:00', '2026-10-24T06:30', 3),
      ],
      nights: [{ date: '2026-10-24', value: 440 }],
    },
    {
      name: 'counts a night two apps recorded once',
      samples: [stretch('2026-10-23T23:00', '2026-10-24T07:00', 3), stretch('2026-10-23T23:30', '2026-10-24T07:30', 1)],
      nights: [{ date: '2026-10-24', value: 510 }],
    },
    {
      name: 'keeps sleep from before a wake-up before midnight with the morning after',
      samples: [stretch('2026-10-23T22:00', '2026-10-23T23:40', 1), stretch('2026-10-23T23:50', '2026-10-24T06:30', 1)],
      nights: [{ date: '2026-10-24', value: 500 }],
    },
    {
      name: 'counts a nap toward its day',
      samples: [stretch('2026-10-23T23:00', '2026-10-24T06:00', 1), stretch('2026-10-24T14:00', '2026-10-24T14:30', 1)],
      nights: [{ date: '2026-10-24', value: 450 }],
    },
    {
      name: 'gives each night its own day',
      samples: [stretch('2026-10-23T23:30', '2026-10-24T07:00', 1), stretch('2026-10-22T23:00', '2026-10-23T06:00', 1)],
      nights: [
        { date: '2026-10-23', value: 420 },
        { date: '2026-10-24', value: 450 },
      ],
    },
    { name: 'no sleep recorded', samples: [], nights: [] },
  ])('$name', ({ samples, nights }) => {
    expect(sleepByNight(samples)).toEqual(nights)
  })
})

describe('recovery', () => {
  const today = '2026-10-24'
  // One reading a day before today, yesterday first, alternating between two values.
  const alternating = (a: number, b: number, days = 20) => Array.from({ length: days }, (_, i) => ({ date: addDays(today, -1 - i), value: i % 2 ? a : b }))
  const withToday = (days: { date: string; value: number }[], value: number | undefined) => (value === undefined ? days : [...days, { date: today, value }])
  const hrvMonth = alternating(40, 60) // usual 40–60 ms, average 49 (worked out in log space)
  const heartRateMonth = alternating(55, 59) // usual 55–59 bpm, average 57

  it.each([
    { name: 'both on the good side of average', hrv: 52, bpm: 56, verdict: 'Ready' },
    { name: 'HRV under average but in your usual', hrv: 45, bpm: 56, verdict: 'Normal' },
    { name: 'HRV below your usual', hrv: 38, bpm: 56, verdict: 'Take it easy' },
    { name: 'heart rate above your usual', hrv: 55, bpm: 61, verdict: 'Take it easy' },
    { name: 'HRV alone', hrv: 52, bpm: undefined, verdict: 'Ready' },
    { name: 'heart rate alone', hrv: undefined, bpm: 58, verdict: 'Normal' },
    { name: 'no readings today', hrv: undefined, bpm: undefined, verdict: undefined },
  ])('$name: $verdict', ({ hrv, bpm, verdict }) => {
    expect(recovery({ hrv: withToday(hrvMonth, hrv), heartRate: withToday(heartRateMonth, bpm) }, today).verdict).toBe(verdict)
  })

  it("gives today's readings with your usual range", () => {
    const { hrv, heartRate } = recovery({ hrv: withToday(hrvMonth, 38), heartRate: withToday(heartRateMonth, 56) }, today)
    expect(hrv?.today).toBe(38)
    expect(hrv?.low).toBeCloseTo(40)
    expect(hrv?.high).toBeCloseTo(60)
    expect(heartRate).toEqual({ today: 56, low: 55, average: 57, high: 59 })
  })

  it('needs readings on 14 of the 30 days before today', () => {
    expect(recovery({ hrv: withToday(alternating(40, 60, 13), 52), heartRate: [] }, today)).toEqual({})
    const monthsAgo = hrvMonth.map((d) => ({ ...d, date: addDays(d.date, -30) }))
    expect(recovery({ hrv: withToday(monthsAgo, 52), heartRate: [] }, today)).toEqual({})
  })

  it.each([
    { hrv: 48, bpm: 58, verdict: 'Normal' },
    { hrv: 47, bpm: 58, verdict: 'Take it easy' }, // more than 5% under
    { hrv: 50, bpm: 60, verdict: 'Take it easy' }, // more than 2 bpm over
  ])('a steady month still allows ±5% HRV and ±2 bpm: HRV $hrv, bpm $bpm is $verdict', ({ hrv, bpm, verdict }) => {
    expect(recovery({ hrv: withToday(alternating(50, 50), hrv), heartRate: withToday(alternating(57, 57), bpm) }, today).verdict).toBe(verdict)
  })
})

it("a night's reading is the middle of its hours to 6 AM, so an hour up, or an early workout, doesn't decide it", async () => {
  const hours = (date: string, ...values: number[]) => values.map((value) => ({ date, value }))
  health.daily.mockReset().mockResolvedValue({ days: [...hours('2026-10-09', 58, 52, 51, 50, 52, 53), ...hours('2026-10-10', 57, 52, 50, 51, 52, 141), ...hours('2026-10-12', 40, 50)] })
  expect(await healthNights('heartRate', '2026-10-09', '2026-10-12')).toEqual([{ date: '2026-10-09', value: 52 }, { date: '2026-10-10', value: 52 }, { date: '2026-10-12', value: 45 }])
  expect(health.daily).toHaveBeenCalledWith({ type: 'heartRate', from: '2026-10-09', to: '2026-10-12', untilHour: 6 })
})

it.each([
  { name: 'brings in a day without a weigh-in, to 0.1 lb', scale: [{ date: '2026-10-23', value: 181.46 }], weighIns: [{ date: '2026-10-23', weight: 181.5 }] },
  { name: 'never replaces a weigh-in you typed', scale: [{ date: '2026-10-22', value: 181.9 }], weighIns: [] },
  { name: 'skips weights the API would refuse', scale: [{ date: '2026-10-21', value: 30 }, { date: '2026-10-20', value: 1200 }], weighIns: [] },
])('newWeighIns $name', ({ scale, weighIns }) => {
  expect(newWeighIns(scale, [{ date: '2026-10-22', weight: 182 }])).toEqual(weighIns)
})


// HealthKit data is outside input: other apps write to it, and the Watch hands things over late or twice.
describe('odd Health data', () => {
  it('a workout that ends before it starts, or has odd numbers, gets no set and only numbers the API takes', () => {
    const backwards = toForgeWorkout(watch('running', '07:30', '07:00', { distanceMiles: 3 }), exercises, [])
    expect(backwards.sets).toEqual([])
    const odd = toForgeWorkout(watch('running', '07:00', '07:30', { distanceMiles: -2, activeCalories: -50, avgHeartRate: 0, maxHeartRate: 900 }), exercises, [{ s: 0, bpm: -5 }, { s: 30, bpm: 0 }])
    expect(odd).toMatchObject({ activeCalories: 0, avgHeartRate: null, maxHeartRate: null, heartRate: [] })
    expect(odd.sets).toEqual([{ exerciseId: 36, weight: 0, reps: 0, distance: null, durationSeconds: 1800 }])
    expect(toForgeWorkout(watch('running', '07:00', '07:00'), exercises, []).sets).toEqual([]) // no time at all
    const huge = toForgeWorkout({ ...watch('running', '07:00', '07:30'), end: at('07:00') + 3 * 86_400_000, distanceMiles: 50_000, activeCalories: 99_999 }, exercises, [])
    expect([huge.sets[0].distance, huge.sets[0].durationSeconds, huge.activeCalories]).toEqual([1000, 86_400, 5000])
  })

  it('sleep that ends before it starts counts for nothing, and the same stretch twice counts once', () => {
    const stretch = (start: string, end: string) => ({ start: Date.parse(start), end: Date.parse(end), value: 1 })
    expect(sleepByNight([stretch('2026-10-24T07:00', '2026-10-23T23:00'), stretch('2026-10-23T23:00', '2026-10-24T06:00'), stretch('2026-10-23T23:00', '2026-10-24T06:00')])).toEqual([
      { date: '2026-10-24', value: 420 },
    ])
    expect(sleepByNight([stretch('2026-10-24T07:00', '2026-10-23T23:00')])).toEqual([])
  })

  describe('across daylight saving', () => {
    // Put back by name: Node doesn't go back to the system's zone when TZ is deleted.
    const zone = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    afterEach(() => void (process.env.TZ = zone))

    it.each([
      // Clocks go back an hour at 2 AM on 1 November 2026: 11 PM to 7 AM is 9 hours asleep.
      { name: 'the night clocks go back', zone: 'America/New_York', start: '2026-11-01T03:00Z', end: '2026-11-01T12:00Z', night: '2026-11-01', minutes: 540, dst: true },
      // Clocks go forward at 2 AM on 8 March 2026: 11 PM to 7 AM is 7 hours.
      { name: 'the night clocks go forward', zone: 'America/New_York', start: '2026-03-08T04:00Z', end: '2026-03-08T11:00Z', night: '2026-03-08', minutes: 420, dst: true },
      // Sydney is ahead of UTC, and goes forward at 2 AM on 4 October: 8 PM to 4 AM local, a morning that's still the
      // 3rd in UTC.
      { name: 'a night east of UTC', zone: 'Australia/Sydney', start: '2026-10-03T10:00Z', end: '2026-10-03T17:00Z', night: '2026-10-04', minutes: 420, dst: true },
    ])('$name counts real minutes, toward the local morning', ({ zone, start, end, night, minutes, dst }) => {
      process.env.TZ = zone
      // The zone took: the clocks changed in the night.
      expect(new Date(start).getTimezoneOffset() !== new Date(end).getTimezoneOffset()).toBe(dst)
      expect(sleepByNight([{ start: Date.parse(start), end: Date.parse(end), value: 3 }])).toEqual([{ date: night, value: minutes }])
    })
  })
})

describe('syncHealth', () => {
  const NOW = Date.parse('2026-10-10T12:00:00Z')
  const run = (uuid: string, start: number, minutes = 30, extra: Partial<WatchWorkout> = {}): WatchWorkout => ({ uuid, activity: 'running', start, end: start + minutes * 60_000, source: 'Workout', ...extra })
  const hoursAgo = (h: number) => NOW - h * 3_600_000

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await openStore()
    await eraseAll()
    saveDraft(undefined)
    for (const key of ['forge.healthSyncedAt', 'forge.healthSeen', 'forge.healthHeartRateFailed']) storage.delete(key)
    storage.set('forge.healthConnected', '1')
    health.workouts.mockReset()
    health.heartRate.mockReset().mockResolvedValue({ points: [] })
    health.daily.mockReset().mockResolvedValue({ days: [] })
    saves.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('syncHealth saves each collection once, however much a first sync brings in', async () => {
    // Days counted on the calendar: 24-hour steps from 11:30 PM gave two of the same date across a DST change, and only
    // 9 weigh-ins.
    vi.setSystemTime(new Date(2026, 10, 14, 23, 30))
    const noon = (i: number) => new Date(2026, 9, 25 + i, 12).getTime() // Oct 25 + i, crossing Nov 1
    const days = (n: number, value: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ date: localDate(new Date(noon(i))), value: value(i) }))
    health.workouts.mockResolvedValue({ workouts: Array.from({ length: 12 }, (_, i) => run(`W${i}`, noon(i))) })
    health.heartRate.mockResolvedValue({ points: [] })
    health.daily.mockImplementation(({ type }: { type: string }) => Promise.resolve({ days: type === 'bodyMass' ? days(10, (i) => 180 + i / 10) : days(7, (i) => 400 + i) }))

    expect(await syncHealth(true)).toBe(12)
    expect(saves.sort()).toEqual(['activity', 'weighIns', 'workouts'])
    expect([get('workouts').length, get('activity').length, get('weighIns').length]).toEqual([12, 7, 10])
  })

  it('brings in a workout Health lists twice (or in two cases of its ID) once', async () => {
    health.workouts.mockResolvedValue({ workouts: [run('AAA-1', hoursAgo(5)), run('aaa-1', hoursAgo(5)), run('BBB-2', hoursAgo(3))] })
    expect(await syncHealth(true)).toBe(2)
    expect(get('workouts').map((w) => w.id).sort()).toEqual(['aaa-1', 'bbb-2'])
    expect(health.heartRate).toHaveBeenCalledTimes(2)
  })

  // Regression: a Watch that couldn't reach the phone for two days (left at home, or out of battery) handed its workouts
  // over too late: the next sync looked only a day back, and they never came in.
  it('brings in a workout that reaches the phone days after it ended, once', async () => {
    const inHealth: WatchWorkout[] = [run('on-time', hoursAgo(6))]
    health.workouts.mockImplementation(({ since }: { since: number }) => Promise.resolve({ workouts: inHealth.filter((w) => w.start >= since) }))
    expect(await syncHealth(true)).toBe(1)
    inHealth.push(run('late', hoursAgo(6 * 24)))
    expect(await syncHealth(true)).toBe(1)
    expect(await syncHealth(true)).toBe(0)
    expect(get('workouts').map((w) => w.id)).toEqual(['on-time', 'late'])
  })

  // Regression: a sync carried on after Erase All Data, and what it then read or noted down came back.
  it.each(['heart rate', 'heart rate, which fails', 'activeEnergy', 'bodyMass', 'workouts'])('brings nothing back when everything is erased while it reads or saves %s', async (busyWith) => {
    const erase = () => (forgetHealth(), eraseAll())
    const today = { date: localDate(new Date(NOW)), value: 180 }
    health.workouts.mockResolvedValue({ workouts: [run('run', hoursAgo(5))] })
    health.heartRate.mockImplementation(async () => {
      if (busyWith.startsWith('heart rate')) await erase()
      if (busyWith.endsWith('fails')) throw new Error('The phone locked')
      return { points: [] }
    })
    health.daily.mockImplementation(async ({ type }: { type: string }) => {
      if (type === busyWith) await erase()
      return { days: [today] }
    })
    if (busyWith === 'workouts') window.addEventListener(CHANGED, () => queueMicrotask(erase), { once: true })

    expect(await syncHealth(true)).toBe(0)
    expect([get('workouts'), get('activity'), get('weighIns')]).toEqual([[], [], []])
    expect([...storage.keys()].filter((key) => key.startsWith('forge.health'))).toEqual([])
  })

  it('skips a workout that ends before it starts, or is still going', async () => {
    health.workouts.mockResolvedValue({ workouts: [run('back', hoursAgo(2), -30), run('zero', hoursAgo(2), 0), run('going', NOW - 60_000, 30), run('ok', hoursAgo(4))] })
    expect(await syncHealth(true)).toBe(1)
    expect(get('workouts').map((w) => w.id)).toEqual(['ok'])
  })

  describe('one session is one workout', () => {
    const lifts = (uuid: string, start: number, minutes = 60, activeCalories = 400): WatchWorkout => ({ ...run(uuid, start, minutes), activity: 'strength', activeCalories, avgHeartRate: 120, maxHeartRate: 155 })
    const BENCH: WorkoutSet = { exerciseId: 1, weight: 185, reps: 5 }
    const finish = (start: number, minutes = 60, sets = [BENCH]) =>
      saveWorkout('push', { name: 'Push Day', startedAt: new Date(start).toISOString(), finishedAt: new Date(start + minutes * 60_000).toISOString(), sets })
    const calories = () => Object.fromEntries(get('workouts').map((w) => [w.id, w.activeCalories]))

    // Regression: the Watch's workout came in while you were still logging yours, and then there were two for good.
    it("a Watch workout that came in before you finished yours joins it, in one write, and doesn't come back", async () => {
      health.workouts.mockResolvedValue({ workouts: [lifts('W', hoursAgo(2))] })
      health.heartRate.mockResolvedValue({ points: [{ s: 0, bpm: 110 }] })
      await syncHealth(true)
      expect(calories()).toEqual({ w: 400 })
      await finish(hoursAgo(2.1), 70)
      saves.length = 0
      await syncHealth(true)
      expect(get('workouts')).toEqual([expect.objectContaining({ id: 'push', source: 'forge', name: 'Push Day', sets: [BENCH], activeCalories: 400, avgHeartRate: 120, maxHeartRate: 155, heartRate: [{ s: 0, bpm: 110 }] })])
      expect(saves).toEqual(['workouts'])
      expect(await syncHealth(true)).toBe(0)
      expect(get('workouts')).toHaveLength(1)
    })

    it('joins a workout you finish while the sync is still reading Health', async () => {
      health.workouts.mockResolvedValue({ workouts: [lifts('W', hoursAgo(2))] })
      health.heartRate.mockImplementation(() => finish(hoursAgo(2)).then(() => ({ points: [] })))
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400 })
    })

    it('never writes over the numbers yours has: the longest Watch workout gives them, and any other stays its own', async () => {
      health.workouts.mockResolvedValue({ workouts: [lifts('cooldown', hoursAgo(1.1), 5, 15)] })
      await syncHealth(true)
      await finish(hoursAgo(2.1), 70)
      health.workouts.mockResolvedValue({ workouts: [run('warmup', hoursAgo(2.1), 6, { activeCalories: 50 }), lifts('W', hoursAgo(2), 50), lifts('cooldown', hoursAgo(1.1), 5, 15)] })
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400, warmup: 50, cooldown: 15 })
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400, warmup: 50, cooldown: 15 })
    })

    it('a Watch workout that joined yours before a backup was made is not brought in again by restoring it', async () => {
      await finish(hoursAgo(2))
      health.workouts.mockResolvedValue({ workouts: [lifts('W', hoursAgo(2))] })
      await syncHealth(true)
      healthRestored(get('workouts'))
      health.workouts.mockResolvedValue({ workouts: [lifts('W', hoursAgo(2), 60, 412)] }) // Health has added to it since
      expect(await syncHealth(true)).toBe(0)
      expect(calories()).toEqual({ push: 400 })
    })

    // A run you didn't log keeps its distance and time as a workout of its own. One that's in already goes only if yours
    // has all of it; one that comes in after yours joins it if any of what you typed matches.
    const RUN = { exerciseId: 36, weight: 0, reps: 0 }
    const [joined, apart] = [{ push: 300 }, { push: undefined, r: 300 }]
    it.each([
      { yours: 'has the run, too', sets: [BENCH, { ...RUN, distance: 3, durationSeconds: 1800 }], left: joined, after: joined },
      { yours: 'has it in intervals', sets: [1, 1, 1].map((distance) => ({ ...RUN, distance, durationSeconds: 540 })), left: joined, after: joined },
      { yours: 'has it in intervals without times', sets: [1, 1, 1].map((distance) => ({ ...RUN, distance })), left: apart, after: joined },
      { yours: 'has a longer one without a time', sets: [{ ...RUN, distance: 5 }], left: apart, after: joined },
      { yours: 'has the treadmill’s distance, well under the Watch’s', sets: [{ ...RUN, distance: 2.3, durationSeconds: 1800 }], left: apart, after: joined },
      { yours: 'has only a warm-up mile', sets: [{ ...RUN, distance: 1, durationSeconds: 600 }, BENCH], left: apart, after: apart },
      { yours: 'has no run', sets: [BENCH], left: apart, after: apart },
    ])('a run joins yours only if it’s in there: yours $yours', async ({ sets, left, after }) => {
      for (const first of ['the run', 'yours']) {
        await set('workouts', [])
        storage.delete('forge.healthSeen')
        health.workouts.mockResolvedValue({ workouts: first === 'yours' ? [] : [run('R', hoursAgo(2), 30, { activeCalories: 300, distanceMiles: 3.05 })] })
        await syncHealth(true)
        await finish(hoursAgo(2), 60, sets)
        health.workouts.mockResolvedValue({ workouts: [run('R', hoursAgo(2), 30, { activeCalories: 300, distanceMiles: 3.05 })] })
        await syncHealth(true)
        expect({ first, ...calories() }).toEqual({ first, ...(first === 'yours' ? after : left) })
      }
    })

    // Regression: these stayed in Forge twice, as the Watch's run has a distance and yours didn't, and its swim had no set.
    it.each([
      { logged: 'a run by its time alone', activity: 'running', set: { ...RUN, durationSeconds: 1750 }, joined: { distance: 3.05, durationSeconds: 1750 } },
      { logged: 'a run by its distance alone', activity: 'running', set: { ...RUN, distance: 3, durationSeconds: null }, joined: { distance: 3, durationSeconds: 1800 } },
      { logged: 'a swim', activity: 'swimming', set: { ...RUN, exerciseId: 179, distance: 1 }, joined: { distance: 1, durationSeconds: 1800 } },
      { logged: 'the stair climber', activity: 'stairs', set: { ...RUN, exerciseId: 177, durationSeconds: 1800 }, joined: { durationSeconds: 1800 } },
    ])('$logged joins the Watch’s, which adds what you didn’t type, before or after you finish', async ({ activity, set: yours, joined }) => {
      const watch: WatchWorkout = { ...run('R', hoursAgo(2), 30, { activeCalories: 300, distanceMiles: activity === 'running' ? 3.05 : undefined }), activity }
      for (const first of ['the Watch’s', 'yours']) {
        await set('workouts', [])
        storage.delete('forge.healthSeen')
        health.workouts.mockResolvedValue({ workouts: first === 'yours' ? [] : [watch] })
        await syncHealth(true)
        await finish(hoursAgo(2), 60, [BENCH, yours])
        health.workouts.mockResolvedValue({ workouts: [watch] })
        await syncHealth(true)
        expect({ first, ...calories() }).toEqual({ first, push: 300 })
        expect(get('workouts')[0].sets).toEqual([BENCH, expect.objectContaining({ ...yours, ...joined })])
      }
    })

    // Regression: the run joined a workout you were editing, and saving the edit then put back its sets from before.
    it('waits while you edit yours, so saving the edit can’t lose the Watch’s distance', async () => {
      const typed = { ...RUN, durationSeconds: 1750 }
      await finish(hoursAgo(2), 60, [typed])
      const edit = editDraft(get('workouts')[0])
      saveDraft(edit)
      health.workouts.mockResolvedValue({ workouts: [run('R', hoursAgo(2), 30, { activeCalories: 300, distanceMiles: 3.05 })] })
      await syncHealth(true)
      expect(calories()).toEqual({ push: undefined })
      await saveWorkout('push', toWorkout(edit, edit.finishedAt!))
      saveDraft(undefined)
      await syncHealth(true)
      expect(calories()).toEqual({ push: 300 })
      expect(get('workouts')[0].sets).toEqual([expect.objectContaining({ distance: 3.05, durationSeconds: 1750 })])
    })

    it('leaves a run that’s in already where it is while you edit yours', async () => {
      const watch = [run('R', hoursAgo(2), 30, { activeCalories: 300, distanceMiles: 3.05 })]
      health.workouts.mockResolvedValue({ workouts: watch })
      await syncHealth(true)
      await finish(hoursAgo(2), 60, [{ ...RUN, durationSeconds: 1750 }])
      saveDraft(editDraft(get('workouts').find((w) => w.id === 'push')!))
      await syncHealth(true)
      expect(calories()).toEqual({ push: undefined, r: 300 })
      saveDraft(undefined)
      await syncHealth(true)
      expect(calories()).toEqual({ push: 300 })
    })

    // Regression: the sync date moved on without it, and after a week Health no longer listed it.
    it('a Watch workout that waits for your edit still comes in when that stays open for over a week', async () => {
      const watch = lifts('W', hoursAgo(2))
      await finish(hoursAgo(2))
      saveDraft(editDraft(get('workouts')[0]))
      health.workouts.mockImplementation(async ({ since }: { since: number }) => ({ workouts: watch.end >= since ? [watch] : [] }))
      await syncHealth(true)
      vi.setSystemTime(NOW + 8 * 86_400_000)
      await syncHealth(true)
      saveDraft(undefined)
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400 })
    })

    // Regression: once it was one of its own, "Other" never joined, so an edit at the wrong moment left two for good.
    it('a Watch workout that comes in while you edit yours joins it afterwards, "Other" too', async () => {
      await finish(hoursAgo(2))
      saveDraft(editDraft(get('workouts')[0]))
      health.workouts.mockResolvedValue({ workouts: [{ ...lifts('O', hoursAgo(2)), activity: 'other' }, lifts('later', hoursAgo(0.5), 20)] })
      expect(await syncHealth(true)).toBe(1)
      expect(calories()).toEqual({ push: undefined, later: 400 })
      saveDraft(undefined)
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400, later: 400 })
    })

    // Regression: a Watch left running gave a run its hours, and then, to prevent that, one run stayed two workouts.
    it.each([
      { name: 'you stop the Watch a minute after you finish', watch: [0, 31], yours: [0, 30], takes: true },
      { name: 'you log it in the last minutes of the run', watch: [0, 31], yours: [28, 32], takes: true },
      { name: 'you log it later, by about when it was', watch: [10, 41], yours: [0, 30], takes: true },
      { name: 'you lift after it', watch: [0, 31], yours: [0, 90], lifts: true, takes: true },
      { name: 'you lift after it, and stop the Watch only then', watch: [0, 88], yours: [0, 90], lifts: true, takes: false },
      { name: 'the Watch goes on through a cooldown', watch: [0, 26], yours: [0, 20], takes: false },
      { name: 'the Watch goes on for hours', watch: [0, 180], yours: [0, 60], takes: false },
    ])('a run without a time joins the Watch’s, and takes its time only if that’s the run’s: $name', async ({ watch, yours, lifts: more, takes }) => {
      const start = hoursAgo(4)
      await finish(start + yours[0] * 60_000, yours[1] - yours[0], [{ ...RUN, distance: 3 }, ...(more ? [BENCH] : [])])
      health.workouts.mockResolvedValue({ workouts: [run('R', start + watch[0] * 60_000, watch[1] - watch[0], { activeCalories: 300, distanceMiles: 3.3 })] })
      await syncHealth(true)
      expect(calories()).toEqual({ push: 300 })
      expect(get('workouts')[0].sets[0]).toMatchObject({ distance: 3 })
      expect(get('workouts')[0].sets[0].durationSeconds ?? undefined).toBe(takes ? (watch[1] - watch[0]) * 60 : undefined)
    })

    it.each([
      { name: 'a cooldown', watch: 28, sets: [{ ...RUN, durationSeconds: 1200 }, BENCH] },
      { name: 'the lifts after it', watch: 88, sets: [{ ...RUN, durationSeconds: 1200 }, BENCH] },
      { name: 'hours of walking around', watch: 240, sets: [{ ...RUN, distance: 1.5, durationSeconds: 1200 }] },
    ])('a run you gave a time joins the Watch’s, and keeps it, when that goes on through $name', async ({ watch, sets }) => {
      await finish(hoursAgo(4), 90, sets)
      health.workouts.mockResolvedValue({ workouts: [run('R', hoursAgo(4), watch, { activeCalories: 300, distanceMiles: 3.3 })] })
      await syncHealth(true)
      expect(calories()).toEqual(joined)
      expect(get('workouts')[0].sets).toEqual(sets)
    })

    // Regression: a swim done while a Forge workout was still running was deleted, and its calories went to the lifts.
    it.each(['swimming', 'yoga', 'stairs'])('%s during your workout stays its own, before or after you finish', async (activity) => {
      const during = { ...lifts('S', hoursAgo(1.5), 25, 200), activity }
      health.workouts.mockResolvedValue({ workouts: [during] })
      await syncHealth(true)
      await finish(hoursAgo(2))
      health.workouts.mockResolvedValue({ workouts: [during, { ...during, uuid: 'S2', start: hoursAgo(1.9), end: hoursAgo(1.6) }] })
      await syncHealth(true)
      expect(calories()).toEqual({ push: undefined, s: 200, s2: 200 })
    })

    it('workouts from years ago that only overlap stay as they were at the first sync after an update', async () => {
      const [start, finishedAt] = ['2025-12-14T17:00:00.000Z', '2025-12-14T18:30:00.000Z']
      await set('workouts', [
        { id: 'push', name: 'Push Day', startedAt: start, finishedAt, sets: [BENCH], source: 'forge' },
        { id: 'swim', name: 'Swim', startedAt: '2025-12-14T17:45:00.000Z', finishedAt: '2025-12-14T18:25:00.000Z', sets: [], source: 'health', activity: 'swimming', activeCalories: 300 },
      ])
      const before = get('workouts')
      health.workouts.mockResolvedValue({ workouts: [] })
      await syncHealth(true)
      expect(get('workouts')).toEqual(before)
    })

    // Some record their lifting as "Other", so it joins when it's new; one that's in already may be anything.
    it('an "Other" workout joins yours when it comes in after it, and stays when it was there first', async () => {
      const other = { ...lifts('O', hoursAgo(2)), activity: 'other' }
      await finish(hoursAgo(2))
      health.workouts.mockResolvedValue({ workouts: [other] })
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400 })
      await set('workouts', [])
      storage.delete('forge.healthSeen')
      await syncHealth(true)
      await finish(hoursAgo(2))
      await syncHealth(true)
      expect(calories()).toEqual({ push: undefined, o: 400 })
    })

    it("a walk to the gym doesn't take the place of the lifts that come in later", async () => {
      await finish(hoursAgo(2))
      const walk: WatchWorkout = { ...run('K', hoursAgo(2.13), 17, { activeCalories: 60, distanceMiles: 0.7 }), activity: 'walking' }
      health.workouts.mockResolvedValue({ workouts: [walk] })
      await syncHealth(true)
      health.workouts.mockResolvedValue({ workouts: [walk, lifts('W', hoursAgo(2))] })
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400, k: 60 })
    })

    // Regression: only the last change of the refused save was taken back, so the next sync took the rest for saved.
    it.each(['new', 'in already'])('a phone too full for one save makes no doubles: the Watch workout is %s', async (when) => {
      const [w, r] = [lifts('W', hoursAgo(2)), run('R', hoursAgo(9), 30, { activeCalories: 300 })]
      health.workouts.mockResolvedValue({ workouts: when === 'new' ? [] : [w] })
      await syncHealth(true)
      await finish(hoursAgo(2))
      const before = get('workouts')
      health.workouts.mockResolvedValue({ workouts: [w, r] })
      full = true
      await expect(syncHealth(true)).rejects.toThrow("Couldn't save")
      expect(get('workouts')).toEqual(before)
      full = false
      await syncHealth(true)
      expect(calories()).toEqual({ push: 400, r: 300 })
    })
  })

  it('leaves out days with no or negative active calories, and caps a glitch', async () => {
    health.workouts.mockResolvedValue({ workouts: [] })
    health.daily.mockImplementation(({ type }: { type: string }) =>
      Promise.resolve({ days: type === 'activeEnergy' ? [{ date: '2026-10-08', value: -120 }, { date: '2026-10-09', value: 0 }, { date: '2026-10-10', value: 1e9 }] : [] }))
    await syncHealth(true)
    expect(get('activity')).toEqual([{ date: '2026-10-10', kcal: 10_000 }])
  })

  it('a Health call failing partway saves nothing half done, and the next sync brings it all in', async () => {
    health.workouts.mockResolvedValue({ workouts: [run('one', hoursAgo(6)), run('two', hoursAgo(4)), run('three', hoursAgo(2))] })
    health.heartRate.mockResolvedValueOnce({ points: [] }).mockRejectedValueOnce(new Error('Protected health data is inaccessible'))
    await expect(syncHealth(true)).rejects.toThrow('inaccessible')
    expect(get('workouts')).toEqual([])
    expect(storage.has('forge.healthSyncedAt')).toBe(false)

    expect(await syncHealth(true)).toBe(3)
    expect(get('workouts')).toHaveLength(3)
  })

  // Regression: one workout whose heart rate never reads stopped every sync after it, forever.
  it("a workout whose heart rate fails twice in a row comes in without it, and syncs go on", async () => {
    health.workouts.mockResolvedValue({ workouts: [run('one', hoursAgo(6)), run('two', hoursAgo(4)), run('three', hoursAgo(2))] })
    health.heartRate.mockImplementation(({ start }: { start: number }) =>
      start === hoursAgo(4) ? Promise.reject(new Error('Protected health data is inaccessible')) : Promise.resolve({ points: [{ s: 0, bpm: 120 }] }))
    await expect(syncHealth(true)).rejects.toThrow('inaccessible') // the first time, it may be the phone locking
    expect(get('workouts')).toEqual([])

    expect(await syncHealth(true)).toBe(3)
    const heart = Object.fromEntries(get('workouts').map((w) => [w.id, w.avgHeartRate]))
    expect(heart).toEqual({ one: 120, two: null, three: 120 })
    expect(storage.has('forge.healthHeartRateFailed')).toBe(false)
    expect(await syncHealth(true)).toBe(0)
  })

  it('disconnecting forgets a workout whose heart rate failed', async () => {
    health.workouts.mockResolvedValue({ workouts: [run('one', hoursAgo(6))] })
    health.heartRate.mockRejectedValue(new Error('Protected health data is inaccessible'))
    await expect(syncHealth(true)).rejects.toThrow('inaccessible')
    expect(storage.get('forge.healthHeartRateFailed')).toBe('one')
    disconnectHealth()
    expect(storage.has('forge.healthHeartRateFailed')).toBe(false)
  })

  it('when the daily readings fail after the workouts came in, the next sync adds none twice', async () => {
    health.workouts.mockResolvedValue({ workouts: [run('one', hoursAgo(6))] })
    health.daily.mockRejectedValueOnce(new Error('Health is locked'))
    await expect(syncHealth(true)).rejects.toThrow('locked')
    expect(get('workouts')).toHaveLength(1)
    expect(await syncHealth(true)).toBe(0)
    expect(get('workouts')).toHaveLength(1)
  })

  it('weights of zero, negative, or the same day twice come in as one sane weigh-in', async () => {
    health.workouts.mockResolvedValue({ workouts: [] })
    health.daily.mockImplementation(({ type }: { type: string }) =>
      Promise.resolve({ days: type === 'bodyMass' ? [{ date: '2026-10-01', value: 0 }, { date: '2026-10-02', value: -180 }, { date: '2026-10-03', value: 180.2 }, { date: '2026-10-03', value: 180.6 }] : [] }))
    await syncHealth(true)
    expect(get('weighIns')).toEqual([{ date: '2026-10-03', weight: 180.6 }])
  })
})
