import { vi } from 'vitest'

// The iPhone for integration tests: store.ts runs its native path for real, against this in-memory Data folder in
// place of @capacitor/filesystem. Small settings (units, the workout in progress) go to an in-memory localStorage.
// Each test file mocks with it:
//   vi.mock('@capacitor/core', async (real) => (await import('./phone.testutil')).phoneCore(await real()))
//   vi.mock('@capacitor/filesystem', () => import('./phone.testutil'))

/** The Data folder: path → file text. */
export const disk = new Map<string, string>()
const settings = new Map<string, string>()

export const Directory = { Data: 'DATA' }
export const Encoding = { UTF8: 'utf8' }

export const Filesystem = {
  async readFile({ path }: { path: string }) {
    const data = disk.get(path)
    if (data === undefined) throw new Error('File does not exist.')
    return { data }
  },
  async writeFile({ path, data }: { path: string; data: string }) {
    disk.set(path, data)
    return { uri: path }
  },
  async rename({ from, to }: { from: string; to: string }) {
    const data = disk.get(from)
    if (data === undefined) throw new Error('File does not exist.')
    disk.set(to, data)
    disk.delete(from)
  },
  async deleteFile({ path }: { path: string }) {
    if (!disk.delete(path)) throw new Error('File does not exist.')
  },
}

/** @capacitor/core as on an iPhone. */
export const phoneCore = <T extends { Capacitor: object }>(real: T): T => ({ ...real, Capacitor: { ...real.Capacitor, isNativePlatform: () => true } })

vi.stubGlobal('localStorage', {
  getItem: (key: string) => settings.get(key) ?? null,
  setItem: (key: string, value: string) => void settings.set(key, String(value)),
  removeItem: (key: string) => void settings.delete(key),
})
vi.stubGlobal('window', new EventTarget())

/** A fresh phone: nothing saved, no settings. */
export function wipePhone() {
  disk.clear()
  settings.clear()
}

/** Saves a collection's file as an older Forge (or the move off the server) left it. */
export const putFile = (collection: string, value: unknown) => disk.set(`forge/${collection}.json`, JSON.stringify(value))

/** A collection as saved on disk. */
export const savedFile = <T,>(collection: string): T => JSON.parse(disk.get(`forge/${collection}.json`) ?? 'null')

/** An ISO time at a local day and hour, so a workout lands on that day in any time zone. */
export const at = (day: string, hour = 10, minute = 0) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, hour, minute).toISOString()
}
