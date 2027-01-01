import type { PointerEvent as ReactPointerEvent } from 'react'

/** Everything on a graph that can be dragged. */
const HANDLES = '.wf-handle, .wf-region-edge'

/** Distance (px) from the pointer to a handle's middle; for a region edge, to its line. */
function distance(el: Element, x: number, y: number): number {
  const r = el.getBoundingClientRect()
  const dx = x - (r.left + r.width / 2)
  if (el.classList.contains('wf-region-edge')) return Math.abs(dx)
  return Math.hypot(dx, y - (r.top + r.height / 2))
}

/**
 * A handle's touch area (44 px) is larger than its mark, so the areas of
 * handles close together overlap. Call this first in a handle's pointerdown:
 * if another handle under the pointer is nearer to it, the press is handed to
 * that one and true is returned (the caller then does nothing more).
 */
export function passToNearer(e: ReactPointerEvent<HTMLElement>): boolean {
  const me = e.currentTarget
  const plot = me.closest('.wf-plot')
  if (!plot) return false
  const x = e.clientX
  const y = e.clientY
  let best: Element = me
  let bestD = distance(me, x, y)
  for (const h of plot.querySelectorAll(HANDLES)) {
    if (h === me) continue
    const r = h.getBoundingClientRect()
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue
    const d = distance(h, x, y)
    if (d < bestD - 0.5) {
      best = h
      bestD = d
    }
  }
  if (best === me) return false
  e.preventDefault()
  e.stopPropagation()
  best.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, clientX: x, clientY: y, button: 0, buttons: 1 }),
  )
  return true
}
