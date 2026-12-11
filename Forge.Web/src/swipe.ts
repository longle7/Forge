import { useEffect, useEffectEvent, useRef, useState, type PointerEvent, type RefObject } from 'react'

/** How far a set row slides left to show its Delete button, in px. */
export const DELETE_WIDTH = 88

/** Where a dragged row sits: where it started (open or shut) moved by the drag, kept between shut and fully open. */
export const swipeOffset = (open: boolean, dx: number) => Math.min(0, Math.max(-DELETE_WIDTH, (open ? -DELETE_WIDTH : 0) + dx))

/** Let go past halfway and the row snaps open; short of that, it snaps shut. */
export const snapsOpen = (offset: number) => offset < -DELETE_WIDTH / 2

/**
 * Swipe a row left to show its Delete button, as in iOS lists. A drag only counts once it moves 10 px, and more
 * sideways than up or down: a tap still types or checks off, and an up-and-down drag still scrolls the page (with
 * `touch-pan-y` on the row). Touch and pen only: a mouse drag in a field selects its text. A tap anywhere but the
 * `deleteButton` shuts an open row.
 */
export function useSwipe(open: boolean, onOpen: (open: boolean) => void, deleteButton: RefObject<HTMLButtonElement | null>) {
  const [drag, setDrag] = useState<number>() // the row's offset while a finger moves it
  const start = useRef<{ x: number; y: number; open: boolean; swiping: boolean }>(undefined) // where the finger went down

  const shut = useEffectEvent((event: globalThis.PointerEvent) => {
    if (!deleteButton.current?.contains(event.target as Node)) onOpen(false)
  })
  useEffect(() => {
    if (!open) return
    document.addEventListener('pointerdown', shut)
    return () => document.removeEventListener('pointerdown', shut)
  }, [open])

  const end = () => {
    start.current = undefined
    setDrag(undefined)
  }
  const row = {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') start.current = { x: event.clientX, y: event.clientY, open, swiping: false }
    },
    onPointerMove: (event: PointerEvent) => {
      const from = start.current
      if (!from) return
      const dx = event.clientX - from.x
      const dy = event.clientY - from.y
      if (!from.swiping) {
        if (Math.hypot(dx, dy) < 10) return
        if (Math.abs(dy) >= Math.abs(dx)) return end() // a scroll
        from.swiping = true
      }
      setDrag(swipeOffset(from.open, dx))
    },
    onPointerUp: () => {
      if (drag !== undefined) onOpen(snapsOpen(drag))
      end()
    },
    onPointerCancel: end, // the page took over, to scroll
  }
  return { offset: drag ?? (open ? -DELETE_WIDTH : 0), dragging: drag !== undefined, row }
}
