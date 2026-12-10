import { beforeEach, expect, it, vi } from 'vitest'
import { getProfile, type Profile } from './api'
import { offerSetup } from './firstRun'

vi.mock('./api', () => ({ getProfile: vi.fn() }))
const profile = vi.mocked(getProfile)

beforeEach(() => {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) })
})

it('offers setup to someone with no goals yet, only once', async () => {
  profile.mockResolvedValue(null)
  expect(await offerSetup()).toBe(true)
  expect(await offerSetup()).toBe(false)
})

it("doesn't offer it to someone with goals", async () => {
  profile.mockResolvedValue({ calorieGoal: 2000 } as Profile)
  expect(await offerSetup()).toBe(false)
})

it("doesn't offer it offline, and can offer it later", async () => {
  profile.mockRejectedValue(new Error('offline'))
  expect(await offerSetup()).toBe(false)
  profile.mockResolvedValue(null)
  expect(await offerSetup()).toBe(true)
})
