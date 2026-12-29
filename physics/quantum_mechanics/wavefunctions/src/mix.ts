/**
 * Superpositions of levels, how fast to play them, and position measurements.
 *
 * A mix is a list of terms: a level (numbered from 0), its share of the total
 * probability |c_n|², and its phase in degrees. Its amounts are
 * c_n = √share · e^(i phase). The shares always add up to 1.
 *
 * Pure calculation: imports only animate.ts; typed arrays and plain objects.
 * Units: energies in eV, time in fs, positions in nm.
 */
import { HBAR, type Levels } from './animate'

/** Planck's constant h = 2 pi hbar (eV fs). */
export const PLANCK = 2 * Math.PI * HBAR

export interface Term {
  /** Level number, from 0. */
  level: number
  /** Share of the total probability, 0 to 1. */
  share: number
  /** Phase in degrees, 0 to 360. */
  phase: number
}

/** The most levels in one mix. */
export const MOST_TERMS = 10
/** A level counts as part of the mix from this share up (for speed and labels). */
export const SIGNIFICANT = 1e-3

const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback)
const clamp01 = (v: number) => Math.min(1, Math.max(0, finite(v, 0)))
const wrap = (deg: number) => {
  const d = finite(deg, 0) % 360
  return d < 0 ? d + 360 : d
}

/** The same terms with shares that add up to 1 (equal shares if all are 0). */
export function normalize(terms: Term[]): Term[] {
  if (terms.length === 0) return []
  const shares = terms.map((t) => clamp01(t.share))
  const total = shares.reduce((a, b) => a + b, 0)
  return terms.map((t, i) => ({ level: t.level, phase: wrap(t.phase), share: total > 0 ? shares[i] / total : 1 / terms.length }))
}

/**
 * Sets one term's share; the others are rescaled in proportion so the total
 * stays 1. If the others are all 0, they share what is left equally.
 */
export function setShare(terms: Term[], index: number, share: number): Term[] {
  if (terms.length === 1) return normalize(terms.map((t) => ({ ...t, share: 1 })))
  const s = clamp01(share)
  const rest = terms.reduce((a, t, i) => (i === index ? a : a + clamp01(t.share)), 0)
  const others = terms.length - 1
  return normalize(
    terms.map((t, i) => {
      if (i === index) return { ...t, share: s }
      return { ...t, share: rest > 0 ? (clamp01(t.share) / rest) * (1 - s) : (1 - s) / others }
    }),
  )
}

export function setPhase(terms: Term[], index: number, phase: number): Term[] {
  return terms.map((t, i) => (i === index ? { ...t, phase: wrap(phase) } : t))
}

/** Adds a level with an equal share (1 / the new count); the others make room in proportion. */
export function addTerm(terms: Term[], level: number): Term[] {
  if (terms.length >= MOST_TERMS || terms.some((t) => t.level === level)) return terms
  const next = [...terms, { level, share: 0, phase: 0 }].sort((a, b) => a.level - b.level)
  return setShare(next, next.findIndex((t) => t.level === level), 1 / next.length)
}

/** Removes a level (never the last one); the rest are rescaled. */
export function removeTerm(terms: Term[], level: number): Term[] {
  if (terms.length <= 1) return terms
  return normalize(terms.filter((t) => t.level !== level))
}

/** Equal amounts of the given levels, all with phase 0. */
export function equal(levels: number[]): Term[] {
  return levels.map((level) => ({ level, share: 1 / levels.length, phase: 0 }))
}

/** Drops levels that no longer exist (count levels now); the rest are rescaled. */
export function dropMissing(terms: Term[], count: number): { terms: Term[]; dropped: number[] } {
  const keep = terms.filter((t) => t.level < count)
  const dropped = terms.filter((t) => t.level >= count).map((t) => t.level)
  return { terms: keep.length ? normalize(keep) : [], dropped }
}

