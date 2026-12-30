// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { LineChart } from './charts'

vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))

it("a chart's name doesn't mention arrow keys on an iPhone, which has none", () => {
  render(<LineChart points={[{ day: '2026-12-18', value: 180 }]} label="Weight" color="red" format={String} />)
  expect(screen.getByRole('group').getAttribute('aria-label')).toBe('Weight')
})

// Regression: losing weight ends the line at its lowest, and the newest weight was printed over the date below it.
it.each([[181.5, 181], [183, 181.5], [181, 184]])('keeps the newest value clear of the date below it: from %s to %s', (before, newest) => {
  const points = [{ day: '2026-11-29', value: 184 }, { day: '2026-12-22', value: before }, { day: '2026-12-26', value: newest }]
  const { container } = render(<LineChart points={points} label="Weight" color="red" format={(v) => `${v} lb`} axis={String} />)
  const at = (text: string) => Number([...container.querySelectorAll('text')].find((t) => t.textContent === text)!.getAttribute('y'))
  expect(at('Dec 26') - at(`${newest} lb`)).toBeGreaterThan(13)
  expect(at(`${newest} lb`)).toBeGreaterThanOrEqual(13) // nor cut off at the top
})
