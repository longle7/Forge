// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COLLECTIONS, get, openStore } from './store'
import { newPhone, phone, putData, Share } from './testPhone'
import { openApp } from './testUi'
import { TIME_OUT } from './timeout'

// The iPhone app: collections are files in its Data folder, and a backup goes to the share sheet as a file.
vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./testPhone'))
vi.mock('@capacitor/share', () => import('./testPhone'))

const TODAY = '2026-12-18'
const at = (hour: number) => new Date(2026, 11, 18, hour).toISOString()
const sets = [{ exerciseId: 1, weight: 135, reps: 8 }, { exerciseId: 10_000, weight: 22.05, reps: 12, kind: 'drop' }]
const goals = { unlockAfterWorkout: true, unlockAfterMeals: 2, unlockAfterWeighIn: false, unlockAfterHabits: true }
const food = { name: 'Café au lait 🥛', serving: '1 cup', servings: 1.5, calories: 120, protein: 6, carbs: 9, fat: 5, fiber: null, sodium: 80 }

/** Something in every collection. */
const MINE = {
  exercises: [{ id: 10_000, name: 'Zercher Squat', muscleGroup: 'Legs', isCustom: true }],
  workouts: [{ id: 'w1', name: 'Leg "Day", heavy', startedAt: at(9), finishedAt: at(10), sets, source: 'forge' }],
  profile: { sex: 'female', birthYear: 1994, heightIn: 64, startWeight: 150, activity: 'active', goal: 'maintain', pace: 0, calorieGoal: 2150, proteinGoal: 120, carbsGoal: 230, fatGoal: 67, ...goals },
  plan: [{ dayOfWeek: 5, name: 'Leg Day', createdAt: at(8), exercises: [{ exerciseId: 1, sets: 3, reps: 8 }] }],
  habits: [{ id: 'h1', name: 'Water', emoji: '💧', dailyTarget: 8, days: 127, archived: false, createdAt: at(1), checks: [{ date: TODAY, count: 3 }] }],
  weighIns: [{ date: TODAY, weight: 151.4 }],
  activity: [{ date: TODAY, kcal: 420 }],
  maxes: [{ id: 'm1', exerciseId: 1, date: TODAY, weight: 185, reps: 1 }],
  foodLog: [{ id: 'f1', date: TODAY, meal: 'breakfast', source: 'manual', ...food }],
  savedMeals: [{ id: 's1', name: 'Usual breakfast', items: [food] }],
  routines: [{ id: 'r1', name: 'Legs A', sets }],
  timeoutPlans: [{ id: 'p1', name: 'Social', goals, dailyLimitMinutes: 45, appCount: 3 }],
}
/** What another phone has. */
const THEIRS = { weighIns: [{ date: '2026-12-01', weight: 200 }], habits: [{ ...MINE.habits[0], id: 'other', name: 'Read' }] }

const all = () => Object.fromEntries(COLLECTIONS.map((name) => [name, get(name)]))
/** Everything, as at the next launch: read from the phone's files again. */
const afterRelaunch = async () => {
  await openStore()
  return all()
}
const open = (data: object) => openApp('/settings', { seed: () => putData(data) })
const button = (name: string | RegExp) => screen.findByRole('button', { name })

/** Back Up All Data, to the file handed to the share sheet. */
async function backUp(): Promise<File> {
  fireEvent.click(await button('Back Up All Data'))
  await waitFor(() => expect(Share.share).toHaveBeenCalled())
  const [name] = Share.share.mock.lastCall![0].files!
  return new File([Uint8Array.from(atob(phone.files.get(name)!), (c) => c.charCodeAt(0))], name)
}

/** Restore from Backup, choosing `file` in the picker it opens. */
async function restore(file: File) {
  const picker = document.querySelector<HTMLInputElement>('input[type=file]')!
  const opened = vi.fn()
  picker.addEventListener('click', opened, { once: true })
  fireEvent.click(await button('Restore from Backup'))
  expect(opened).toHaveBeenCalled()
  fireEvent.change(picker, { target: { files: [file] } })
}

const confirm = vi.fn<(question: string) => boolean>(() => true)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 22)) // late enough to be tomorrow in UTC in the Americas
  newPhone()
  confirm.mockReset()
  vi.stubGlobal('confirm', confirm)
})
afterEach(() => vi.useRealTimers())

