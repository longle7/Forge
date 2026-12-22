import { cleanup, configure, render } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import App from './App'
import { EFFECTIVE_DATE } from './legal'
import { openStore } from './store'

// Shared by the UI tests (each opts in with `// @vitest-environment jsdom`): the whole app, in a browser build, with its
// data in jsdom's localStorage. Capacitor reports the web platform, so every plugin call is skipped as on the website.

// jsdom has no modal <dialog> and no scrolling.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return
  this.open = false
  this.dispatchEvent(new Event('close'))
}
window.scrollTo = () => {}

// Nothing reaches a network: a test that needs an answer mocks the module that asks.
vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('No network in tests'))))

// These limits are only there to end a test that hangs. The defaults (1 s for something to show, 5 s a test) are real
// time, which a busy machine runs out of while the app is still drawing: a test takes 1 to 2 s on an idle one.
configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 30_000 })

afterEach(cleanup)

/** Starts Forge fresh at `path`, as at launch: empty data (or `seed` it first), terms agreed unless `agreed` is false. */
export async function openApp(path: string, { agreed = true, seed }: { agreed?: boolean; seed?: () => void } = {}) {
  localStorage.clear()
  if (agreed) localStorage.setItem('forge.termsAccepted', EFFECTIVE_DATE)
  seed?.()
  await openStore()
  window.history.replaceState(null, '', path)
  return render(<App />)
}
