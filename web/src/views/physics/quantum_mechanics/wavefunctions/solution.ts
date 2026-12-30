/**
 * The results the lab draws, from the saved opening example or from the
 * solver, and the small calculations the page does with them. No drawing here.
 */
import type { NDArray } from '../../../../runners/python'
import { HBAR } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import { HIGH as DRAW_HIGH, LOW as DRAW_LOW } from '@physics/quantum_mechanics/wavefunctions/src/drawing'
import * as hydrogen from '@physics/quantum_mechanics/wavefunctions/src/hydrogen'
import { COULOMB, HBAR2_2M, type Settings, type Shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'

/** Hydrogen's lowest energy for one electron mass is -RYDBERG (eV): (e^2/4 pi eps0)^2 / (4 hbar^2/2m). */
const RYDBERG = COULOMB ** 2 / (4 * HBAR2_2M)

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
  /** False when the well holds more levels than the solver could resolve, so the highest may be missing. */
  complete: boolean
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
    complete: true,
  }
}

/** What api.solve returns through the Python runner. */
export interface SolveAnswer {
  x: NDArray
  V: NDArray
  energies: NDArray
  psi: NDArray
  bound: number
  /** Per level: 1 when its wavenumber is well inside what the box states describe (for moving packets). */
  resolved: NDArray
  /** Per level: 1 when it is accurate enough to list (NumPy booleans arrive as whole numbers). */
  listed?: NDArray
  region: number[]
  view: number[]
  complete: boolean
}

/** A solve's levels, as the lab uses them. `most` cuts the list (see MOST_LEVELS). */
export function fromSolver(key: string, r: SolveAnswer, most = Infinity): Solution {
  const x = r.x.data as Float64Array
  const points = x.length
  // Only levels accurate enough to list: between hard walls every level is
  // bound, but the highest ones are not worth showing. (Older answers, and
  // the tests' stand-in, give only `resolved`.)
  let bound = r.bound
  const firstUnlisted = Array.prototype.indexOf.call((r.listed ?? r.resolved).data, 0)
  if (firstUnlisted >= 0) bound = Math.min(bound, firstUnlisted)
  bound = Math.min(bound, most)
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
    complete: r.complete !== false,
  }
}

/**
 * True for wells that always hold at least one bound level (in one
 * dimension, any well whose surroundings are level on both sides does).
 * When the solver lists none, that level lies too close to the rim to resolve,
 * so "No bound states" would be wrong.
 */
export function alwaysBound(s: Settings): boolean {
  if (s.kind === 'several') return Number(s.field ?? 0) === 0
  return ['finite', 'stepped', 'double', 'poschl-teller'].includes(String(s.kind))
}

/** Settings for hydrogen on the page: nothing can change (the region reaches past n = 6). */
export const HYDROGEN_SETTINGS: Settings = { kind: 'hydrogen', l: 0, radius: hydrogen.LARGEST, mass: 1 }

let hydrogenLevels: Solution | null = null
/** Hydrogen's six ℓ = 0 levels, from their formulas: nothing to solve. */
export function hydrogenSolution(): Solution {
  if (hydrogenLevels) return hydrogenLevels
  const h = hydrogen.levels()
  const V = Float64Array.from(h.x, (r) => -COULOMB / Math.max(r, 1e-4))
  hydrogenLevels = {
    key: settingsKey(HYDROGEN_SETTINGS),
    x: h.x,
    V,
    energies: h.energies,
    psi: h.psi,
    points: h.points,
    bound: h.energies.length,
    region: [0, hydrogen.LARGEST],
    view: [0, hydrogen.LARGEST],
    dx: hydrogen.STEP,
    complete: true,
  }
  return hydrogenLevels
}

/** What api.collapse_wide and api.keep_psi return: a state in the levels of a wide region. */
export interface FreeAnswer {
  x: NDArray
  V: NDArray
  region: number[]
  energies: NDArray
  psi: NDArray
  c_re: NDArray
  c_im: NDArray
  unrepresented: number
  /** When to pause, before anything could reflect from the wide region's walls (null: never). */
  pause_at: number | null
  n_states: number
  ms: number
}

