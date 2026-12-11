import { describe, expect, it } from 'vitest'
import { DELETE_WIDTH, snapsOpen, swipeOffset } from './swipe'

describe('swipe to delete', () => {
  it('follows the finger, stops at the Delete button, and snaps open only past halfway', () => {
    expect(swipeOffset(false, -30)).toBe(-30)
    expect(swipeOffset(false, -200)).toBe(-DELETE_WIDTH) // no further than the button
    expect(swipeOffset(false, 40)).toBe(0) // not right of shut
    expect(swipeOffset(true, 30)).toBe(-DELETE_WIDTH + 30) // an open row dragged back
    expect(snapsOpen(swipeOffset(false, -50))).toBe(true)
    expect(snapsOpen(swipeOffset(false, -40))).toBe(false)
    expect(snapsOpen(swipeOffset(true, 50))).toBe(false)
  })
})
