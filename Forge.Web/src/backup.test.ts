import { beforeEach, describe, expect, it, vi } from 'vitest'

// The browser build of store.ts: localStorage, and change events on window.
const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())

const { get, openStore, set } = await import('./store')
const { makeBackup, readBackup, restoreBackup } = await import('./dataExport')

const weighIn = { date: '2026-12-13', weight: 180 }

beforeEach(async () => {
  storage.clear()
  await openStore()
})

describe('backup', () => {
  it('restores exactly what was backed up, replacing what the phone had', async () => {
    await set('weighIns', [weighIn])
    await set('habits', [{ id: 1, name: 'Walk' } as never])
    const file = JSON.stringify(makeBackup(new Date('2026-12-13T12:00:00Z')))
    await set('weighIns', [])
    await set('foodLog', [{ id: 'x' } as never])

    const backup = readBackup(file)
    expect(backup.date).toBe('2026-12-13T12:00:00.000Z')
    await restoreBackup(backup)
    await openStore() // as at the next launch
    expect(get('weighIns')).toEqual([weighIn])
    expect(get('habits')).toEqual([{ id: 1, name: 'Walk' }])
    expect(get('foodLog')).toEqual([])
    expect(get('profile')).toBeNull()
  })

  const good = () => makeBackup() as unknown as { forgeBackup: unknown; date: unknown; data: Record<string, unknown> }
  const edited = (change: (b: ReturnType<typeof good>) => void) => {
    const backup = good()
    change(backup)
    return JSON.stringify(backup)
  }

  it.each([
    ['not JSON', 'hello'],
    ['JSON but not a backup', '[1, 2]'],
    ['another app\'s file', JSON.stringify({ date: '2026-12-13', data: {} })],
    ['no date', edited((b) => delete b.date)],
    ['a date that isn\'t one', edited((b) => (b.date = 'soon'))],
    ['a collection missing', edited((b) => delete b.data.workouts)],
    ['a list that isn\'t a list', edited((b) => (b.data.foodLog = { id: 'x' }))],
    ['a list of non-records', edited((b) => (b.data.weighIns = [1, 2]))],
    ['goals that aren\'t a record', edited((b) => (b.data.profile = []))],
  ])('rejects a damaged file (%s) and changes nothing', async (_, text) => {
    await set('weighIns', [weighIn])
    expect(() => readBackup(text)).toThrow("isn't a Forge backup")
    expect(get('weighIns')).toEqual([weighIn])
  })

  it('says to update Forge for a backup from a newer version', () => {
    expect(() => readBackup(edited((b) => (b.forgeBackup = 2)))).toThrow('newer version of Forge')
  })
})