/** A wide solve's levels in the same form as a solution (all of them, bound or not). */
export function fromFree(key: string, r: FreeAnswer): Solution {
  const x = r.x.data as Float64Array
  const energies = r.energies.data as Float64Array
  return {
    key,
    x,
    V: r.V.data as Float64Array,
    energies,
    psi: r.psi.data as Float64Array,
    points: x.length,
    bound: energies.length,
    region: [r.region[0], r.region[1]],
    view: [r.region[0], r.region[1]],
    dx: x[1] - x[0],
    complete: true,
  }
}

/** One level's wavefunction (a view into the solution, not a copy). */
export function levelRow(sol: Solution, n: number): Float64Array {
  return sol.psi.subarray(n * sol.points, (n + 1) * sol.points)
}

/** The x range the graphs show: the potential's view, a little wider when its ends are hard walls. */
export function displayRange(shape: Shape): [number, number] {
  const [a, b] = shape.view
  // Hydrogen: from the nucleus to a little past its wall.
  if (shape.radial) return [a, b + 0.06 * (b - a)]
  if (!shape.walls || shape.kind === 'infinite') return [a, b] // the infinite well's view already extends past its walls
  const pad = 0.06 * (b - a)
  return [a - pad, b + pad]
}

/** The most levels offered for potentials with no end of levels (rising potentials, walls, hydrogen). */
export const MOST_LEVELS = 30

/** Whether a potential has no end of levels, so the list is cut at MOST_LEVELS. */
export function unlimited(shape: Shape): boolean {
  return shape.limit === null || !Number.isFinite(shape.limit) || shape.radial
}

/**
 * The energy axis of the upper graph, set by the potential alone, so it stays
 * still while levels are stepped through:
 * - wells that level off: from just below the bottom to just above the rim;
 * - rising potentials: up to the potential at the graph's edges;
 * - the infinite well: up to its 6th level; hydrogen: from below its lowest
 *   level up to 0; a drawing: the energies a drawing may use.
 */
export function energyAxis(shape: Shape, s: Settings, range: [number, number]): [number, number] {
  const m = Number(s.mass)
  let lo: number
  let hi: number
  if (shape.kind === 'drawn') {
    lo = DRAW_LOW
    hi = DRAW_HIGH
    return [lo - 0.04 * (hi - lo), hi + 0.04 * (hi - lo)]
  }
  if (shape.kind === 'infinite') {
    const w = Number(s.width)
    lo = 0
    hi = (HBAR2_2M / m) * ((6 * Math.PI) / w) ** 2
  } else if (shape.radial) {
    const l = Number(s.l)
    lo = (-RYDBERG * m) / (l + 1) ** 2
    hi = 0
  } else {
    let vmin = Infinity
    let vmax = -Infinity
    const n = 600
    for (let i = 0; i <= n; i++) {
      const x = range[0] + ((range[1] - range[0]) * i) / n
      if (x < shape.region[0] || x > shape.region[1]) continue
      const v = shape.V(x)
      if (!Number.isFinite(v)) continue
      vmin = Math.min(vmin, v)
      vmax = Math.max(vmax, v)
    }
    lo = vmin
    hi = shape.limit !== null && Number.isFinite(shape.limit) && s.kind !== 'several' ? shape.limit : vmax
    // Several wells without a field level off at their rim, the limit.
    if (s.kind === 'several' && Number(s.field) === 0 && shape.limit !== null) hi = shape.limit
  }
  const span = Math.max(hi - lo, 1e-6)
  return [lo - 0.08 * span, hi + 0.12 * span]
}

/** The axis, made taller only when the selected level would be off the graph. */
export function axisFor(axis: [number, number], selected: number | null): [number, number] {
  if (selected === null || !Number.isFinite(selected)) return axis
  const [lo, hi] = axis
  const span = hi - lo
  if (selected > hi - 0.06 * span) return [lo, selected + 0.12 * span]
  if (selected < lo + 0.04 * span) return [selected - 0.08 * span, hi]
  return axis
}

