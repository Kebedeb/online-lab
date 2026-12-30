/** Small hooks shared by the lab's tabs. */
import { type RefObject, useEffect, useRef, useState } from 'react'
import { blendAxis } from './solution'

/** How long the axes take to settle after a drag (ms). */
export const SETTLE = 300

/** A value that turns true only after it has been true for `ms` (and false at once). */
export function useDelayed(value: boolean, ms: number): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!value) return
    const id = setTimeout(() => setLate(true), ms)
    return () => {
      clearTimeout(id)
      setLate(false)
    }
  }, [value, ms])
  return value && late
}

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const on = () => setMatches(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return matches
}

/** Whether the element is on screen (the animation stops when it is scrolled away). */
export function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setOn(entry.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return on
}

/**
 * An axis range that moves smoothly to its target over SETTLE ms. It jumps
 * when `still` is set (during a drag the target is already frozen; with
 * reduced motion there is no movement) or when the kind of potential changes.
 */
export function useSettle(target: [number, number], kind: string, still: boolean): [number, number] {
  const [shown, setShown] = useState(target)
  const [shownKind, setShownKind] = useState(kind)
  // A new kind of potential: jump straight to its axes.
  if (shownKind !== kind) {
    setShownKind(kind)
    setShown(target)
  }
  const from = useRef(target)
  const t0 = target[0]
  const t1 = target[1]
  useEffect(() => {
    from.current = [t0, t1]
    // Only when the kind changes: the axes then jump instead of settling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])
  useEffect(() => {
    const goal: [number, number] = [t0, t1]
    let frame = 0
    if (still) {
      // Keep up with the target while still, so the settling starts from here.
      from.current = goal
      frame = requestAnimationFrame(() => setShown(goal))
      return () => cancelAnimationFrame(frame)
    }
    const start = from.current
    const began = performance.now()
    const tick = (now: number) => {
      const u = Math.min(1, (now - began) / SETTLE)
      const next = blendAxis(start, goal, 1 - (1 - u) ** 3)
      from.current = next
      setShown(next)
      if (u < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [t0, t1, still])
  return still || shownKind !== kind ? target : shown
}
