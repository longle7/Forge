// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addExercise, input } from './pages/workouts.testutil'
import { Health, newPhone, putData, saved } from './testPhone'
import { openApp } from './testUi'

// Apple Health on the iPhone: Settings → Apple Health, and Home's "Connect your Apple Watch" card.
vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./testPhone'))
vi.mock('@capacitor/local-notifications', () => import('./testPhone'))

const PROFILE = {
  sex: 'male', birthYear: 1990, heightIn: 70, startWeight: 180, activity: 'active', goal: 'maintain', pace: 0,
  calorieGoal: 2600, proteinGoal: 160, carbsGoal: 300, fatGoal: 80, unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false,
}
const time = (hour: number, minute = 0) => new Date(2026, 11, 18, hour, minute).getTime()
const run = (uuid: string, hour: number) => ({ uuid, activity: 'running', start: time(hour), end: time(hour, 30), source: 'Workout', distanceMiles: 3.1, activeCalories: 310, avgHeartRate: 150, maxHeartRate: 171 })
const RUN = run('AAAA', 7)

/** Health has the run, today's active calories, and a weight from a smart scale. */
function healthHas(workouts: object[] = [RUN]) {
  Health.workouts.mockResolvedValue({ workouts })
  Health.daily.mockImplementation(async ({ type }) => ({
    days: type === 'activeEnergy' ? [{ date: '2026-12-18', value: 512.4 }] : type === 'bodyMass' ? [{ date: '2026-12-17', value: 179.26 }] : [],
  }))
}
const open = (path: string, settings: Record<string, string> = {}, data: object = {}) =>
  openApp(path, {
    seed: () => {
      putData({ profile: PROFILE, ...data })
      for (const [key, value] of Object.entries(settings)) localStorage.setItem(key, value)
    },
  })
// Synced 30 seconds ago, so opening the app doesn't sync again by itself (it does once a minute).
const CONNECTED = { 'forge.healthConnected': '1', 'forge.healthSyncedAt': String(time(12) - 30_000) }
const button = (name: string) => screen.findByRole('button', { name })
const tap = async (name: string) => fireEvent.click(await button(name))
const tab = (name: string) => fireEvent.click(screen.getByRole('link', { name }))
const runs = () => saved('workouts')?.map((w: { id: string }) => w.id)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(time(12))
  newPhone()
})
afterEach(() => vi.useRealTimers())

