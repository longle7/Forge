// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Habit } from '../api'
import { LocalNotifications, newPhone, phone, putData, saved } from '../testPhone'
import { TIME_OUT } from '../timeout'
import { openApp } from '../testUi'

// Habits and their reminders on the iPhone: the Habits page, and today's habits on Time Out.
vi.mock('@capacitor/core', async (real) => (await import('../testPhone')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('../testPhone'))
vi.mock('@capacitor/local-notifications', () => import('../testPhone'))

// Friday, Dec 18, at 7:00.
const NOW = new Date(2026, 11, 18, 7)
const day = (n: number) => `2026-12-${n}`
const done = (...days: number[]) => days.map((n) => ({ date: day(n), count: 1 }))
const READ: Habit = { id: 'read', name: 'Read', emoji: '📖', dailyTarget: 1, days: 127, archived: false, createdAt: new Date(2026, 11, 14, 12).toISOString(), checks: done(14, 16, 17) }
const WATER: Habit = { ...READ, id: 'water', name: 'Water', emoji: '💧', dailyTarget: 3, createdAt: new Date(2026, 11, 14, 13).toISOString(), checks: [] }

const open = (path: string, habits: Habit[], reminders = {}) =>
  openApp(path, {
    seed: () => {
      putData({ habits })
      localStorage.setItem('forge.habitReminders', JSON.stringify(reminders))
    },
  })
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const sheet = (name: string) => within(screen.getByRole('dialog', { name }))
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
/** What's on the phone, once `expected` is there. */
const savedHabits = (expected: unknown) => waitFor(() => expect(saved('habits')).toEqual(expected))
/** Reminders waiting to go off: "Fri 08:30 📖 Read". */
const reminders = () =>
  [...phone.reminders.values()]
    .sort((a, b) => a.schedule.at.getTime() - b.schedule.at.getTime())
    .map(({ title, schedule: { at } }) => `${at.getDate()} ${at.toTimeString().slice(0, 5)} ${title}`)

const confirm = vi.fn<(question: string) => boolean>(() => true)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  newPhone()
  confirm.mockReset()
  vi.stubGlobal('confirm', confirm)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the Habits page', () => {
  it('adds a habit with its own days and times a day', async () => {
    await open('/habits', [])
    expect(await screen.findByText('No habits yet')).toBeTruthy()
    fireEvent.click(await button('New Habit'))
    const add = sheet('New Habit').getByRole('button', { name: 'Add' }) as HTMLButtonElement
    expect(add.disabled).toBe(true) // it needs a name

    type('Habit name', ' Meditate ')
    type('Emoji', '🧘')
    fireEvent.click(await button('More times a day'))
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const toggle = (names: string[]) => names.forEach((name) => fireEvent.click(screen.getByRole('checkbox', { name })))
    toggle(days)
    fireEvent.click(add)
    expect(screen.getByRole('alert').textContent).toBe('Pick at least one day.')
    expect(saved('habits')).toEqual([])
    toggle(['Monday', 'Friday'])
    fireEvent.click(add)

    expect((await button(/Meditate/)).textContent).toContain('2 a day · Mon, Fri')
    expect(screen.queryByRole('dialog')).toBeNull()
    await savedHabits([{ id: expect.any(String), name: 'Meditate', emoji: '🧘', dailyTarget: 2, days: 0b0100010, archived: false, createdAt: NOW.toISOString(), checks: [] }])
    expect(LocalNotifications.requestPermissions).not.toHaveBeenCalled() // no reminder, nothing to ask for
  })

  it('fills in a new habit from a suggestion', async () => {
    await open('/habits', [])
    fireEvent.click(await button('New Habit'))
    fireEvent.click(await button('💧 Water'))
    expect((screen.getByLabelText('Habit name') as HTMLInputElement).value).toBe('Water')
    fireEvent.click(await button('Add'))
    expect((await button(/Water/)).textContent).toContain('8 a day · Every day')
  })

  it('edits a habit and keeps its history; Cancel changes nothing', async () => {
    await open('/habits', [READ])
    const row = await button(/Read/)
    expect(row.textContent).toContain('2-day streak3 of 4 days') // Tuesday was missed
    fireEvent.click(row)
    type('Habit name', 'Something else')
    fireEvent.click(await button('Cancel'))
    expect(await button(/Read/)).toBeTruthy()
    expect(saved('habits')).toEqual([READ])

    fireEvent.click(await button(/Read/))
    expect((screen.getByLabelText('Habit name') as HTMLInputElement).value).toBe('Read')
    type('Habit name', 'Read 10 pages')
    fireEvent.click(await button('Save'))
    expect((await button(/Read 10 pages/)).textContent).toContain('2-day streak')
    await savedHabits([{ ...READ, name: 'Read 10 pages' }])

    // Twice a day from today on: the days before were done with once.
    fireEvent.click(await button(/Read 10 pages/))
    fireEvent.click(await button('More times a day'))
    fireEvent.click(await button('Save'))
    await waitFor(async () => expect((await button(/Read 10 pages/)).textContent).toContain('2 a day · Every day2-day streak3 of 4 days'))
    await savedHabits([{ ...READ, name: 'Read 10 pages', dailyTarget: 2, before: [{ until: day(18), dailyTarget: 1, days: 127 }] }])
  })

  it('archives a habit, which takes it off Time Out but keeps its history, and brings it back', async () => {
    await open('/habits', [READ, WATER])
    fireEvent.click(await button(/Read/))
    fireEvent.click(await button(/^Archive/))
    expect(await screen.findByRole('heading', { name: 'Archived' })).toBeTruthy()
    await savedHabits([{ ...READ, archived: true }, WATER])
    fireEvent.click(screen.getByRole('button', { name: TIME_OUT ? 'Time Out' : 'Habits' }))
    expect(await button(/^Water:/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Read:/ })).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Edit' }))
    fireEvent.click(await button(/Read/))
    fireEvent.click(await button('Bring Back'))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull())
    expect((await button(/Read/)).textContent).toContain('2-day streak')
    await savedHabits([READ, WATER])
  })

  it('deletes a habit and its history, only once you confirm', async () => {
    await open('/habits', [READ, WATER])
    fireEvent.click(await button(/Read/))
    confirm.mockReturnValueOnce(false)
    fireEvent.click(await button('Delete'))
    expect(confirm).toHaveBeenLastCalledWith('Delete Read and its history?')
    expect(saved('habits')).toEqual([READ, WATER])
    fireEvent.click(await button('Delete'))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Read/ })).toBeNull())
    expect(await button(/Water/)).toBeTruthy()
    await savedHabits([WATER])
  })
})

