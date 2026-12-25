// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoodEntry } from './api'
import { describeMeal, scanLabel, type ScannedFood } from './claude'
import type { TextBox } from './labelParse'
import { BarcodeScanner, shrinkPhoto } from './photo'
import { food, fullPhone, reopenApp, saved } from './seed.testutil'
import { get } from './store'
import { openApp } from './testUi'

// The iPhone app: Apple Vision reads the label on the phone. Claude's calls are spied on; without a key they run for real
// (and stop at the missing key, before any request).
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), isNative: true }))
vi.mock('./photo', async (original) => ({
  ...(await original<typeof import('./photo')>()),
  shrinkPhoto: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })),
  BarcodeScanner: { scan: vi.fn(), readText: vi.fn() },
}))
vi.mock('./claude', async (original) => {
  const claude = await original<typeof import('./claude')>()
  return { ...claude, scanLabel: vi.fn(claude.scanLabel), describeMeal: vi.fn(claude.describeMeal) }
})

// What Vision reads off a granola bar's label, a line a box, top to bottom.
const boxes = (text: string): TextBox[] => text.split('\n').map((line, i) => ({ text: line, x: 0.1, y: 0.9 - i * 0.04, height: 0.03 }))
const CLEAR_LABEL = boxes(`Nutrition Facts
Serving size 1 bar (40g)
Calories 190
Total Fat 8g 10%
Sodium 95mg 4%
Total Carbohydrate 23g 8%
Dietary Fiber 1g 4%
Total Sugars 13g
Protein 2g`)
// Glare hid the fat and carbs: the phone can't vouch for it.
const GLARE_LABEL = boxes(`Nutrition Facts
Serving size 1 bar (40g)
Calories 190
Protein 2g`)
const FROM_CLAUDE: ScannedFood = { name: 'Granola bar', serving: '1 bar (40g)', calories: 190, protein: 2, carbs: 23, fat: 8, fiber: 1, sugar: 13, sodium: 95 }

const field = (sheet: HTMLElement, name: string) => (within(sheet).getByRole('textbox', { name }) as HTMLInputElement).value

