// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Status } from './components'

it("reads out why something couldn't load", () => {
  render(<Status error={new Error('x')} />)
  expect(screen.getByRole('alert').textContent).toBe("Couldn't load this right now. Please try again.")
})
