/**
 * Time, kept outside React. While playing, only the parts that subscribe to
 * it (the moving curves, the time, and values that change) are drawn again
 * each frame; the energy graph, labels, handles and panel are not.
 */
import { useSyncExternalStore } from 'react'
import { superpose } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import type { Solution } from './solution'

export interface Clock {
  get: () => number
  set: (t: number) => void
  subscribe: (onChange: () => void) => () => void
}

export function createClock(start = 0): Clock {
  let t = start
  const listeners = new Set<() => void>()
  return {
    get: () => t,
    set: (next) => {
      if (next === t) return
      t = next
      listeners.forEach((f) => f())
    },
    subscribe: (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
  }
}

/** The current time; the component is drawn again when it changes. */
export function useTime(clock: Clock): number {
  return useSyncExternalStore(clock.subscribe, clock.get)
}

/** What is drawn: levels on a grid, and the state's amounts in them. */
export interface Source {
  levels: Solution
  cRe: Float64Array
  cIm: Float64Array
  active: Int32Array
}

/** Ψ at time t, worked out once per frame however many parts ask for it. */
const cache = new WeakMap<Source, { t: number; re: Float64Array; im: Float64Array }>()

export function waveAt(src: Source, t: number): { re: Float64Array; im: Float64Array } {
  const hit = cache.get(src)
  if (hit && hit.t === t) return hit
  const re = new Float64Array(src.levels.points)
  const im = new Float64Array(src.levels.points)
  superpose(src.levels, src.cRe, src.cIm, t, re, im, src.active)
  const out = { t, re, im }
  cache.set(src, out)
  return out
}

/** |Ψ|² from its parts. */
export function densityOf(w: { re: Float64Array; im: Float64Array }): Float64Array {
  const d = new Float64Array(w.re.length)
  for (let i = 0; i < d.length; i++) d[i] = w.re[i] * w.re[i] + w.im[i] * w.im[i]
  return d
}