/** The amounts c_n for `count` levels. */
export function amounts(terms: Term[], count: number): { cRe: Float64Array; cIm: Float64Array } {
  const cRe = new Float64Array(count)
  const cIm = new Float64Array(count)
  for (const t of terms) {
    if (t.level >= count) continue
    const a = Math.sqrt(t.share)
    const p = (t.phase * Math.PI) / 180
    cRe[t.level] = a * Math.cos(p)
    cIm[t.level] = a * Math.sin(p)
  }
  return { cRe, cIm }
}

/** Shares |c_n|² from amounts. */
export function sharesOf(cRe: Float64Array, cIm: Float64Array): Float64Array {
  return Float64Array.from(cRe, (re, n) => re * re + cIm[n] * cIm[n])
}

/** The average energy Σ |c_n|² E_n / Σ |c_n|²: the same at every time. */
export function averageEnergy(energies: ArrayLike<number>, shares: ArrayLike<number>): number {
  let num = 0
  let den = 0
  for (let n = 0; n < shares.length; n++) {
    num += shares[n] * energies[n]
    den += shares[n]
  }
  return den > 0 ? num / den : 0
}

/**
 * How fast to play a state, in femtoseconds per second on screen.
 *
 * - One level: it turns once in h / |E| and that takes about 4 seconds.
 * - More levels: one full back-and-forth between the two largest takes about
 *   4 seconds (|Ψ|² repeats every h / |E_a - E_b|).
 * - `turns` (when Re Ψ or Im Ψ are shown): never more than that many turns per
 *   second for any level with a real share, so Re Ψ and Im Ψ do not blur.
 *
 * `speed` multiplies the result before the cap, so the label stays true.
 */
export function playRate(energies: ArrayLike<number>, shares: ArrayLike<number>, speed = 1, turns: number | null = null): number {
  const sig: number[] = []
  for (let n = 0; n < shares.length; n++) if (shares[n] > SIGNIFICANT) sig.push(n)
  if (sig.length === 0) return speed
  let period: number
  if (sig.length === 1) period = PLANCK / Math.max(Math.abs(energies[sig[0]]), 1e-3)
  else {
    const [a, b] = [...sig].sort((i, j) => shares[j] - shares[i] || i - j)
    period = PLANCK / Math.max(Math.abs(energies[a] - energies[b]), 1e-6)
  }
  let rate = (period / 4) * speed
  if (turns !== null) {
    const top = sig.reduce((m, n) => Math.max(m, Math.abs(energies[n])), 0)
    if (top > 0) rate = Math.min(rate, (turns * PLANCK) / top)
  }
  return rate
}

/** The largest |Ψ| any time can reach: Σ |c_n| |ψ_n(x)|, at its highest x. */
export function peakBound(levels: Levels, cRe: ArrayLike<number>, cIm: ArrayLike<number>): number {
  const sum = new Float64Array(levels.points)
  for (let n = 0; n < cRe.length; n++) {
    const a = Math.hypot(cRe[n], cIm[n])
    if (a < 1e-9) continue
    const row = n * levels.points
    for (let i = 0; i < levels.points; i++) sum[i] += a * Math.abs(levels.psi[row + i])
  }
  let m = 0
  for (let i = 0; i < sum.length; i++) m = Math.max(m, sum[i])
  return m || 1
}

/** Trapezoid rule on a grid. */
export function integrate(x: ArrayLike<number>, f: (i: number) => number): number {
  let s = 0
  for (let i = 1; i < x.length; i++) s += 0.5 * (f(i) + f(i - 1)) * (x[i] - x[i - 1])
  return s
}

/** Average position ∫ x |Ψ|² / ∫ |Ψ|². */
export function averagePosition(x: ArrayLike<number>, density: ArrayLike<number>): number {
  const den = integrate(x, (i) => density[i])
  return den > 0 ? integrate(x, (i) => x[i] * density[i]) / den : 0
}