describe('reminders', () => {
  it('asks for permission with the first one, then reminds you on each of its days for a week, until cleared', async () => {
    await open('/habits', [{ ...READ, days: 0b0111110 }])
    fireEvent.click(await button(/Read/))
    expect(LocalNotifications.requestPermissions).not.toHaveBeenCalled()
    type(/^Reminder/, '08:30')
    fireEvent.click(await button('Save'))
    // Weekdays from today, Friday, to Thursday.
    await waitFor(() => expect(reminders()).toEqual(['18', '21', '22', '23', '24'].map((n) => `${n} 08:30 📖 Read`)))
    expect(LocalNotifications.requestPermissions).toHaveBeenCalled()

    fireEvent.click(await button(/Read/))
    expect((screen.getByLabelText(/^Reminder/) as HTMLInputElement).value).toBe('08:30')
    fireEvent.click(await button('Clear'))
    fireEvent.click(await button('Save'))
    await waitFor(() => expect(reminders()).toEqual([]))
  })

  it("saves the habit without reminders when notifications aren't allowed", async () => {
    LocalNotifications.requestPermissions.mockResolvedValue({ display: 'denied' })
    await open('/habits', [])
    fireEvent.click(await button('New Habit'))
    type('Habit name', 'Stretch')
    type(/^Reminder/, '08:30')
    fireEvent.click(await button('Add'))
    expect(await button(/Stretch/)).toBeTruthy()
    await waitFor(() => expect(LocalNotifications.requestPermissions).toHaveBeenCalled())
    await savedHabits([expect.objectContaining({ name: 'Stretch' })])
    expect(reminders()).toEqual([])
  })

  it.each([
    ['deleted', 'Delete'],
    ['archived', /^Archive/],
  ])('stop once the habit is %s', async (_, action) => {
    await open('/habits', [READ, WATER], { read: '08:30', water: '09:00' })
    await waitFor(() => expect(reminders()).toHaveLength(14))
    fireEvent.click(await button(/Read/))
    fireEvent.click(await button(action))
    await waitFor(() => expect(reminders()).toHaveLength(7))
    expect(reminders().every((r) => r.endsWith('💧 Water'))).toBe(true)
  })

  it("skip today's once it's checked off on Time Out, and come back when it's taken back", async () => {
    await open('/timeout', [READ], { read: '08:30' })
    await waitFor(() => expect(reminders()[0]).toBe('18 08:30 📖 Read'))
    fireEvent.click(await button(/^Read: not done/))
    await waitFor(() => expect(reminders()[0]).toBe('19 08:30 📖 Read'))
    fireEvent.click(await button(/^Read: done/))
    await waitFor(() => expect(reminders()[0]).toBe('18 08:30 📖 Read'))
  })
})

