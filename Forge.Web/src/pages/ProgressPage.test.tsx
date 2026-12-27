// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type { Habit } from '../api'
import { addDays, parseDate, weekday } from '../dates'
import { expectNoBadNumbers, food, planned, PROFILE, saved, settled, TODAY, workout, YESTERDAY } from '../seed.testutil'
import type { Data } from '../store'
import { get } from '../store'
import { openApp } from '../testUi'

// React reports a repeated key and NaN in an attribute here, and neither shows on the page.
let errors: MockInstance<typeof console.error>
beforeEach(() => void (errors = vi.spyOn(console, 'error').mockImplementation(() => {})))
afterEach(() => {
  cleanup() // before a failure here can skip it
  expect(errors.mock.calls.map((call) => call.join(' ')).filter((text) => !text.includes('act('))).toEqual([])
  errors.mockRestore()
})

const RANGES = ['4 Weeks', '3 Months', 'Year']
const range = async (name: string) => {
  fireEvent.click(screen.getByRole('radio', { name }))
  await settled()
}
/** The cards on the page, by title. */
const cards = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const card = (title: string) => screen.getByRole('heading', { level: 2, name: title }).parentElement!.parentElement!
/** A stat's number and the line under it. */
const stat = (title: string, label: string) => {
  const box = within(card(title)).getByText(label).parentElement!
  return [...box.children].slice(1).map((line) => line.textContent)
}
/** "Show as a table" under a chart. */
const table = (name: string) => within(screen.getByRole('table', { name, hidden: true })).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent))
const open = async (data: Partial<Data>) => {
  await openApp('/progress', { seed: saved(data) })
  await screen.findByRole('heading', { level: 1, name: 'Progress' })
  await settled()
}
const daysBack = (count: number) => Array.from({ length: count }, (_, i) => addDays(TODAY, i - count + 1)) // through today