async function open({ key = false, consent = true, foodLog = [] as FoodEntry[] } = {}) {
  await openApp('/calories/add?meal=snack', {
    seed: () => {
      saved({ foodLog })()
      if (key) localStorage.setItem('forge.claudeKey', 'sk-ant-test')
      if (consent) localStorage.setItem('forge.scanConsent', '2')
    },
  })
}
const choosePhoto = async () =>
  fireEvent.change(await screen.findByLabelText('Scan a Label: take or choose a photo'), { target: { files: [new File(['photo'], 'label.jpg', { type: 'image/jpeg' })] } })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 15, 30))
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('Scan a Label', () => {
  it('logs a label the phone read clearly, without Claude, even with a key', async () => {
    vi.mocked(BarcodeScanner.readText).mockResolvedValue({ boxes: CLEAR_LABEL })
    await open({ key: true })
    await choosePhoto()
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(field(sheet, 'kcal per serving')).toBe('190')
    expect(field(sheet, 'Carbs per serving')).toBe('23')
    expect(field(sheet, 'Fat per serving')).toBe('8')
    expect(scanLabel).not.toHaveBeenCalled()
    expect(vi.mocked(shrinkPhoto).mock.calls[0][1]).toBe(2048) // the phone reads a bigger copy than Claude would

    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Food name' }), { target: { value: 'Granola bar' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add to Snacks · 190 kcal' }))
    expect(await screen.findByRole('heading', { name: 'Snacks · 190 kcal' })).toBeTruthy()
    expect(get('foodLog')).toEqual([expect.objectContaining({ name: 'Granola bar', serving: '1 bar (40g)', calories: 190, carbs: 23, fat: 8, sodium: 95, meal: 'snack', date: '2026-12-18', source: 'label' })])
  })

  it("opens what the phone read to fix by hand when it isn't sure and there's no key", async () => {
    vi.mocked(BarcodeScanner.readText).mockResolvedValue({ boxes: GLARE_LABEL })
    await open()
    await choosePhoto()
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(field(sheet, 'kcal per serving')).toBe('190')
    expect(field(sheet, 'Fat per serving')).toBe('0') // missed: there to fill in
    expect(scanLabel).not.toHaveBeenCalled()
  })

  it("asks Claude when the phone isn't sure and there's a key", async () => {
    vi.mocked(BarcodeScanner.readText).mockResolvedValue({ boxes: GLARE_LABEL })
    vi.mocked(scanLabel).mockResolvedValueOnce(FROM_CLAUDE)
    await open({ key: true })
    await choosePhoto()
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(scanLabel).toHaveBeenCalledOnce()
    expect(field(sheet, 'Food name')).toBe('Granola bar')
    expect(field(sheet, 'Fat per serving')).toBe('8')
  })

  it("falls back to Claude when the phone can't read the photo", async () => {
    vi.mocked(BarcodeScanner.readText).mockRejectedValue(new Error('Vision failed'))
    vi.mocked(scanLabel).mockResolvedValueOnce(FROM_CLAUDE)
    await open({ key: true })
    await choosePhoto()
    expect(field(await screen.findByRole('dialog', { name: 'Check and Log' }), 'Carbs per serving')).toBe('23')
    expect(scanLabel).toHaveBeenCalledOnce()
  })

  it("says to add a key when the phone can't read the photo and there's none", async () => {
    vi.mocked(BarcodeScanner.readText).mockRejectedValue(new Error('Vision failed'))
    await open()
    await choosePhoto()
    expect(await screen.findByText(/Add your Claude API key in Settings/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open Settings' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Check and Log' })).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('asks before the first scan, and remembers', async () => {
    vi.mocked(BarcodeScanner.readText).mockResolvedValue({ boxes: CLEAR_LABEL })
    await open({ consent: false })
    await choosePhoto()
    const consent = await screen.findByRole('dialog', { name: 'Photo Logging' })
    expect(BarcodeScanner.readText).not.toHaveBeenCalled()
    fireEvent.click(within(consent).getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('dialog', { name: 'Check and Log' })).toBeTruthy()
    expect(localStorage.getItem('forge.scanConsent')).toBe('2')
  })

  it('asks again if you agreed before it said how long Anthropic keeps the photo, as the policy does too', async () => {
    vi.mocked(BarcodeScanner.readText).mockResolvedValue({ boxes: CLEAR_LABEL })
    await open({ consent: false })
    localStorage.setItem('forge.scanConsent', '1') // to "The photo isn't stored"
    await choosePhoto()
    const consent = await screen.findByRole('dialog', { name: 'Photo Logging' })
    expect(consent.textContent).toContain('Forge keeps only the foods you choose to log, and Anthropic normally deletes what it was sent within 30 days.')
    await reopenApp('/privacy')
    expect((await screen.findByText(/Under its commercial terms/)).textContent).toContain('it normally deletes them within 30 days')
  })
})

