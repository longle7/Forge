// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CONTACT_EMAIL } from './legal'
import './testUi'

it("says what's wrong when your data can't be read, with Try Again and where to write", async () => {
  localStorage.setItem('forge.data.habits', '[{"id":1,"na') // cut off
  document.body.innerHTML = '<div id="root"></div>'
  await import('./main')
  expect(await screen.findByRole('heading', { level: 1, name: "Forge couldn't open" })).toBeTruthy()
  expect(screen.getByText(/Forge couldn't read your saved habits\./)).toBeTruthy()
  expect(screen.getByRole('link', { name: CONTACT_EMAIL }).getAttribute('href')).toBe(`mailto:${CONTACT_EMAIL}`)
  expect(document.body.textContent).not.toMatch(/delet|reinstall|remove/i) // that would take your data with it

  const reload = vi.fn()
  vi.stubGlobal('location', { reload })
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }))
  expect(reload).toHaveBeenCalledOnce()
  expect(localStorage.getItem('forge.data.habits')).toBe('[{"id":1,"na') // left as it was
})
