import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getKey, removeKey, saveKey } from './claudeKey'

describe('claudeKey in a browser', () => {
  // An empty localStorage for each test (vitest runs in Node, which has none).
  beforeEach(() => {
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    })
  })

  it('saves, reads, replaces, and removes the key', async () => {
    expect(await getKey()).toBeNull()
    await saveKey('sk-ant-first')
    await saveKey('sk-ant-second')
    expect(await getKey()).toBe('sk-ant-second')
    await removeKey()
    expect(await getKey()).toBeNull()
  })

  it('reads blocked storage as no key, and saving to it does not throw', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    await expect(saveKey('sk-ant-key')).resolves.toBeUndefined()
    expect(await getKey()).toBeNull()
  })
})
