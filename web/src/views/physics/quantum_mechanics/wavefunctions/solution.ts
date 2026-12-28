/**
 * The results the lab draws, from the saved opening example or from the
 * solver, and the small calculations the page does with them. No drawing here.
 */
import type { NDArray } from '../../../../runners/python'
import { HBAR } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import { type Settings, type Shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'

/** Planck's constant h = 2 pi hbar, in eV fs. */
export const PLANCK = 2 * Math.PI * HBAR

/** One solve, with only its bound levels. */
export interface Solution {
  /** JSON of the settings it was solved for (see settingsKey). */
  key: string
  x: Float64Array
  /** V on the same grid; Infinity outside the region. */
  V: Float64Array
  /** Bound levels only, lowest first. */
  energies: Float64Array
  /** Bound levels' wavefunctions, row after row, `points` values each. */
  psi: Float64Array
  points: number
  bound: number
  region: [number, number]
  view: [number, number]
  /** Grid spacing (nm). */
  dx: number
}

/** A stable key for a set of settings: same settings, same key. */
export function settingsKey(s: Settings): string {
  return JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]]))
}

interface SavedSolve {
  settings: Settings
  bound: number
  region: number[]
  view: number[]
  x: number[]
  V: (number | null)[]
  energies: number[]
  psi: number[][]
}

/** The opening example saved with the site (src/opening.json). */
export function fromSaved(saved: SavedSolve): Solution {
  const x = Float64Array.from(saved.x)
  const points = x.length
  const psi = new Float64Array(saved.bound * points)
  saved.psi.forEach((row, n) => psi.set(row, n * points))
  return {
    key: settingsKey(saved.settings),
    x,
    V: Float64Array.from(saved.V, (v) => (v === null ? Infinity : v)),
    energies: Float64Array.from(saved.energies),
    psi,
    points,
    bound: saved.bound,
    region: [saved.region[0], saved.region[1]],
    view: [saved.view[0], saved.view[1]],
    dx: x[1] - x[0],
  }
}

/** What api.solve returns through the Python runner. */
export interface SolveAnswer {
  x: NDArray
  V: NDArray
  energies: NDArray
  psi: NDArray
  bound: number
  /** Per level: 1 when the grid represents it well enough to trust (NumPy booleans arrive as whole numbers). */
  resolved: NDArray
  region: number[]
  view: number[]
}

export function fromSolver(key: string, r: SolveAnswer): Solution {
  const x = r.x.data as Float64Array
  const points = x.length
  // Only levels the grid represents well: between hard walls every level is
  // bound, but the highest ones are not worth showing.
  let bound = r.bound
  const firstUnresolved = Array.prototype.indexOf.call(r.resolved.data, 0)
  if (firstUnresolved >= 0) bound = Math.min(bound, firstUnresolved)
  return {
    key,
    x,
    V: r.V.data as Float64Array,
    energies: (r.energies.data as Float64Array).slice(0, bound),
    psi: (r.psi.data as Float64Array).slice(0, bound * points),
    points,
    bound,
    region: [r.region[0], r.region[1]],
    view: [r.view[0], r.view[1]],
    dx: x[1] - x[0],
  }
}

/** One level's wavefunction (a view into the solution, not a copy). */
export function levelRow(sol: Solution, n: number): Float64Array {
  return sol.psi.subarray(n * sol.points, (n + 1) * sol.points)
}

/** The x range the graphs show: the potential's view, a little wider when its ends are hard walls. */
export function displayRange(shape: Shape): [number, number] {
  const [a, b] = shape.view
  if (!shape.walls || shape.kind === 'infinite') return [a, b] // the infinite well's view already extends past its walls
  const pad = 0.06 * (b - a)
  return [a - pad, b + pad]
}

/**
 * The energy range of the upper graph: from just below the potential's lowest
 * point (or the lowest level) to above the levels shown, and at least up to
 * the rim of a well.
 */
export function energyRange(shape: Shape, energies: ArrayLike<number>, range: [number, number], maxLevels = 6): [number, number] {
  let vmin = Infinity
  let vmax = -Infinity
  const n = 400
  for (let i = 0; i <= n; i++) {
    const x = range[0] + ((range[1] - range[0]) * i) / n
    if (x < shape.region[0] || x > shape.region[1]) continue
    const v = shape.V(x)
    if (!Number.isFinite(v)) continue
    vmin = Math.min(vmin, v)
    vmax = Math.max(vmax, v)
  }
  const shown = Math.min(energies.length, maxLevels)
  const top = shown > 0 ? energies[shown - 1] : vmax
  let lo = Math.min(vmin, shown > 0 ? energies[0] : vmin)
  let hi = Math.max(top, shape.limit !== null && Number.isFinite(shape.limit) ? shape.limit : -Infinity)
  if (shape.limit === null || !Number.isFinite(shape.limit)) {
    // Rising or walled potentials: room above the highest level shown, but
    // no higher than the potential goes inside the graph.
    const gap = shown > 1 ? energies[shown - 1] - energies[shown - 2] : Math.max(1, vmax - vmin) * 0.2
    hi = vmax > top ? Math.min(vmax, top + gap) : top + 0.5 * gap
  }
  if (shape.radial) lo = Math.max(lo, (shown > 0 ? energies[0] : -1) * 1.6)
  const span = Math.max(hi - lo, 1e-6)
  return [lo - 0.08 * span, hi + 0.12 * span]
}

/** Round tick positions for an axis from lo to hi, about `count` of them. */
export function ticks(lo: number, hi: number, count = 5): number[] {
  const span = hi - lo
  if (!(span > 0)) return [lo]
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9 * span; v += step) out.push(Math.abs(v) < 1e-12 * step ? 0 : v)
  return out
}

/** A tick label: as many decimals as the step needs. */
export function tickLabel(v: number, step: number): string {
  const decimals = Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9) + (step / 10 ** Math.floor(Math.log10(step)) === 2.5 ? 1 : 0)))
  return v.toFixed(decimals).replace('-', '−')
}

/** A signed number for display, with a real minus sign. */
export function signed(v: number, decimals: number): string {
  const s = (Math.abs(v) < 0.5 * 10 ** -decimals ? 0 : v).toFixed(decimals)
  return s.startsWith('-') ? `−${s.slice(1)}` : s
}

/** Average position of a real level: the integral of x |psi|^2 (trapezoid rule on the grid). */
export function averagePosition(sol: Solution, n: number): number {
  const row = levelRow(sol, n)
  let num = 0
  let den = 0
  for (let i = 0; i < sol.points; i++) {
    const w = (i === 0 || i === sol.points - 1 ? 0.5 : 1) * row[i] * row[i]
    num += w * sol.x[i]
    den += w
  }
  return den > 0 ? num / den : 0
}

/**
 * How fast time runs: the selected level turns once in h / |E|. At normal
 * speed that takes about 4 seconds on screen. Returns femtoseconds of the
 * particle's time per second on screen.
 */
export function femtosecondsPerSecond(energy: number, speed = 1): number {
  const period = PLANCK / Math.max(Math.abs(energy), 1e-3)
  return (period / 4) * speed
}

/** "1 s = 0.11 fs": two significant digits (four from 100 fs). */
export function rateLabel(fsPerSecond: number): string {
  return `1 s = ${fsPerSecond.toPrecision(fsPerSecond >= 100 ? 4 : 2)} fs`
}

/** Time for display: enough decimals for the current rate. */
export function timeLabel(t: number, fsPerSecond: number): string {
  const decimals = Math.max(1, Math.min(4, Math.ceil(-Math.log10(fsPerSecond / 10))))
  return `${t.toFixed(decimals)} fs`
}
