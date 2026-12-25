// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newPhone, phone, Share } from './testPhone'
import { openApp } from './testUi'

// Settings → Claude API key on the iPhone, where the key is in the Keychain (`phone.key`). Anthropic's answer to the check
// is mocked at fetch.
vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))
vi.mock('@capacitor/filesystem', () => import('./testPhone'))
vi.mock('@capacitor/share', () => import('./testPhone'))

const KEY = 'sk-ant-api03-not-a-real-key-7f3Q'
const OLD = 'sk-ant-api03-an-older-one-k2Wz'

const open = (key: string | null = null) => openApp('/settings', { seed: () => (phone.key = key) })
const button = (name: string) => screen.findByRole('button', { name })
const field = () => screen.getByLabelText('Claude API key') as HTMLInputElement
const anthropic = (status: number) => vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status }))
async function save(key: string) {
  await button('Save')
  fireEvent.change(field(), { target: { value: key } })
  fireEvent.click(await button('Save'))
}

beforeEach(() => {
  newPhone()
  vi.mocked(fetch).mockClear()
})

describe('your Claude API key', () => {
  it('is saved to the Keychain once Anthropic takes it, and turns the AI features on; only its end shows', async () => {
    anthropic(200)
    await open()
    expect(((await button('Save')) as HTMLButtonElement).disabled).toBe(true) // nothing to save yet
    expect(field().type).toBe('password') // dots as you paste it
    await save(`  ${KEY}\n`)
    expect(await screen.findByText('Saved · ends in 7f3Q')).toBeTruthy()
    expect(phone.key).toBe(KEY)

    // It went to Anthropic and nowhere else, and isn't on screen or in the app's own files and settings.
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = vi.mocked(fetch).mock.lastCall!
    expect(new URL(String(url)).host).toBe('api.anthropic.com')
    expect(new Headers(init!.headers).get('x-api-key')).toBe(KEY)
    expect(String(url)).not.toContain(KEY)
    expect(field().value).toBe('')
    expect(document.documentElement.outerHTML).not.toContain(KEY.slice(0, -4))
    expect(JSON.stringify([...phone.files, { ...localStorage }])).not.toContain(KEY.slice(0, -4))

    fireEvent.click(screen.getByRole('link', { name: 'Calories' }))
    fireEvent.click((await screen.findAllByRole('link', { name: /Add/ }))[0])
    expect(await screen.findByRole('button', { name: /Say a Meal/ })).toBeTruthy()
  })

  it.each([
    ['rejects it', () => anthropic(401), "Anthropic didn't accept that key. Check that you copied all of it."],
    ['is down', () => anthropic(529), "Couldn't reach Anthropic to check your key. Try again in a minute."],
    ["can't be reached", () => vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Load failed')), /internet/],
  ])("isn't saved when Anthropic %s: the key you had stays, and the new one is there to fix", async (_, answer, why) => {
    answer()
    await open(OLD)
    expect(await screen.findByText('Saved · ends in k2Wz')).toBeTruthy()
    await save(KEY)
    expect((await screen.findByRole('alert')).textContent).toMatch(why)
    expect(phone.key).toBe(OLD)
    expect(screen.getByText('Saved · ends in k2Wz')).toBeTruthy()
    expect(field().value).toBe(KEY)
  })

  it('is removed from the Keychain, and the AI features with it', async () => {
    await open(OLD)
    fireEvent.click(await button('Remove Key'))
    await waitFor(() => expect(screen.queryByText(/ends in/)).toBeNull())
    expect(phone.key).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove Key' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Calories' }))
    fireEvent.click((await screen.findAllByRole('link', { name: /Add/ }))[0])
    expect(await screen.findByRole('searchbox')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Say a Meal/ })).toBeNull()
  })

  it.each(['/privacy', '/support'])('can stay when the app is deleted, and %s says how to remove it', async (page) => {
    await openApp(page)
    const words = (await screen.findByText(/Erase All Data removes everything/)).textContent
    expect(words).toContain("except your Claude API key, which can stay in the iPhone's Keychain: remove it first, with Settings → Claude API key → Remove Key.")
  })

  it('is never in a backup or an export', async () => {
    await open(OLD)
    for (const name of ['Back Up All Data', 'Export My Data (CSV)']) {
      Share.share.mockClear()
      fireEvent.click(await button(name))
      await waitFor(() => expect(Share.share).toHaveBeenCalledOnce())
      const files = Share.share.mock.lastCall![0].files!.map((path) => atob(phone.files.get(path)!))
      expect(files.length).toBeGreaterThan(0)
      for (const text of files) expect(text).not.toMatch(/sk-ant|claudeKey/i)
    }
  })
})
