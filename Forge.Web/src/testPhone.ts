import { vi } from 'vitest'

// The iPhone for UI tests (testUi.tsx starts the app in it): store.ts, reminders, backups, and Settings run their
// iPhone code for real, against these plugins in place of the phone's. A test file mocks the ones it needs:
//   vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))
//   vi.mock('@capacitor/filesystem', () => import('./testPhone'))
//   vi.mock('@capacitor/share', () => import('./testPhone'))
//   vi.mock('@capacitor/local-notifications', () => import('./testPhone'))
// It must import nothing from the app: the app is still loading when these mocks are made.
// (phone.testutil.ts is the same for tests without a screen; it replaces `window`, which jsdom needs.)

interface Notification { id: number; title: string; body: string; schedule: { at: Date } }

/** What's on the phone. */
export const phone = {
  files: new Map<string, string>(), // path → text (base64 for the files it shares)
  full: undefined as string | undefined, // no room for files with this in their path
  reminders: new Map<number, Notification>(), // notifications waiting to go off
  key: null as string | null, // the Keychain's Claude API key
  activity: false, // a workout's Live Activity is up
}

export const Directory = { Data: 'DATA', Cache: 'CACHE' }
export const Encoding = { UTF8: 'utf8' }
export const Filesystem = {
  async readFile({ path }: { path: string }) {
    const data = phone.files.get(path)
    if (data === undefined) throw new Error('File does not exist.')
    return { data }
  },
  async writeFile({ path, data }: { path: string; data: string }) {
    if (phone.full !== undefined && path.includes(phone.full)) throw new Error('No space left on device')
    phone.files.set(path, data)
    return { uri: path }
  },
  async rename({ from, to }: { from: string; to: string }) {
    phone.files.set(to, (await Filesystem.readFile({ path: from })).data)
    phone.files.delete(from)
  },
  async deleteFile({ path }: { path: string }) {
    if (!phone.files.delete(path)) throw new Error('File does not exist.')
  },
}

export const Share = { share: vi.fn<(options: { files?: string[] }) => Promise<object>>(async () => ({})) }

export const LocalNotifications = {
  requestPermissions: vi.fn(async () => ({ display: 'granted' })),
  getPending: async () => ({ notifications: [...phone.reminders.values()] }),
  cancel: async ({ notifications }: { notifications: { id: number }[] }) => notifications.forEach(({ id }) => phone.reminders.delete(id)),
  schedule: async ({ notifications }: { notifications: Notification[] }) => notifications.forEach((n) => phone.reminders.set(n.id, n)),
}

// Forge's own plugins (plugins/), each answering as when you allow it and there's nothing to bring in.
export const Health = {
  isAvailable: vi.fn(async () => ({ available: true })),
  requestAccess: vi.fn(async () => {}),
  needsAccess: vi.fn(async () => ({ needed: false })),
  workouts: vi.fn<() => Promise<{ workouts: object[] }>>(async () => ({ workouts: [] })),
  heartRate: vi.fn(async () => ({ points: [] })),
  daily: vi.fn<(options: { type: string }) => Promise<{ days: object[] }>>(async () => ({ days: [] })),
  sleep: vi.fn(async () => ({ samples: [] })),
}
export const ScreenTime = {
  requestAccess: vi.fn(async () => {}),
  chooseApps: vi.fn<(options: { id: string }) => Promise<{ count?: number }>>(async () => ({})),
  sync: vi.fn<(options: { plans: { id: string; locked: boolean }[] }) => Promise<object>>(async () => ({ counts: {} })),
}
const SecureKey = {
  get: async () => ({ value: phone.key }),
  set: async ({ value }: { value: string }) => void (phone.key = value),
  remove: async () => void (phone.key = null),
}
const LiveActivity = { show: async () => void (phone.activity = true), endAll: async () => void (phone.activity = false) }
const plugins: Record<string, object> = { Health, ScreenTime, SecureKey, LiveActivity }

/** @capacitor/core as on an iPhone. */
export const phoneCore = <T extends { Capacitor: object; registerPlugin: (name: string) => unknown }>(real: T): T => ({
  ...real,
  Capacitor: { ...real.Capacitor, isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: (name: string) => name in plugins },
  registerPlugin: (name: string) => plugins[name] ?? real.registerPlugin(name),
})

/** A new phone: nothing saved, and every plugin back to how it starts. */
export function newPhone() {
  phone.files.clear()
  phone.reminders.clear()
  Object.assign(phone, { full: undefined, key: null, activity: false })
  for (const fn of [Share, LocalNotifications, Health, ScreenTime].flatMap((plugin) => Object.values(plugin))) if (vi.isMockFunction(fn)) fn.mockReset()
}

/** Saves collections as Forge left them: `openApp(path, { seed: () => putData({ habits: [habit] }) })`. */
export function putData(data: object) {
  for (const [collection, value] of Object.entries(data)) phone.files.set(`forge/${collection}.json`, JSON.stringify(value))
}

/** A collection as saved on the phone. */
export const saved = (collection: string) => JSON.parse(phone.files.get(`forge/${collection}.json`) ?? 'null')
