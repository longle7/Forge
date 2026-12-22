import { afterEach, describe, expect, it, vi } from 'vitest'
import { read, readJson, write } from './cache'

const storage = new Map<string, string>()
const working = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
}
const refuse = () => {
  throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
}

afterEach(() => {
  storage.clear()
  vi.unstubAllGlobals()
})

describe('with storage working', () => {
  it('saves, reads back, and removes with null', () => {
    vi.stubGlobal('localStorage', working)
    write('forge.units', 'kg')
    expect(read('forge.units')).toBe('kg')
    write('forge.units', null)
    expect(storage.has('forge.units')).toBe(false)
    expect(read('forge.units')).toBeNull()
  })

  it.each([
    ['valid JSON', '{"a":"07:30"}', { a: '07:30' }],
    ['nothing stored', undefined, undefined],
    ['corrupted JSON', '{"a":', undefined],
    ['a stored null', 'null', undefined],
  ])('readJson: %s', (_, stored, expected) => {
    vi.stubGlobal('localStorage', working)
    if (stored !== undefined) storage.set('k', stored)
    expect(readJson('k')).toEqual(expected)
  })
})

describe('with storage blocked or full', () => {
  it('reads as nothing stored when reading throws (private mode, blocked storage)', () => {
    vi.stubGlobal('localStorage', { ...working, getItem: refuse })
    expect(read('k')).toBeNull()
    expect(readJson('k')).toBeUndefined()
  })

  it('reads as nothing stored when there is no localStorage at all', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(read('k')).toBeNull()
    expect(() => write('k', 'v')).not.toThrow()
  })

  it("skips a save the phone refuses, and a removal, without throwing", () => {
    vi.stubGlobal('localStorage', { ...working, setItem: refuse, removeItem: refuse })
    expect(() => write('k', 'v')).not.toThrow()
    expect(() => write('k', null)).not.toThrow()
    expect(storage.has('k')).toBe(false)
  })
})