describe("today's habits on Time Out", () => {
  it('starts one from a suggestion', async () => {
    await open('/timeout', [])
    fireEvent.click(await button('👟 10k steps'))
    expect(await button('10k steps: not done. Tap to check off.')).toBeTruthy()
    await savedHabits([expect.objectContaining({ name: '10k steps', dailyTarget: 1, days: 127 })])
  })

  it('checks one off, which adds to its streak, and takes it back', async () => {
    await open('/timeout', [READ])
    const habit = await button('Read: not done. Tap to check off.')
    expect(habit.textContent).toContain('2-day streak')
    fireEvent.click(habit)
    expect((await button('Read: done. Tap to start over.')).textContent).toContain('3-day streak')
    await savedHabits([{ ...READ, checks: done(14, 16, 17, 18) }])

    fireEvent.click(await button('Read: done. Tap to start over.'))
    expect((await button('Read: not done. Tap to check off.')).textContent).toContain('2-day streak')
    await savedHabits([READ])
  })

  it('counts up to a target, takes one back, and starts over past it', async () => {
    await open('/timeout', [WATER])
    fireEvent.click(await button('Water: 0 of 3. Tap to check off.'))
    fireEvent.click(await button('Water: 1 of 3. Tap to check off.'))
    fireEvent.click(await button('One less Water'))
    await savedHabits([{ ...WATER, checks: [{ date: day(18), count: 1 }] }])
    fireEvent.click(await button('Water: 1 of 3. Tap to check off.'))
    fireEvent.click(await button('Water: 2 of 3. Tap to check off.'))
    await savedHabits([{ ...WATER, checks: [{ date: day(18), count: 3 }] }])
    fireEvent.click(await button('Water: 3 of 3. Tap to start over.'))
    expect(await button('Water: 0 of 3. Tap to check off.')).toBeTruthy()
    await savedHabits([WATER])
  })

  it("lists only what's due today", async () => {
    await open('/timeout', [{ ...READ, days: 0b0000010 }]) // Mondays
    expect(await screen.findByText('No habits due today.')).toBeTruthy()
  })

  it('shows a habit as not done, with why, when the check-off could not be saved', async () => {
    await open('/timeout', [READ])
    phone.full = 'habits'
    fireEvent.click(await button(/^Read: not done/))
    expect((await screen.findByRole('alert')).textContent).toBe('No space left on device')
    expect(await button(/^Read: not done/)).toBeTruthy()
    expect(saved('habits')).toEqual([READ])
  })

  // Regression: a habit checked off stayed checked off the next day (with no reminder) while Time Out was left open.
  it('starts the new day unchecked when the app is left open overnight', async () => {
    const timers = vi.spyOn(window, 'setInterval')
    await open('/timeout', [READ, WATER], { read: '08:30' })
    fireEvent.click(await button(/^Read: not done/))
    fireEvent.click(await button(/^Water: 0 of 3/))
    expect(await button(/^Read: done/)).toBeTruthy()

    vi.setSystemTime(new Date(2026, 11, 19, 7))
    act(() => timers.mock.calls.forEach(([tick, ms]) => ms === 60_000 && (tick as () => void)()))
    expect((await button('Read: not done. Tap to check off.')).textContent).toContain('3-day streak')
    expect(await button('Water: 0 of 3. Tap to check off.')).toBeTruthy()
    await waitFor(() => expect(reminders()[0]).toBe('19 08:30 📖 Read'))

    fireEvent.click(await button(/^Read: not done/))
    await savedHabits([{ ...READ, checks: done(14, 16, 17, 18, 19) }, { ...WATER, checks: [{ date: day(18), count: 1 }] }])
  })
})
