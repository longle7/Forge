// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimeOutPlan, UnlockRules } from '../api'
import { newPhone, putData, saved, ScreenTime } from '../testPhone'
import { openApp } from '../testUi'

// Time Out plans on the iPhone, with Screen Time (plugins/screen-time) standing in: what it's told to block is `blocked()`.
vi.mock('@capacitor/core', async (real) => (await import('../testPhone')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('../testPhone'))
vi.mock('../timeout', async (real) => ({ ...(await real<object>()), TIME_OUT: true }))
vi.mock('@capacitor/local-notifications', () => import('../testPhone'))

const TODAY = '2026-12-18'
const NO_GOALS: UnlockRules = { unlockAfterWorkout: false, unlockAfterMeals: 0, unlockAfterWeighIn: false, unlockAfterHabits: false }
const SOCIAL: TimeOutPlan = { id: 'social', name: 'Social', goals: { ...NO_GOALS, unlockAfterWeighIn: true, unlockAfterHabits: true }, dailyLimitMinutes: 90, appCount: 2 }
const READ = { id: 'read', name: 'Read', emoji: '📖', dailyTarget: 1, days: 127, archived: false, createdAt: new Date(2026, 11, 1, 12).toISOString(), checks: [] }

const open = (data: object = {}) => openApp('/timeout', { seed: () => putData({ timeoutPlans: [], ...data }) })
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const tap = async (name: string | RegExp) => fireEvent.click(await button(name))
const flip = (name: string) => fireEvent.click(screen.getByRole('switch', { name }))
const savedPlans = (expected: unknown) => waitFor(() => expect(saved('timeoutPlans')).toEqual(expected))
const sheetGone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
/** What a plan's card says, its goals too. */
const card = async (name: string) => (await button(`Edit ${name}`)).parentElement!.parentElement!.textContent
/** Whether each plan's apps are blocked, as the iPhone was last told. */
const blocked = () => Object.fromEntries((ScreenTime.sync.mock.lastCall?.[0].plans ?? []).map((p) => [p.id, p.locked]))

const confirm = vi.fn<(question: string) => boolean>(() => true)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 9))
  newPhone()
  confirm.mockReset()
  vi.stubGlobal('confirm', confirm)
})
afterEach(() => vi.useRealTimers())

describe('a new plan', () => {
  it('blocks the apps you choose until its goals are met', async () => {
    ScreenTime.chooseApps.mockResolvedValueOnce({ count: 3 })
    await open()
    expect(await screen.findByText('Earn your screen time.')).toBeTruthy()
    await tap('New Plan')
    fireEvent.change(screen.getByRole('textbox', { name: 'Plan name' }), { target: { value: 'Games' } })
    await tap(/^Choose Apps/)
    await waitFor(async () => expect((await button(/^Choose Apps/)).textContent).toContain('3 chosen'))
    expect(ScreenTime.requestAccess).toHaveBeenCalledBefore(ScreenTime.chooseApps)
    flip("Finish today's workout") // on to start with
    flip('Weigh in')
    await tap('More meals to log')
    await tap('More meals to log')
    await tap('More minutes a day')
    await tap('More minutes a day')
    await tap('Save')

    expect(await card('Games')).toMatch(/Locked · 3 chosen · Limit 30m a day.*Log 2 meals \(0 of 2\)\(not yet\)Weigh in\(not yet\)/)
    await sheetGone()
    const id = ScreenTime.chooseApps.mock.lastCall![0].id
    await savedPlans([{ id, name: 'Games', goals: { ...NO_GOALS, unlockAfterMeals: 2, unlockAfterWeighIn: true }, dailyLimitMinutes: 30, appCount: 3 }])
    await waitFor(() => expect(ScreenTime.sync).toHaveBeenLastCalledWith({ plans: [{ id, locked: true, hasGoals: true, freeDays: [], dailyLimitMinutes: 30 }] }))
  })

  it("says why no apps can be chosen when Screen Time isn't allowed, and saves the plan without them", async () => {
    ScreenTime.requestAccess.mockRejectedValueOnce(new Error('Forge needs Screen Time access to block apps.'))
    await open()
    await tap('New Plan')
    await tap(/^Choose Apps/)
    expect((await screen.findByRole('alert')).textContent).toBe('Forge needs Screen Time access to block apps.')
    expect(ScreenTime.chooseApps).not.toHaveBeenCalled()
    expect((await button(/^Choose Apps/)).textContent).toContain('None yet')
    await tap('Save')
    expect(await card('Time Out')).toContain('Locked · No apps chosen')
    await savedPlans([expect.objectContaining({ name: 'Time Out', appCount: 0 })])
  })

  it("isn't kept, or left blocking the apps you chose, when you cancel it", async () => {
    ScreenTime.chooseApps.mockResolvedValueOnce({ count: 3 })
    await open({ timeoutPlans: [SOCIAL] })
    await tap('New Plan')
    await tap(/^Choose Apps/)
    await waitFor(async () => expect((await button(/^Choose Apps/)).textContent).toContain('3 chosen'))
    expect(Object.keys(blocked())).toHaveLength(2) // the iPhone needs the plan to put its apps in
    await tap('Cancel')
    await sheetGone()
    await savedPlans([SOCIAL])
    await waitFor(() => expect(Object.keys(blocked())).toEqual(['social']))
    expect(screen.getAllByRole('button', { name: /^Edit / })).toHaveLength(1)
  })
})

