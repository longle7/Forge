import { getProfile } from './api'
import { readJson, write } from './cache'

// Set once Welcome has sent someone on to setup. After that, Home's "Set up your goals" card waits for them instead.
const SETUP_OFFERED_KEY = 'forge.setupOffered'

/**
 * After Welcome: whether to go on to setting your goals. Only with none yet, and only once on this phone, so someone who
 * skips isn't asked again. When Forge can't tell (offline), not this time.
 */
export async function offerSetup(): Promise<boolean> {
  if (readJson<boolean>(SETUP_OFFERED_KEY)) return false
  const profile = await getProfile().catch(() => undefined)
  if (profile !== null) return false
  write(SETUP_OFFERED_KEY, 'true')
  return true
}