describe('with no data', () => {
  it('says so once, offers a workout and a weigh-in, and shows no empty charts, whatever the range', async () => {
    await open({})
    for (const name of RANGES) {
      await range(name)
      expect(cards()).toEqual(['Weight'])
      expect(screen.getByText('No workouts yet')).toBeTruthy()
      expectNoBadNumbers()
    }
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Start Workout' }).getAttribute('href')).toBe('/workouts')

    fireEvent.click(screen.getByRole('button', { name: 'Log Weight' }))
    const sheet = screen.getByRole('dialog', { name: 'Log Weight' })
    fireEvent.change(within(sheet).getByRole('textbox'), { target: { value: '180' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('180 lb on Dec 18')).toBeTruthy() // no chart of one point
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(get('weighIns')).toEqual([{ date: TODAY, weight: 180 }])
    expectNoBadNumbers()
  })

  it('has nothing broken with goals and a plan made today, before anything is logged', async () => {
    await open({ profile: { ...PROFILE, goalWeight: 170 }, plan: [planned(5, 'Push Day', TODAY)] })
    for (const name of RANGES) {
      await range(name)
      expect(cards()).toEqual(['Weight', 'Sticking to the plan', 'Training calendar'])
      expect(stat('Sticking to the plan', 'Done as planned')).toEqual(['–', 'counts from your first planned day'])
      expect(stat('Sticking to the plan', 'Streak')[0]).toBe('0')
      // 10 lb at the pound a week you planned: 10 weeks.
      expect(card('Weight').textContent).toContain('Goal 170 lb · 10 lb to go, about Feb 26, 2027 at your planned pace')
      expectNoBadNumbers()
    }
  })
})

describe('with one of everything', () => {
  it('shows it in every range, with no trend made up from one point', async () => {
    await open({ profile: PROFILE, workouts: [workout('w', YESTERDAY)], foodLog: [food('f', { date: YESTERDAY, calories: 2100, protein: 150 })], weighIns: [{ date: YESTERDAY, weight: 180 }] })
    for (const name of RANGES) {
      await range(name)
      expect(card('Weight').textContent).toContain('180 lb on Dec 17')
      expect(stat('Calories', 'Average a day')).toEqual(['2,100 kcal', 'goal 2,200'])
      expect(stat('Calories', 'Protein a day')).toEqual(['150 g', '1 day logged'])
      expect(stat('Calories', 'On target')).toEqual(['1 of 1 day', 'within 10% of your goal'])
      // 135 lb × 8 is about a 171 lb max; one workout has no change to show.
      const bench = within(card('Strength')).getByRole('link', { name: /^Bench Press \(Barbell\)/ })
      expect(bench.textContent).toBe('Bench Press (Barbell)171 lb')
      expect(bench.getAttribute('href')).toBe('/workouts/exercises/1')
      expect(cards()).not.toContain('Personal records') // nothing to beat yet
      expect(card('Achievements').textContent).toContain('First workout')
      expectNoBadNumbers()
    }
    await range('4 Weeks')
    // Three sets in 4 weeks round to 1 a week.
    expect(screen.getByRole('img', { name: 'Working sets a week: Chest 1, Back 0, Legs 0, Shoulders 0, Arms 0, Core 0' })).toBeTruthy()
    expect(table('Calories')).toEqual([['Dec 17', '2,100 kcal']])
  })

  it('takes a lift with no weight, and a run with no distance by an exercise since deleted', async () => {
    await open({ workouts: [workout('w', YESTERDAY, { sets: [{ exerciseId: 6, weight: 0, reps: 12 }, { exerciseId: 999, weight: 0, reps: 0, durationSeconds: 600 }] })] })
    for (const name of RANGES) {
      await range(name)
      expect(cards()).toContain('Achievements')
      expect(cards()).not.toContain('Strength') // nothing to work a max out from
      expectNoBadNumbers()
    }
  })
})

describe('with months of data', () => {
  // 400 days, through today: losing 0.1 lb and eating 2,100 kcal a day (2,600 on Sundays), pushing Monday and Friday
  // with 5 lb more on the bar every 4 weeks, planned all along.
  const days = daysBack(400)
  const training = days.filter((day) => [1, 5].includes(weekday(day)))
  const months: Partial<Data> = {
    profile: { ...PROFILE, goalWeight: 170 },
    plan: [planned(1, 'Push Day', days[0]), planned(5, 'Push Day', days[0])],
    weighIns: days.map((date, i) => ({ date, weight: Math.round((220 - i * 0.1) * 10) / 10 })),
    foodLog: days.map((date, i) => food(`f${i}`, { date, calories: weekday(date) === 0 ? 2600 : 2100, protein: 150 })),
    workouts: training.map((day, i) => workout(`w${i}`, day, { sets: Array.from({ length: 6 }, () => ({ exerciseId: 1, weight: 100 + 5 * Math.floor(i / 8), reps: 5 })) })),
    habits: [{ id: 'h', name: 'Walk', emoji: '🚶', dailyTarget: 1, days: 127, archived: false, createdAt: parseDate(days[0]).toISOString(), checks: days.slice(-10).map((date) => ({ date, count: 1 })) } satisfies Habit],
  }

  it('sums up each range, and the numbers agree with it', async () => {
    await open(months)
    expect(cards()).toEqual(['Weight', 'Sticking to the plan', 'Training calendar', 'Habit streaks', 'Calories', 'Strength', 'Muscles', 'Personal records', 'Achievements'])

    expect(stat('Weight', 'Latest')).toEqual(['180.1 lb', 'Dec 18'])
    expect(stat('Weight', 'Change, 4 weeks')).toEqual(['−2.7 lb', 'since Nov 21'])
    // 101 days at 0.7 lb a week, give or take a rounding.
    expect(card('Weight').textContent).toMatch(/Goal 170 lb · 10\.1 lb to go, about Mar (29|30), 2027 at this pace/)
    expect(stat('Sticking to the plan', 'Done as planned')).toEqual(['100%', '8 of 8, 4 weeks'])
    expect(card('Habit streaks').textContent).toContain('10-day streak')
    expect(card('Habit streaks').textContent).toContain('10 of 28 days')
    // 4 Sundays in 28 days, off target; today isn't over, so it doesn't count.
    expect(stat('Calories', 'Average a day')[0]).toBe('2,171 kcal')
    expect(stat('Calories', 'On target')).toEqual(['23 of 27 days', '4 in a row'])
    expect(screen.getByRole('img', { name: /^Working sets a week: Chest 12, Back 0/ })).toBeTruthy()
    // On the body, the chest is shaded as the key's 10–20, and every other muscle as None.
    const shades = new Set([...screen.getByRole('img', { name: /^Working sets/ }).querySelectorAll('path')].map((path) => path.style.fill))
    const key = (label: string) => screen.getByText(label).querySelector('span')!.style.background
    expect(shades).toEqual(new Set([key('10–20'), key('None')]))
    expect(table('Weigh-ins')).toHaveLength(28)
    expect(table('Calories').slice(0, 2)).toEqual([['Dec 18', '2,100 kcal'], ['Dec 17', '2,100 kcal']])
    expectNoBadNumbers()

    await range('3 Months')
    expect(stat('Weight', 'Change, 3 months')[0]).toBe('−9 lb')
    expect(stat('Sticking to the plan', 'Done as planned')).toEqual(['100%', '26 of 26, 3 months'])
    expect(table('Calories')[1]).toEqual(['Dec 7', '2,171 kcal']) // a whole week's average
    expectNoBadNumbers()

    await range('Year')
    expect(stat('Weight', 'Change, year')[0]).toBe('−36.4 lb')
    expect(stat('Calories', 'Protein a day')).toEqual(['150 g', '365 days logged'])
    // Last December's bar and this one's, told apart.
    expect(table('Calories')).toHaveLength(13)
    expect([table('Calories')[0][0], table('Calories')[12][0]]).toEqual(['Dec', "Dec '25"])
    expectNoBadNumbers()

    await range('4 Weeks')
    expect(table('Calories')).toHaveLength(28)
  })

  it('reads out each point of a chart with the arrow keys', async () => {
    await open(months)
    const chart = screen.getByRole('group', { name: /^Weight over the last 4 weeks/ })
    const press = (key: string) => {
      fireEvent.keyDown(chart, { key })
      return within(chart).queryByRole('status')?.textContent
    }
    expect(press('ArrowLeft')).toBe('180.2 lbDec 17')
    expect(press('ArrowRight')).toBe('180.1 lbDec 18')
    expect(press('ArrowRight')).toBe('180.1 lbDec 18') // stops at the last
    expect(press('Home')).toBe('182.8 lbNov 21')
    expect(press('Escape')).toBeUndefined()
  })

  // Regression: a bar chart stayed on the bar you touched first. A finger's moves all go to the element it came down on.
  it.each(['Weight', 'Calories'])("%s's chart follows a finger along it", async (title) => {
    await open(months)
    const chart = card(title).querySelector('svg[viewBox="0 0 320 170"]')!
    chart.getBoundingClientRect = () => ({ left: 0, width: 320 }) as DOMRect // jsdom has no layout
    const touched = chart.querySelector('rect')!
    const at = (clientX: number) => ({ clientX, pointerType: 'touch' })
    const readout = () => within(chart.parentElement!).getByRole('status').textContent
    fireEvent.pointerEnter(touched, at(40))
    fireEvent.pointerDown(touched, at(40))
    expect(readout()).toContain('Nov 21')
    fireEvent.pointerMove(touched, at(308))
    expect(readout()).toContain('Dec 18')
    fireEvent.pointerMove(touched, at(400)) // past the end
    expect(readout()).toContain('Dec 18')
    fireEvent.pointerLeave(touched, at(400))
    expect(readout()).toContain('Dec 18') // stays after the finger lifts
  })

  // Regression: after a slide along a year's line, 4 Weeks crashed the page. The chart was still reading a point past the
  // end of the new ones. The other way, it went on to read another day.
  it.each([['Year', '4 Weeks'], ['4 Weeks', 'Year']])('stops reading a point when the range goes from %s to %s', async (from, to) => {
    await open(months)
    await range(from)
    const chart = card('Weight').querySelector('svg[viewBox="0 0 320 170"]')!
    chart.getBoundingClientRect = () => ({ left: 0, width: 320 }) as DOMRect // jsdom has no layout
    fireEvent.pointerDown(chart.querySelector('rect')!, { clientX: 300, pointerType: 'touch' })
    const readout = () => within(card('Weight')).queryByRole('status')
    expect(readout()).toBeTruthy()
    await range(to)
    expect(readout()).toBeNull()
    await range(from)
    expect(readout()).toBeNull()
  })

  it('shows months in kilograms too', async () => {
    localStorage.clear()
    await openApp('/progress', {
      seed: () => {
        localStorage.setItem('forge.units', '"kg"')
        saved(months)()
      },
    })
    await screen.findByText('Latest')
    expect(stat('Weight', 'Latest')[0]).toBe('81.7 kg')
    expect(table('Weigh-ins')[0]).toEqual(['Dec 18', '81.7 kg'])
    for (const name of RANGES) {
      await range(name)
      expect(card('Weight').textContent).not.toContain('lb')
      expectNoBadNumbers()
    }
  })
})

describe('the training calendar', () => {
  const calendar = () => within(card('Training calendar'))

  it('opens the workout of the day you tap', async () => {
    await open({ workouts: [workout('leg', '2026-12-15', { name: 'Leg Day' }), workout('push', YESTERDAY, { hour: 23 })] })
    expect(calendar().getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual(['Tue, Dec 15: trained', 'Yesterday: trained'])
    fireEvent.click(calendar().getByRole('link', { name: 'Tue, Dec 15: trained' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Leg Day' })).toBeTruthy()
    expect(window.location.pathname).toBe('/workouts/history/leg')
  })

  it("opens a day with two workouts on that day's list", async () => {
    await open({ workouts: [workout('am', '2026-12-15', { name: 'Morning Lift' }), workout('pm', '2026-12-15', { name: 'Evening Lift', hour: 18 }), workout('push', YESTERDAY)] })
    fireEvent.click(calendar().getByRole('link', { name: 'Tue, Dec 15: trained' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Tuesday, December 15' })).toBeTruthy()
    const list = await within(screen.getByRole('main')).findAllByRole('link', { name: /Lift|Push/ })
    expect(list.map((link) => link.getAttribute('href'))).toEqual(['/workouts/history/pm', '/workouts/history/am'])
  })

  it('goes back through the months, each with its own days, and not past this one', async () => {
    await open({ plan: [planned(1, 'Push Day', '2026-11-16')], workouts: [workout('nov', '2026-11-16'), workout('extra', '2026-11-30', { name: 'Nov 30' }), workout('dec', '2026-12-01', { name: 'Dec 1' })] })
    expect(calendar().getByText('December 2026')).toBeTruthy()
    const next = calendar().getByRole('button', { name: 'Next month' }) as HTMLButtonElement
    expect(next.disabled).toBe(true)
    expect(calendar().getByLabelText('Tue, Dec 1: trained on a rest day').tagName).toBe('A')
    expect(calendar().getByLabelText('Mon, Dec 7: missed').tagName).toBe('SPAN') // nothing to open
    expect(calendar().getByLabelText('Mon, Dec 21: planned')).toBeTruthy()
    expect(calendar().getByLabelText('Today: rest day')).toBeTruthy()

    fireEvent.click(calendar().getByRole('button', { name: 'Previous month' }))
    expect(calendar().getByText('November 2026')).toBeTruthy()
    // A group of links and images, not a table: VoiceOver reads nothing in a table without rows.
    const days = within(calendar().getByRole('group', { name: 'Training days in November 2026' }))
    expect([...days.getAllByRole('link'), ...days.getAllByRole('img')]).toHaveLength(30)
    expect(calendar().getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual(['Mon, Nov 16: trained', 'Mon, Nov 30: trained'])
    expect(calendar().getByLabelText('Mon, Nov 9: no workout')).toBeTruthy() // before the plan
    fireEvent.click(calendar().getByRole('link', { name: 'Mon, Nov 30: trained' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Nov 30' })).toBeTruthy()
  })
})

it('shows no plan once every weekday is a rest day again, though its past is kept for streaks', async () => {
  const push = planned(1, 'Push Day', '2026-11-16')
  const workouts = [workout('w', '2026-12-08')]
  await open({ plan: [push], workouts })
  expect(cards()).toContain('Sticking to the plan')
  expect(card('Training calendar').textContent).toMatch(/missed/i) // what the dots mean

  cleanup()
  await open({ plan: [{ ...push, exercises: [], until: TODAY }], workouts })
  expect(cards()).not.toContain('Sticking to the plan')
  expect(card('Training calendar').textContent).not.toMatch(/missed/i)
  expect(within(card('Training calendar')).getByLabelText('Mon, Dec 7: no workout')).toBeTruthy()
  expect(within(card('Training calendar')).getByLabelText('Tue, Dec 8: trained')).toBeTruthy()

  cleanup()
  await open({ plan: [{ ...push, exercises: [], until: TODAY }] })
  expect(cards()).toEqual(['Weight'])
})

it('a weigh-in on Progress updates the chart at once', async () => {
  await open({ weighIns: [{ date: '2026-12-10', weight: 182 }, { date: YESTERDAY, weight: 181 }] })
  expect(stat('Weight', 'Change, 4 weeks')).toEqual(['−1 lb', 'since Dec 10'])
  fireEvent.click(screen.getByRole('button', { name: 'Log Weight' }))
  const sheet = screen.getByRole('dialog', { name: 'Log Weight' })
  fireEvent.change(within(sheet).getByRole('textbox'), { target: { value: '184' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(stat('Weight', 'Change, 4 weeks')).toEqual(['+2 lb', 'since Dec 10']))
  expect(table('Weigh-ins')).toEqual([['Dec 18', '184 lb'], ['Dec 17', '181 lb'], ['Dec 10', '182 lb']])
})

it('a sheet gives focus back to the button that opened it, saved or canceled', async () => {
  await open({ weighIns: [{ date: YESTERDAY, weight: 181 }] })
  const button = screen.getByRole('button', { name: 'Log Weight' })
  const sheet = () => within(screen.getByRole('dialog', { name: 'Log Weight' }))
  fireEvent.click(button) // doesn't focus it, as a tap in Safari doesn't
  fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }))
  expect(document.activeElement).toBe(button)

  button.blur()
  fireEvent.click(button)
  fireEvent.change(sheet().getByRole('textbox'), { target: { value: '180' } })
  fireEvent.click(sheet().getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(button)
})