// Regression: the Watch's workout came in before yours was saved, and the session was in your history twice.
describe('a workout the Watch recorded, too', () => {
  const lifts = { uuid: 'LIFT', activity: 'strength', start: time(12, 2), end: time(12, 55), source: 'Workout', activeCalories: 380, avgHeartRate: 118, maxHeartRate: 160 }

  it('is one workout once you finish it, with your sets and the Watch’s numbers', async () => {
    await open('/workouts', CONNECTED)
    await tap('Start Workout')
    await screen.findByRole('textbox', { name: 'Workout name' })
    await addExercise('Push Up')
    fireEvent.change(input('Set 1 reps'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Set 1 done' }))

    healthHas([lifts])
    vi.setSystemTime(time(12, 57))
    document.dispatchEvent(new Event('visibilitychange')) // back from ending it on the Watch
    await waitFor(() => expect(runs()).toEqual(['lift']))
    vi.setSystemTime(time(13))
    await tap('Finish Workout')
    expect(await screen.findByText('Workout saved')).toBeTruthy()
    await waitFor(() => expect(saved('workouts')).toEqual([expect.objectContaining({ source: 'forge', activeCalories: 380, avgHeartRate: 118, sets: [expect.objectContaining({ reps: 20 })] })]))
    expect(await screen.findAllByText(/118/)).toBeTruthy() // the average heart rate, on its page
  })

  it('is one workout once you log it afterwards', async () => {
    const watched = { id: 'lift', name: 'Strength Training', startedAt: new Date(time(11, 3)).toISOString(), finishedAt: new Date(time(11, 58)).toISOString(), sets: [], source: 'health', activity: 'strength', activeCalories: 380 }
    await open('/workouts/log', CONNECTED, { workouts: [watched] })
    await screen.findByRole('heading', { level: 1, name: 'Log Past Workout' })
    await addExercise('Push Up')
    await tap('Save') // an hour that just ended, 11 to 12
    await waitFor(() => expect(saved('workouts')).toEqual([expect.objectContaining({ source: 'forge', activeCalories: 380, sets: expect.arrayContaining([expect.objectContaining({ exerciseId: expect.any(Number) })]) })]))
  })
})

describe('Settings → Apple Health', () => {
  it('connects, bringing in workouts, calories, and weights; Sync Now adds only what is new; then stops syncing', async () => {
    healthHas()
    await open('/settings')
    await tap('Connect Apple Health')
    expect((await screen.findByText('Brought in 1 workout.')).getAttribute('role')).toBe('status') // VoiceOver reads it out
    expect(Health.requestAccess).toHaveBeenCalledOnce()
    expect(saved('workouts')).toEqual([expect.objectContaining({ id: 'aaaa', name: 'Run', source: 'health', activeCalories: 310, maxHeartRate: 171, sets: [expect.objectContaining({ distance: 3.1, durationSeconds: 1800 })] })])
    expect(saved('activity')).toEqual([{ date: '2026-12-18', kcal: 512 }])
    expect(saved('weighIns')).toEqual([{ date: '2026-12-17', weight: 179.3 }])

    await tap('Sync Now')
    expect(await screen.findByText('Up to date.')).toBeTruthy()
    expect(runs()).toEqual(['aaaa'])
    healthHas([RUN, run('BBBB', 9), run('CCCC', 10)])
    await tap('Sync Now')
    expect(await screen.findByText('Brought in 2 workouts.')).toBeTruthy()
    await waitFor(() => expect(runs()).toEqual(['aaaa', 'bbbb', 'cccc']))

    // Stopping keeps what came in, reads nothing more, and Home doesn't ask to connect again.
    await tap('Stop Syncing on This iPhone')
    expect(await button('Connect Apple Health')).toBeTruthy()
    const reads = Health.workouts.mock.calls.length
    tab('Home')
    expect(await screen.findByText('Workout done')).toBeTruthy()
    expect(screen.queryByText('Connect your Apple Watch')).toBeNull()
    vi.setSystemTime(time(13))
    document.dispatchEvent(new Event('visibilitychange')) // back from another app an hour later, when Forge would sync
    expect(Health.workouts).toHaveBeenCalledTimes(reads)
    expect(runs()).toEqual(['aaaa', 'bbbb', 'cccc'])
    tab('Settings')
    expect(await button('Connect Apple Health')).toBeTruthy()
  })

  it.each([
    ["Health isn't on this iPhone", () => Health.isAvailable.mockResolvedValue({ available: false }), "Apple Health isn't available on this iPhone."],
    ["the permission sheet couldn't show", () => Health.requestAccess.mockRejectedValue(new Error("Couldn't ask for Apple Health access.")), "Couldn't ask for Apple Health access."],
  ])('says why, and stays unconnected, when %s', async (_, refuse, why) => {
    healthHas()
    refuse()
    await open('/settings')
    await tap('Connect Apple Health')
    expect((await screen.findByRole('alert')).textContent).toBe(why)
    expect(((await button('Connect Apple Health')) as HTMLButtonElement).disabled).toBe(false)
    expect(Health.workouts).not.toHaveBeenCalled()
    expect(runs()).toBeUndefined()
    tab('Home')
    expect(await screen.findByText('Connect your Apple Watch')).toBeTruthy()
  })

  // Regression: it went on offering to connect, though Forge was connected and syncing each time it opened, with no way
  // to stop until Settings was opened again.
  it('is connected once allowed, even when the first sync fails', async () => {
    healthHas()
    Health.workouts.mockRejectedValueOnce(new Error("Couldn't read workouts from Apple Health."))
    await open('/settings')
    await tap('Connect Apple Health')
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't read workouts from Apple Health.")
    expect(await button('Stop Syncing on This iPhone')).toBeTruthy()
    expect(screen.getByText('Not synced yet')).toBeTruthy()
    await tap('Sync Now')
    expect(await screen.findByText('Brought in 1 workout.')).toBeTruthy()
  })

  it('says why a sync failed, keeping your workouts and when it last worked, and works the next time', async () => {
    healthHas()
    const mine = { id: 'mine', name: 'Push', startedAt: new Date(time(8)).toISOString(), finishedAt: new Date(time(9)).toISOString(), sets: [], source: 'forge' }
    await open('/settings', CONNECTED, { workouts: [mine] })
    const last = (await screen.findByText(/^Last synced/)).textContent
    Health.workouts.mockRejectedValueOnce(new Error("Couldn't read workouts from Apple Health."))
    await tap('Sync Now')
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't read workouts from Apple Health.")
    expect(screen.getByText(/^Last synced/).textContent).toBe(last)
    expect(saved('workouts')).toEqual([mine])

    await tap('Sync Now')
    expect(await screen.findByText('Brought in 1 workout.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/^Last synced/).textContent).not.toBe(last)
    await waitFor(() => expect(runs()).toEqual(['mine', 'aaaa']))
  })

  it('offers what Health has not asked about yet, until you answer', async () => {
    Health.needsAccess.mockResolvedValue({ needed: true })
    await open('/settings', CONNECTED)
    await tap('Allow Sleep, Steps & Recovery')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Allow Sleep, Steps & Recovery' })).toBeNull())
    expect(Health.requestAccess).toHaveBeenCalledOnce()
  })
})

describe('Home\'s "Connect your Apple Watch"', () => {
  it('connects, says what came in, and is gone after that', async () => {
    healthHas()
    await open('/')
    expect(await screen.findByText('Connect your Apple Watch')).toBeTruthy()
    expect(Health.requestAccess).not.toHaveBeenCalled() // nothing's asked until you tap
    await tap('Connect Apple Health')
    expect(await screen.findByText('Connected. Brought in 1 workout.')).toBeTruthy()
    expect(screen.queryByText('Connect your Apple Watch')).toBeNull()
    await waitFor(() => expect(runs()).toEqual(['aaaa']))
    tab('Workouts')
    expect(await screen.findByRole('link', { name: /^Run.*Apple Watch/ })).toBeTruthy()
    tab('Home')
    expect(await screen.findByRole('link', { name: 'Settings' })).toBeTruthy()
    expect(screen.queryByText(/Connect/)).toBeNull()
  })

  it('says so when there is nothing to bring in', async () => {
    await open('/')
    await tap('Connect Apple Health')
    expect(await screen.findByText('Connected. New Watch workouts come in when you open Forge.')).toBeTruthy()
  })

  it("says when Health isn't available, and can be tried again or put away with Not Now", async () => {
    Health.isAvailable.mockResolvedValue({ available: false })
    await open('/')
    await tap('Connect Apple Health')
    expect((await screen.findByRole('alert')).textContent).toBe("Apple Health isn't available on this iPhone.")
    expect(((await button('Connect Apple Health')) as HTMLButtonElement).disabled).toBe(false)
    await tap('Not Now')
    expect(screen.queryByText('Connect your Apple Watch')).toBeNull()
    tab('Workouts')
    tab('Home')
    expect(await screen.findByRole('link', { name: 'Settings' })).toBeTruthy()
    expect(screen.queryByText('Connect your Apple Watch')).toBeNull()
    expect(Health.requestAccess).not.toHaveBeenCalled()
  })

  it('waits until your goals are set up', async () => {
    await open('/', {}, { profile: null })
    expect(await screen.findByText('Set up your goals')).toBeTruthy()
    expect(screen.queryByText('Connect your Apple Watch')).toBeNull()
  })
})
