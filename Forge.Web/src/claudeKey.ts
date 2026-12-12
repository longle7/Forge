import { Capacitor, registerPlugin } from '@capacitor/core'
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

/** The saved key, or null. */
export async function getKey(): Promise<string | null> {
  return inKeychain ? (await SecureKey.get()).value : read(KEY)
}

export async function saveKey(key: string) {
  if (inKeychain) await SecureKey.set({ value: key })
  else write(KEY, key)
}

export async function removeKey() {
  if (inKeychain) await SecureKey.remove()
  else write(KEY, null)
}
