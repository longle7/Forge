// localStorage for small settings (units, equipment, …). Your logged data lives in store.ts.

/** localStorage that never throws: blocked storage reads as nothing stored. */
export function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Saves `value` (null removes it). Storage full or blocked: skipped, so it lasts only while the page stays open. */
export function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // storage full or blocked
  }
}

/** `read`, parsed as JSON. Corrupted storage reads as nothing stored. */
export function readJson<T>(key: string): T | undefined {
  try {
    return JSON.parse(read(key) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}