describe('Say a Meal', () => {
  async function say(text: string, { key = true, consent = true } = {}) {
    await open({ key: true, consent })
    fireEvent.click(await screen.findByRole('button', { name: /Say a Meal/ }))
    const sheet = screen.getByRole('dialog', { name: 'Say a Meal' })
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'What you ate' }), { target: { value: text } })
    if (!key) localStorage.removeItem('forge.claudeKey') // gone by the time it's worked out (the Keychain didn't answer)
    fireEvent.click(within(sheet).getByRole('button', { name: 'Work Out Calories' }))
  }
  const names = (sheet: HTMLElement) => within(sheet).getAllByRole('textbox', { name: 'Food name' }).map((input) => (input as HTMLInputElement).value)

  it('works out a simple meal on the phone, without Claude', async () => {
    await say('2 eggs and a slice of toast')
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(names(sheet)).toEqual(['Egg', 'White bread'])
    expect(describeMeal).not.toHaveBeenCalled()

    fireEvent.click(within(sheet).getByRole('button', { name: /Add to Snacks/ }))
    expect(await screen.findByRole('heading', { name: /^Snacks · / })).toBeTruthy()
    expect(get('foodLog').map((f) => [f.name, f.servings, f.source])).toEqual([
      ['Egg', 2, 'voice'],
      ['White bread', 1, 'voice'],
    ])
  })

  it('gives focus back to its button at the end, through every step', async () => {
    await say('2 eggs and a slice of toast', { consent: false })
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Voice Logging' })).getByRole('button', { name: 'Continue' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Check and Log' })).getAllByRole('button', { name: 'Cancel' })[0])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Say a Meal/ }))
  })

  it("keeps what the phone matched, to fix by hand, when it isn't sure and there's no key", async () => {
    await say('coffee with milk', { key: false })
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(names(sheet)).toEqual(['Coffee', '2% milk'])
    expect(describeMeal).not.toHaveBeenCalled()
  })

  it("asks Claude when the phone isn't sure and there's a key", async () => {
    vi.mocked(describeMeal).mockResolvedValueOnce([{ name: 'Big Mac', serving: '1 sandwich', servings: 1, calories: 590, protein: 25, carbs: 46, fat: 34 }])
    await say('a big mac and fries')
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(describeMeal).toHaveBeenCalledWith('a big mac and fries')
    expect(names(sheet)).toEqual(['Big Mac'])
  })

  it("goes back to what you said when Claude can't answer, so it can be tried again", async () => {
    vi.mocked(describeMeal).mockRejectedValueOnce(new Error('Anthropic is busy. Try again in a minute.'))
    await say('a big mac and fries')
    // The reading sheet is titled Say a Meal too: wait for the words to come back.
    expect(((await screen.findByRole('textbox', { name: 'What you ate' })) as HTMLTextAreaElement).value).toBe('a big mac and fries')
    expect(screen.getByText('Anthropic is busy. Try again in a minute.')).toBeTruthy()
  })

  it.each(['its answer', 'its error'])('stays canceled when %s comes after Cancel, and leaves the next meal alone', async (late) => {
    const food = (name: string): ScannedFood[] => [{ name, serving: '1 sandwich', servings: 1, calories: 590, protein: 25, carbs: 46, fat: 34 }]
    const asked: { answer: (foods: ScannedFood[]) => void; fail: (error: Error) => void }[] = []
    const later = () => new Promise<ScannedFood[]>((answer, fail) => asked.push({ answer, fail }))
    vi.mocked(describeMeal).mockImplementationOnce(later).mockImplementationOnce(later)
    const comes = () => act(async () => (late === 'its error' ? asked[0].fail(new Error('Anthropic is busy.')) : asked[0].answer(food('Big Mac'))))
    await say('a big mac and fries')
    await waitFor(() => expect(asked).toHaveLength(1))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Say a Meal' })).getByRole('button', { name: 'Cancel' }))

    // Another meal, before the first one's answer.
    fireEvent.click(screen.getByRole('button', { name: /Say a Meal/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'What you ate' }), { target: { value: 'a whopper with cheese' } })
    fireEvent.click(screen.getByRole('button', { name: 'Work Out Calories' }))
    await waitFor(() => expect(asked).toHaveLength(2))
    await comes()
    expect(screen.getByText('Working out what you ate…')).toBeTruthy()
    await act(async () => asked[1].answer(food('Whopper')))
    expect(names(await screen.findByRole('dialog', { name: 'Check and Log' }))).toEqual(['Whopper'])
  })

  it("keeps the brand of a food you've had before, unless you rename it", async () => {
    const yogurt = food('yogurt', { date: '2026-12-17', name: 'Greek yogurt', brand: 'Chobani', serving: '1 container' })
    await open({ key: true, foodLog: [yogurt, { ...yogurt, id: 'bar', name: 'Protein bar', brand: 'Quest', serving: '1 bar' }] })
    fireEvent.click(await screen.findByRole('button', { name: /Say a Meal/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'What you ate' }), { target: { value: 'a greek yogurt and a protein bar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Work Out Calories' }))
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    expect(within(sheet).getByText('Chobani')).toBeTruthy()
    fireEvent.change(within(sheet).getAllByRole('textbox', { name: 'Food name' })[1], { target: { value: 'Granola bar' } })
    expect(within(sheet).queryByText('Quest')).toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: /Add to Snacks/ }))
    expect(await screen.findByRole('heading', { name: /^Snacks · / })).toBeTruthy()
    expect(get('foodLog').slice(2).map((f) => [f.name, f.brand])).toEqual([['Greek yogurt', 'Chobani'], ['Granola bar', undefined]])
  })

  it('logs each food once when a save that failed is tried again', async () => {
    await say('2 eggs and a slice of toast')
    const sheet = await screen.findByRole('dialog', { name: 'Check and Log' })
    const free = fullPhone('foodLog')
    fireEvent.click(within(sheet).getByRole('button', { name: /Add to Snacks/ }))
    expect((await within(sheet).findByRole('alert')).textContent).toMatch(/^Couldn't save/)
    free()
    fireEvent.click(within(sheet).getByRole('button', { name: /Add to Snacks/ }))
    expect(await screen.findByRole('heading', { name: /^Snacks · / })).toBeTruthy()
    expect(get('foodLog').map((f) => f.name)).toEqual(['Egg', 'White bread'])
  })
})
