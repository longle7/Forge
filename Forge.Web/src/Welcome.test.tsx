// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EFFECTIVE_DATE } from './legal'
import { openApp } from './testUi'

// History throws, to show what a crashing page does.
vi.mock('./pages/HistoryPage', () => ({
  default: () => {
    throw new Error('Something in History broke')
  },
}))

describe('the Welcome agreement', () => {
  it('blocks the app until you agree, then stays agreed', async () => {
    await openApp('/', { agreed: false })
    const dialog = await screen.findByRole('dialog', { name: 'Welcome to Forge' })
    expect((dialog as HTMLDialogElement).open).toBe(true)
    // The modal is what blocks the app: Escape doesn't close it. (jsdom never closes one itself, so what counts is that
    // the browser is told not to: fireEvent gives false for a prevented event.)
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Agree and Continue' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem('forge.termsAccepted')).toBe(EFFECTIVE_DATE)
  })

  it('asks again when the terms change', async () => {
    await openApp('/', { agreed: false, seed: () => localStorage.setItem('forge.termsAccepted', 'January 1, 2020') })
    expect(await screen.findByRole('dialog', { name: 'Welcome to Forge' })).toBeTruthy()
  })

  it.each([
    ['/terms', 'Terms of Use'],
    ['/privacy', 'Privacy Policy'],
    ['/support', 'Help & Support'],
  ])('steps aside on %s, so it can be read before agreeing', async (path, title) => {
    await openApp(path, { agreed: false })
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
    expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(false)
  })

  it('opens the Terms from the agreement, and comes back after', async () => {
    await openApp('/', { agreed: false })
    fireEvent.click(await screen.findByRole('link', { name: 'Terms of Use' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Terms of Use' })).toBeTruthy()
    expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(false)
  })
})

describe('ErrorBoundary', () => {
  it('shows the fallback for a page that throws, and another page clears it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}) // React reports the crash
    await openApp('/workouts/history')
    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeTruthy()
    expect(screen.getByText(/Your workout in progress is still saved/)).toBeTruthy()

    // Go Home loads the app again: when Home is what crashed, going from Home to Home would change nothing. (jsdom loads
    // no pages, so what counts is that the tap is left to the browser: fireEvent gives false for a prevented event.)
    const home = screen.getByRole('link', { name: 'Go Home' })
    expect(home.getAttribute('href')).toBe('/')
    expect(fireEvent.click(home)).toBe(true)

    // The tab bar was never part of the crash.
    fireEvent.click(screen.getByRole('link', { name: 'Workouts' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Workouts' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Something went wrong' })).toBeNull()
    vi.mocked(console.error).mockRestore()
  })
})
