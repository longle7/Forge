// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { LineChart } from './charts'

vi.mock('@capacitor/core', async (real) => (await import('./testPhone')).phoneCore(await real()))

it("a chart's name doesn't mention arrow keys on an iPhone, which has none", () => {
  render(<LineChart points={[{ day: '2026-12-18', value: 180 }]} label="Weight" color="red" format={String} />)
  expect(screen.getByRole('group').getAttribute('aria-label')).toBe('Weight')
})
