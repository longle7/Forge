// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { get } from './store'
import { openApp } from './testUi'
import { at, onPhone, saved, tap } from './pages/workouts.testutil'
import { saveUnit } from './units'

const BENCH = 1
const OLD = { id: 'old', exerciseId: BENCH, date: '2026-11-01', weight: 205, reps: 1 }
const SQUAT_MAX = { id: 'squat', exerciseId: 14, date: '2026-11-01', weight: 315, reps: 1 }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(at('2026-12-17', 12)))
})
afterEach(() => vi.useRealTimers())

const open = async (seed: () => void = () => saved('maxes', [OLD, SQUAT_MAX])) => {
  await openApp(`/workouts/exercises/${BENCH}`, { seed })
  await screen.findByRole('button', { name: 'Add Tested Max' })
}
const sheet = () => within(screen.getByRole('dialog'))
const fill = (label: string | RegExp, value: string) => fireEvent.change(sheet().getByLabelText(label), { target: { value } })
const save = () => fireEvent.click(sheet().getByRole('button', { name: 'Save' }))
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const listed = () => within(screen.getByRole('heading', { name: 'Tested maxes' }).parentElement!).getAllByRole('button').slice(0, -1).map((row) => row.textContent)

it('adds a tested max for some reps on a day, which counts toward your estimated max', async () => {
  await open()
  expect(listed()).toEqual(['205 lbNov 1'])
  tap('button', 'Add Tested Max')
  fill(/^Weight/, '210')
  fireEvent.click(sheet().getByRole('button', { name: 'More reps' }))
  fireEvent.click(sheet().getByRole('button', { name: 'More reps' }))
  expect(sheet().getByText("That's about 231 lb for one rep.")).toBeTruthy()
  fill('Day', '2026-12-12')
  save()

  await closed()
  await waitFor(() => expect(listed()).toEqual(['210 lb × 3Dec 12', '205 lbNov 1']))
  expect(onPhone('maxes')).toEqual([OLD, SQUAT_MAX, { id: expect.any(String), exerciseId: BENCH, date: '2026-12-12', weight: 210, reps: 3 }])
  expect(screen.getByText('tested Dec 12').parentElement!.textContent).toBe('Est. 1-rep max231 lbtested Dec 12')
})

it('changes a tested max in place', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: /^205 lb/ }))
  expect((sheet().getByLabelText(/^Weight/) as HTMLInputElement).value).toBe('205')
  fill(/^Weight/, '215')
  save()
  await closed()
  await waitFor(() => expect(listed()).toEqual(['215 lbNov 1']))
  expect(onPhone('maxes')).toEqual([{ ...OLD, weight: 215 }, SQUAT_MAX])
})

it('deletes a tested max only once you confirm', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: /^205 lb/ }))
  vi.stubGlobal('confirm', () => false)
  tap('button', 'Delete')
  expect(get('maxes')).toEqual([OLD, SQUAT_MAX])
  expect(screen.getByRole('dialog', { name: 'Tested Max' })).toBeTruthy()

  vi.stubGlobal('confirm', () => true)
  tap('button', 'Delete')
  await closed()
  await waitFor(() => expect(listed()).toEqual([]))
  expect(onPhone('maxes')).toEqual([SQUAT_MAX])
})

it("won't save one with no weight or a day still to come, and Cancel saves nothing", async () => {
  await open()
  tap('button', 'Add Tested Max')
  save()
  expect(sheet().getByRole('alert').textContent).toBe('Enter the weight in pounds.')
  fill(/^Weight/, '225')
  fill('Day', '2026-12-18')
  save()
  expect(screen.getByRole('dialog', { name: 'Add Tested Max' })).toBeTruthy()
  fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }))
  await closed()
  expect(get('maxes')).toEqual([OLD, SQUAT_MAX])
})

it('shows a max typed in kg as that same kg, listed and opened again', async () => {
  await open(() => saveUnit('kg'))
  tap('button', 'Add Tested Max')
  fill(/^Weight/, '102,5')
  save()
  await closed()
  await waitFor(() => expect(listed()).toEqual(['102.5 kgDec 17']))
  expect(onPhone('maxes')[0].weight).toBe(226) // pounds
  tap('button', /^102.5 kg/)
  expect((sheet().getByLabelText(/^Weight/) as HTMLInputElement).value).toBe('102.5')
  save()
  await closed()
  expect(onPhone('maxes')[0].weight).toBe(226)
})