describe('Back Up and Restore', () => {
  it('moves everything to another phone: the file Back Up makes restores to the same data, replacing what was there', async () => {
    const { unmount } = await open(MINE)
    const file = await backUp()
    expect(file.name).toBe('forge-backup-2026-12-18.json')
    unmount()

    newPhone()
    await open(THEIRS)
    expect((await screen.findByRole('link', { name: /Goals/ })).textContent).toContain('Not set')
    await restore(file)
    expect(await screen.findByText('Your backup was restored.')).toBeTruthy()
    expect(all()).toEqual(MINE)
    expect(await afterRelaunch()).toEqual(MINE)

    // It asked first, with the day the backup was made, and the screens behind it show the restored data.
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.lastCall![0]).toMatch(/^Replace everything on this phone.*18.*2026.*can't be undone/)
    expect(screen.getByRole('link', { name: /Goals/ }).textContent).toContain('2,150 kcal')
    fireEvent.click(screen.getByRole('link', { name: TIME_OUT ? 'Time Out' : 'Habits' }))
    expect(await screen.findByRole('button', { name: /^Water: 3 of 8/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Read/ })).toBeNull()
  })

  it('changes nothing when you cancel, and the same file can be chosen again', async () => {
    await open(MINE)
    const file = await backUp()
    fireEvent.click(screen.getByRole('link', { name: 'Home' }))
    fireEvent.click(await button(/^Weight/))
    fireEvent.change(within(screen.getByRole('dialog', { name: 'Log Weight' })).getByRole('textbox'), { target: { value: '149' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(get('weighIns')).toEqual([{ date: TODAY, weight: 149 }]))
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }))

    confirm.mockReturnValueOnce(false)
    await restore(file)
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    await waitFor(async () => expect((await button('Restore from Backup') as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByText('Your backup was restored.')).toBeNull()
    expect(await afterRelaunch()).toEqual({ ...MINE, weighIns: [{ date: TODAY, weight: 149 }] })

    await restore(file)
    expect(await screen.findByText('Your backup was restored.')).toBeTruthy()
    expect(await afterRelaunch()).toEqual(MINE)
  })

  // Just now, but from a newer Forge.
  const newer = JSON.stringify({ forgeBackup: 2, date: at(12), data: {} })
  it.each([
    ['a backup cut off partway', (backup: string) => backup.slice(0, -20), /isn't a Forge backup, or it's damaged\. Nothing was changed/],
    ["another app's file", () => '{"version":3,"workouts":[]}', /isn't a Forge backup/],
    ['a spreadsheet', () => 'date,weight_lb\r\n2026-12-18,150\r\n', /isn't a Forge backup/],
    ['a backup from a newer Forge', () => newer, /newer version of Forge\. Update Forge.*Nothing was changed/],
  ])('says why %s can\'t be restored, without asking, and changes nothing', async (_, text, why) => {
    await open(MINE)
    const good = await (await backUp()).text()
    await restore(new File([text(good)], 'file.json'))
    expect((await screen.findByRole('alert')).textContent).toMatch(why)
    expect(confirm).not.toHaveBeenCalled()
    expect(screen.queryByText('Your backup was restored.')).toBeNull()
    expect(await afterRelaunch()).toEqual(MINE)
  })

  it('changes nothing when the phone has no room for the backup, says so, and restores once there is room', async () => {
    const { unmount } = await open(MINE)
    const file = await backUp()
    unmount()
    newPhone()
    await open(THEIRS)
    const before = all()

    phone.full = 'restore'
    await restore(file)
    expect((await screen.findByRole('alert')).textContent).toBe('No space left on device')
    expect(screen.queryByText('Your backup was restored.')).toBeNull()
    expect(all()).toEqual(before)
    expect(await afterRelaunch()).toEqual(before)

    phone.full = undefined
    await restore(file)
    expect(await screen.findByText('Your backup was restored.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await afterRelaunch()).toEqual(MINE)
  })

  it("says when a backup couldn't be made, but not when you close the share sheet", async () => {
    await open(MINE)
    Share.share.mockRejectedValueOnce(new Error('Share canceled'))
    await backUp()
    await waitFor(async () => expect((await button('Back Up All Data') as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByRole('alert')).toBeNull()

    phone.full = 'forge-backup'
    fireEvent.click(await button('Back Up All Data'))
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't back up your data. Please try again.")
  })
})