describe('changing a plan', () => {
  it("saves its new goals and limit; cancelling Apple's picker keeps the apps it had", async () => {
    await open({ timeoutPlans: [SOCIAL] })
    await tap('Edit Social')
    await tap(/^Choose Apps/) // the picker answers without a count: cancelled
    await waitFor(async () => expect((await button(/^Choose Apps/) as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByRole('alert')).toBeNull()
    expect((await button(/^Choose Apps/)).textContent).toContain('2 chosen')
    flip("Finish today's habits")
    await tap('Less minutes a day')
    await tap('Save')
    await savedPlans([{ ...SOCIAL, goals: { ...NO_GOALS, unlockAfterWeighIn: true }, dailyLimitMinutes: 75 }])
    expect(await card('Social')).toContain('Locked · 2 chosen · Limit 1h 15m a day')
  })

  // Regression: the iPhone blocks the new choice as soon as Apple's picker is done, but the card went on showing the
  // old number (and Screen Time wasn't told to count the new apps toward the daily limit).
  it("keeps apps you've chosen when you cancel the rest, since the iPhone already blocks them", async () => {
    ScreenTime.chooseApps.mockResolvedValueOnce({ count: 5 })
    await open({ timeoutPlans: [SOCIAL] })
    await tap('Edit Social')
    flip('Weigh in')
    const told = ScreenTime.sync.mock.calls.length
    await tap(/^Choose Apps/)
    await waitFor(async () => expect((await button(/^Choose Apps/)).textContent).toContain('5 chosen'))
    await tap('Cancel')
    await sheetGone()
    expect(await card('Social')).toMatch(/Locked · 5 chosen.*Weigh in/)
    await savedPlans([{ ...SOCIAL, appCount: 5 }])
    await waitFor(() => expect(ScreenTime.sync.mock.calls.length).toBeGreaterThan(told))
  })

  it('changes nothing when you cancel', async () => {
    await open({ timeoutPlans: [SOCIAL] })
    await tap('Edit Social')
    fireEvent.change(screen.getByRole('textbox', { name: 'Plan name' }), { target: { value: 'Nope' } })
    flip('Weigh in')
    await tap('Cancel')
    await sheetGone()
    expect(await card('Social')).toContain('Weigh in')
    expect(saved('timeoutPlans')).toEqual([SOCIAL])
  })

  it('deletes it, which unblocks its apps, only once you confirm', async () => {
    await open({ timeoutPlans: [SOCIAL, { ...SOCIAL, id: 'games', name: 'Games' }] })
    await tap('Edit Social')
    confirm.mockReturnValueOnce(false)
    await tap('Delete Plan')
    expect(confirm).toHaveBeenLastCalledWith('Delete Social? Its apps unblock.')
    expect(saved('timeoutPlans')).toHaveLength(2)
    await tap('Delete Plan')
    await sheetGone()
    expect(screen.queryByRole('button', { name: 'Edit Social' })).toBeNull()
    await savedPlans([expect.objectContaining({ id: 'games' })])
    await waitFor(() => expect(blocked()).toEqual({ games: true }))
  })

  it('allows 10 plans, and another once one is deleted', async () => {
    await open({ timeoutPlans: Array.from({ length: 9 }, (_, i) => ({ ...SOCIAL, id: `p${i}`, name: `Plan ${i}` })) })
    const add = (await button('New Plan')) as HTMLButtonElement
    expect(add.disabled).toBe(false)
    fireEvent.click(add)
    await tap(/^Choose Apps/) // saves it as the tenth, and it can still be saved again
    await waitFor(async () => expect((await button('Save') as HTMLButtonElement).disabled).toBe(false))
    await tap('Save')
    await sheetGone()
    expect(saved('timeoutPlans')).toHaveLength(10)
    expect(screen.getByText('You can have up to 10 plans.')).toBeTruthy()
    expect(add.disabled).toBe(true)

    await tap('Edit Plan 4')
    await tap('Delete Plan')
    await waitFor(() => expect(add.disabled).toBe(false))
    expect(screen.queryByText('You can have up to 10 plans.')).toBeNull()
  })
})

it('unlocks a plan as you do its goals, and locks it again when one is taken back', async () => {
  await open({ timeoutPlans: [SOCIAL], habits: [READ] })
  expect(await card('Social')).toMatch(/Locked.*Weigh in\(not yet\)Finish today's habits \(0 of 1\)\(not yet\)/)
  await waitFor(() => expect(blocked()).toEqual({ social: true }))

  await tap(/^Read: not done/)
  await waitFor(async () => expect(await card('Social')).toMatch(/Locked.*Weigh in\(not yet\)Finish today's habits \(1 of 1\)\(done\)/))
  await waitFor(() => expect(blocked()).toEqual({ social: true }))

  // The weigh-in is on Home.
  fireEvent.click(screen.getByRole('link', { name: 'Home' }))
  await tap(/^Weight/)
  fireEvent.change(within(screen.getByRole('dialog', { name: 'Log Weight' })).getByRole('textbox'), { target: { value: '180' } })
  await tap('Save')
  await waitFor(() => expect(saved('weighIns')).toEqual([{ date: TODAY, weight: 180 }]))
  await waitFor(() => expect(blocked()).toEqual({ social: false }))
  fireEvent.click(screen.getByRole('link', { name: 'Time Out' }))
  expect(await card('Social')).toMatch(/Goals done.*Weigh in\(done\)Finish today's habits \(1 of 1\)\(done\)/)

  await tap(/^Read: done/)
  await waitFor(async () => expect(await card('Social')).toContain('Locked'))
  await waitFor(() => expect(blocked()).toEqual({ social: true }))
})