/** Halfway between two axes, for a smooth change: t from 0 to 1. */
export function blendAxis(a: [number, number], b: [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Levels close together on screen, gathered under one label. */
export interface LevelGroup {
  /** Level numbers, lowest first. */
  levels: number[]
  /** Pixel height of the label (the middle of the group). */
  y: number
}

/**
 * Gathers levels (given by their pixel heights, lowest level first) into
 * groups: a level joins the group above it when it is less than `gap`
 * pixels from that group's last level.
 */
export function groupLevels(ys: number[], gap: number): LevelGroup[] {
  const groups: { levels: number[]; ys: number[] }[] = []
  ys.forEach((y, n) => {
    const g = groups[groups.length - 1]
    if (g && Math.abs(g.ys[g.ys.length - 1] - y) < gap) {
      g.levels.push(n)
      g.ys.push(y)
    } else groups.push({ levels: [n], ys: [y] })
  })
  return groups.map((g) => ({ levels: g.levels, y: (g.ys[0] + g.ys[g.ys.length - 1]) / 2 }))
}

/**
 * The probability between a and b (nm) for a density sampled at x: the
 * trapezoid rule on the grid, with the cells cut by a and b counted in part
 * (straight lines between grid values).
 */
export function regionProbability(x: ArrayLike<number>, density: ArrayLike<number>, a: number, b: number): number {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  let sum = 0
  for (let i = 0; i < x.length - 1; i++) {
    const x0 = x[i]
    const x1 = x[i + 1]
    const s = Math.max(lo, x0)
    const e = Math.min(hi, x1)
    if (e <= s) continue
    const at = (q: number) => density[i] + ((density[i + 1] - density[i]) * (q - x0)) / (x1 - x0)
    sum += ((at(s) + at(e)) / 2) * (e - s)
  }
  return sum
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

// ---------------------------------------------------------------- the Moving particle tab

/** What api.solve_moving returns: levels with their box-state amounts (row = level). */
export interface MovingAnswer {
  n_states: number
  x: NDArray
  V: NDArray
  energies: NDArray
  psi: NDArray
  vectors: NDArray
  region: number[]
  view: number[]
  ms: number
}

/** A Moving particle solve: the levels, and what is needed to make packets from them. */
export interface MovingSolution extends Solution {
  /** Box-state amounts, row n for level n (null for the saved opening, which has its packet's amounts instead). */
  vectors: Float64Array | null
  nStates: number
  mass: number
  quality: 'quick' | 'accurate'
  /** The saved opening's packet amounts (only for the saved opening). */
  saved: { cRe: Float64Array; cIm: Float64Array } | null
  /** How long the solve took in Python (ms; 0 for the saved opening). */
  ms: number
}

export function fromMoving(key: string, r: MovingAnswer, mass: number, quality: 'quick' | 'accurate'): MovingSolution {
  const x = r.x.data as Float64Array
  const energies = r.energies.data as Float64Array
  return {
    key,
    x,
    V: r.V.data as Float64Array,
    energies,
    psi: r.psi.data as Float64Array,
    points: x.length,
    bound: energies.length,
    region: [r.region[0], r.region[1]],
    view: [r.view[0], r.view[1]],
    dx: x[1] - x[0],
    complete: true,
    vectors: r.vectors.data as Float64Array,
    nStates: r.n_states,
    mass,
    quality,
    saved: null,
    ms: r.ms,
  }
}

interface SavedMoving {
  settings: Settings
  n_states: number
  region: number[]
  view: number[]
  x0: number
  dx: number
  points: number
  energies: number[]
  c_re: number[]
  c_im: number[]
  scale: number[]
  /** Base64 of little-endian 16-bit numbers, level after level, each times scale/32767. */
  psi: string
}

/** The Moving particle tab's saved opening (src/moving-opening.json). */
export function fromSavedMoving(saved: SavedMoving, V: (x: number) => number): MovingSolution {
  const points = saved.points
  const x = Float64Array.from({ length: points }, (_, i) => saved.x0 + i * saved.dx)
  const bytes = Uint8Array.from(atob(saved.psi), (ch) => ch.charCodeAt(0))
  const q = new DataView(bytes.buffer)
  const K = saved.energies.length
  const psi = new Float64Array(K * points)
  for (let n = 0; n < K; n++) {
    const s = saved.scale[n] / 32767
    for (let i = 0; i < points; i++) psi[n * points + i] = q.getInt16(2 * (n * points + i), true) * s
  }
  return {
    key: settingsKey(saved.settings),
    x,
    V: Float64Array.from(x, V),
    energies: Float64Array.from(saved.energies),
    psi,
    points,
    bound: K,
    region: [saved.region[0], saved.region[1]],
    view: [saved.view[0], saved.view[1]],
    dx: saved.dx,
    complete: true,
    vectors: null,
    nStates: saved.n_states,
    mass: Number(saved.settings.mass),
    quality: 'accurate',
    saved: { cRe: Float64Array.from(saved.c_re), cIm: Float64Array.from(saved.c_im) },
    ms: 0,
  }
}