/** Standard deviation of a density on the grid. */
export function spread(x: ArrayLike<number>, density: ArrayLike<number>): number {
  const m = averagePosition(x, density)
  const den = integrate(x, (i) => density[i])
  return den > 0 ? Math.sqrt(Math.max(0, integrate(x, (i) => (x[i] - m) ** 2 * density[i]) / den)) : 0
}

/**
 * "Sloshing packet": a single hump at rest, off to one side, as wide as the
 * lowest level, made from the first `count` levels. Returns the amounts and
 * `captured`, the share of the hump the levels hold (1 = all of it).
 * For the harmonic oscillator this is a coherent state: it keeps its shape
 * and sloshes with the classical period.
 */
export function sloshingPacket(levels: Levels, x: Float64Array, count: number): { cRe: Float64Array; cIm: Float64Array; captured: number; center: number; width: number } {
  const n = Math.min(count, levels.energies.length)
  const cRe = new Float64Array(n)
  const cIm = new Float64Array(n)
  if (n === 0) return { cRe, cIm, captured: 0, center: 0, width: 0 }
  const d0 = Float64Array.from(levels.psi.subarray(0, levels.points), (v) => v * v)
  const mid = averagePosition(x, d0)
  const width = spread(x, d0)
  const center = mid - 2.5 * width
  // ψ of the hump: a Gaussian whose |ψ|² has standard deviation `width`.
  const g = Float64Array.from(x, (q) => (2 * Math.PI * width * width) ** -0.25 * Math.exp(-((q - center) ** 2) / (4 * width * width)))
  const total = integrate(x, (i) => g[i] * g[i])
  let held = 0
  for (let k = 0; k < n; k++) {
    const row = k * levels.points
    const c = integrate(x, (i) => levels.psi[row + i] * g[i]) / Math.sqrt(total)
    cRe[k] = c
    held += c * c
  }
  const norm = Math.sqrt(held) || 1
  for (let k = 0; k < n; k++) cRe[k] /= norm
  return { cRe, cIm, captured: held, center, width }
}

/** A small seeded random generator (mulberry32): same seed, same numbers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * `count` position measurements, each on a fresh copy of the state: drawn
 * from |Ψ|² on the grid (straight lines between grid values).
 */
export function measure(x: ArrayLike<number>, density: ArrayLike<number>, count: number, random: () => number): Float64Array {
  const n = x.length
  const cum = new Float64Array(n)
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + 0.5 * (density[i] + density[i - 1]) * (x[i] - x[i - 1])
  const total = cum[n - 1]
  const out = new Float64Array(count)
  for (let k = 0; k < count; k++) {
    const u = random() * total
    // The cell holding u, by bisection.
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (cum[m] < u) lo = m
      else hi = m
    }
    // Inside the cell the density is a straight line: solve for the position exactly.
    const d0 = density[lo]
    const d1 = density[hi]
    const h = x[hi] - x[lo]
    const r = u - cum[lo]
    const slope = (d1 - d0) / h
    let s: number
    if (Math.abs(slope) < 1e-12 * Math.max(d0, 1e-300)) s = d0 > 0 ? r / d0 : 0.5 * h
    else s = (-d0 + Math.sqrt(Math.max(0, d0 * d0 + 2 * slope * r))) / slope
    out[k] = x[lo] + Math.min(h, Math.max(0, s))
  }
  return out
}

/** Counts of positions in `bins` equal bins over [lo, hi], scaled so the bars match |Ψ|² (per nm). */
export function histogram(positions: ArrayLike<number>, lo: number, hi: number, bins: number): { counts: Uint32Array; heights: Float64Array; width: number } {
  const counts = new Uint32Array(bins)
  const width = (hi - lo) / bins
  for (let k = 0; k < positions.length; k++) {
    const b = Math.floor((positions[k] - lo) / width)
    if (b >= 0 && b < bins) counts[b]++
  }
  const total = positions.length || 1
  const heights = Float64Array.from(counts, (c) => c / (total * width))
  return { counts, heights, width }
}
