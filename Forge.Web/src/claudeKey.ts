import { Capacitor, registerPlugin } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { read, write } from './cache'

// Your own Claude (Anthropic) API key, kept on this device only, never in your account's data: in the iPhone's
// Keychain (plugins/secure-key), or a browser's localStorage. api.ts sends it with AI requests, for Forge's server to
// call Anthropic with; the server never keeps it.
const SecureKey = registerPlugin<{
  get(): Promise<{ value: string | null }>
  set(options: { value: string }): Promise<void>
  remove(): Promise<void>
}>('SecureKey')

const KEY = 'forge.claudeKey'
const inKeychain = Capacitor.isNativePlatform()
// Announced on `window` after a save or removal, so every screen showing the AI features updates at once.
const CHANGED = 'forge-claude-key'

/** The saved key, or null. */
export async function getKey(): Promise<string | null> {
  return inKeychain ? (await SecureKey.get()).value : read(KEY)
}

export async function saveKey(key: string) {
  if (inKeychain) await SecureKey.set({ value: key })
  else write(KEY, key)
  window.dispatchEvent(new Event(CHANGED))
}

export async function removeKey() {
  if (inKeychain) await SecureKey.remove()
  else write(KEY, null)
  window.dispatchEvent(new Event(CHANGED))
}

/** Calls `onChange` with whether a key is saved: now, and after every save or removal. Returns the unsubscribe. */
export function watchKey(onChange: (has: boolean) => void) {
  const check = () => void getKey().then((key) => onChange(!!key), () => onChange(false))
  check()
  window.addEventListener(CHANGED, check)
  return () => window.removeEventListener(CHANGED, check)
}

/** Whether a key is saved: undefined until the Keychain answers, so the AI features never flash in or out. */
export function useHasClaudeKey() {
  const [has, setHas] = useState<boolean>()
  useEffect(() => watchKey(setHas), [])
  return has
}
