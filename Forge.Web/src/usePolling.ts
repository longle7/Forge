import { useEffect, useState } from 'react'
import { CHANGED } from './store'

/** Dispatch on window to make every page read again: `window.dispatchEvent(new Event(REFRESH))`. */
export const REFRESH = 'forge:refresh'

interface PollState<T> {
  data: T | undefined
  error: Error | undefined
  updatedAt: Date | undefined
}

/**
 * Calls `fetcher` when mounted, when `key` changes, and whenever your data changes (store.ts), so every open page
 * shows a save at once. `key` names what's read (its old API path), so a new key starts empty, not with the last key's
 * data. Keeps the last data when a read fails. `reload()` reads again now, e.g. for Try Again.
 */
export function usePolling<T>(fetcher: () => Promise<T>, key: string): PollState<T> & { reload: () => void } {
  const empty = (k: string) => ({ key: k, data: undefined, error: undefined, updatedAt: undefined })
  const [state, setState] = useState<PollState<T> & { key: string }>(() => empty(key))
  const [reloads, setReloads] = useState(0)
  // The last error goes, so a page shows it's loading again (Try Again) rather than the old error.
  const reload = () => {
    setState((s) => ({ ...s, error: undefined }))
    setReloads((n) => n + 1)
  }
  if (state.key !== key) setState(empty(key))

  useEffect(() => {
    let cancelled = false
    const load = () =>
      fetcher().then(
        (data) => !cancelled && setState({ key, data, error: undefined, updatedAt: new Date() }),
        (error: Error) => !cancelled && setState((s) => ({ ...s, key, error })),
      )
    load()
    window.addEventListener(CHANGED, load)
    window.addEventListener(REFRESH, load)
    return () => {
      cancelled = true
      window.removeEventListener(CHANGED, load)
      window.removeEventListener(REFRESH, load)
    }
    // fetcher is recreated every render, so `key` (not fetcher) identifies what is being read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloads])

  // Don't show the previous key's data while the new key loads.
  return state.key === key ? { ...state, reload } : { ...empty(key), reload }
}

/** The error worth a red box: only when there's nothing to show. With last-known data, pages say how old it is instead. */
export const failure = <T,>(poll: PollState<T>) => (poll.data === undefined ? poll.error : undefined)

/**
 * Whether `poll` has answered since the page opened. Until then its data may be from an earlier visit, so something
 * just saved (a workout, an exercise) isn't "not found" yet, only not loaded.
 */
export function useSettled<T>(poll: PollState<T>): boolean {
  const [openedAt] = useState(Date.now)
  return (poll.updatedAt?.getTime() ?? 0) >= openedAt || poll.error !== undefined
}

/**
 * A button's save or delete: `run(action)` sets `busy` while it runs and `error` to its message if it fails.
 * `setError` shows a message of your own, like a missing field.
 */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

/** Current time, updated every `intervalMs` (for countdowns). */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

/** The browser tab / history title: "History · Forge" (VoiceOver announces it on navigation). */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Forge` : 'Forge'
  }, [title])
}
