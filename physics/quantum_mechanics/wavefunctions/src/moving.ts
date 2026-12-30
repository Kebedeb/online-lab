/**
 * The Moving particle tab: wave packets in open surroundings.
 *
 * The solver (api.solve_moving) gives the levels of the region three times
 * as wide as the graph, with each level's amounts of the region's box states
 * sin(jπ(x − a)/L). A Gaussian packet's amounts of the box states have a
 * closed form (below), so a packet's amounts of the levels follow at once
 * from the last solve, without calling Python: dragging the particle never
 * waits for a solve. Everything else here is what the page needs to run the
 * particle: the chances on each side, when to pause, the playing speed, and
 * where a packet may start.
 *
 * Units: eV, nm, fs, electron masses. Imports nothing from the website.
 * tests/moving.test.ts checks this file; the accuracy of whole runs is
 * checked by tests/test_moving.py (Python) and, through this file, by the
 * page's moving.node.test.ts (the real solver in Pyodide).
 */
import { HBAR, type Levels } from './animate'
import { HBAR2_2M, MOVING_VIEW, type Shape } from './potentials'

/** The run pauses by itself when less than this share is left on the graph. */
export const ON_GRAPH_END = 0.005
/** A part has left the graph once more than this share lies outside it. */
export const LEFT_GRAPH = 1e-4
/** The fastest part of a packet that matters: wavenumber k0 + SPEED_SPREAD σk (σk = 1/(2 width)). */
export const SPEED_SPREAD = 4
/** At normal speed the particle crosses the graph in this many seconds. */
export const CROSS_SECONDS = 6
/** "Inside" or "Between" is shown only from this share up. */
export const NAMED_LEAST = 0.001
/** A packet starts at least this many widths clear of the barrier, step or well. */
export const CLEAR = 2
/** ...and at least this many widths inside the graph's ends. */
export const ON_GRAPH = 1.5
/** A drawing "changes height" where neighbouring samples differ by more than this (eV), as in states.py. */
const FLAT = 1e-9

/** One packet as the panel describes it. */
export interface Packet {
  /** Center (nm). */
  x: number
  /** Standard deviation of |Ψ|² (nm). */
  width: number
  /** Energy (eV): the "Particle energy" line. Its kinetic part is energy − V(x). */
  energy: number
  direction: 1 | -1
  /** The second packet's share of the total probability (0–1), and its phase (degrees). */
  share?: number
  phase?: number
}

/** The levels of one solve for this tab. */
export interface MovingLevels extends Levels {
  x: Float64Array
  /** Box-state amounts: row n holds level n's amounts of the nStates box states. */
  vectors: Float64Array
  nStates: number
  region: [number, number]
  mass: number
}

/** Kinetic energy (eV) of a packet where it starts. */
export const kinetic = (shape: Shape, p: Packet) => Math.max(0, p.energy - shape.V(p.x))

/** Mean wavenumber (1/nm), signed by direction. */
export const wavenumber = (kin: number, mass: number, direction: number) => direction * Math.sqrt((Math.max(kin, 0) * mass) / HBAR2_2M)

/** Group speed ħk/m (nm/fs) of a wave with this kinetic energy. */
export const groupSpeed = (kin: number, mass: number) => (2 * HBAR2_2M * Math.abs(wavenumber(kin, mass, 1))) / (HBAR * mass)

/** The speed of the fastest part of these packets that matters (nm/fs). */
export function fastest(kinetics: { kinetic: number; width: number }[], mass: number): number {
  let v = 0
  for (const p of kinetics) {
    const k = Math.abs(wavenumber(p.kinetic, mass, 1)) + SPEED_SPREAD / (2 * p.width)
    v = Math.max(v, (2 * HBAR2_2M * k) / (HBAR * mass))
  }
  return v
}

/**
 * Adds a Gaussian packet's amounts of the box states to (re, im), times the
 * weight (wRe + i wIm). The packet ψ(x) = (2πσ²)^(−1/4) exp(−(x − x0)²/4σ² + ik0x)
 * is taken over the whole line; it must lie well inside the region.
 *
 *   ∫ e^(iqx) ψ(x) dx = (8πσ²)^(1/4) exp(−σ²(q + k0)² + i(q + k0)x0)  =: G(q)
 *   b_j = √(2/L) ∫ sin(k_j (x − a)) ψ(x) dx = √(2/L) (e^(−ik_j a) G(k_j) − e^(ik_j a) G(−k_j)) / 2i
 */
export function addBoxAmounts(
  region: [number, number],
  nStates: number,
  p: { x: number; width: number; k0: number },
  wRe: number,
  wIm: number,
  re: Float64Array,
  im: Float64Array,
): void {
  const [a, b] = region
  const L = b - a
  const s2 = p.width * p.width
  const size = Math.pow(8 * Math.PI * s2, 0.25) * Math.sqrt(2 / L)
  for (let j = 1; j <= nStates; j++) {
    const kj = (j * Math.PI) / L
    const m1 = size * Math.exp(-s2 * (kj + p.k0) ** 2)
    const m2 = size * Math.exp(-s2 * (p.k0 - kj) ** 2)
    if (m1 < 1e-300 && m2 < 1e-300) continue
    const t1 = -kj * a + (kj + p.k0) * p.x
    const t2 = kj * a + (p.k0 - kj) * p.x
    // Z = X − Y; b = Z / 2i = (Z.im − i Z.re) / 2.
    const zRe = m1 * Math.cos(t1) - m2 * Math.cos(t2)
    const zIm = m1 * Math.sin(t1) - m2 * Math.sin(t2)
    const bRe = zIm / 2
    const bIm = -zRe / 2
    re[j - 1] += wRe * bRe - wIm * bIm
    im[j - 1] += wRe * bIm + wIm * bRe
  }
}

/** The weights of one or two packets: the second one's share of the probability and its phase. */
export function weights(packets: Packet[]): { re: number; im: number }[] {
  if (packets.length < 2) return [{ re: 1, im: 0 }]
  const s = Math.min(1, Math.max(0, packets[1].share ?? 0.5))
  const phi = ((packets[1].phase ?? 0) * Math.PI) / 180
  return [
    { re: Math.sqrt(1 - s), im: 0 },
    { re: Math.sqrt(s) * Math.cos(phi), im: Math.sqrt(s) * Math.sin(phi) },
  ]
}

/**
 * The amounts of the levels for these packets, normalized; `held`: the
 * share of the packets the levels hold (the rest lies above the levels kept);
 * `total`: the probability of the packets' sum before normalizing (1 for one
 * packet; it differs from 1 for two that overlap, and is 0 if they cancel).
 * When the packets overlap, normalizing their sum is what makes the total 1.
 */
export function packetAmounts(levels: MovingLevels, shape: Shape, packets: Packet[]): { cRe: Float64Array; cIm: Float64Array; held: number; total: number } {
  const N = levels.nStates
  const bRe = new Float64Array(N)
  const bIm = new Float64Array(N)
  const w = weights(packets)
  packets.forEach((p, i) => {
    const k0 = wavenumber(kinetic(shape, p), levels.mass, p.direction)
    addBoxAmounts(levels.region, N, { x: p.x, width: p.width, k0 }, w[i].re, w[i].im, bRe, bIm)
  })
  let total = 0
  for (let j = 0; j < N; j++) total += bRe[j] * bRe[j] + bIm[j] * bIm[j]
  const K = levels.energies.length
  const cRe = new Float64Array(K)
  const cIm = new Float64Array(K)
  let held = 0
  for (let n = 0; n < K; n++) {
    const row = n * N
    let r = 0
    let q = 0
    for (let j = 0; j < N; j++) {
      const v = levels.vectors[row + j]
      r += v * bRe[j]
      q += v * bIm[j]
    }
    cRe[n] = r
    cIm[n] = q
    held += r * r + q * q
  }
  const norm = Math.sqrt(held) || 1
  for (let n = 0; n < K; n++) {
    cRe[n] /= norm
    cIm[n] /= norm
  }
  return { cRe, cIm, held: total > 0 ? Math.min(1, held / total) : 0, total }
}

/** The first and last positions on the graph where the potential changes height, or null if it is flat. */
export function changes(shape: Shape): [number, number] | null {
  const [va, vb] = shape.view
  const n = 24001
  let first = -1
  let last = -1
  let prev = shape.V(va)
  for (let i = 1; i < n; i++) {
    const x = va + ((vb - va) * i) / (n - 1)
    const v = shape.V(x)
    if (Math.abs(v - prev) > FLAT) {
      if (first < 0) first = i - 1
      last = i
    }
    prev = v
  }
  if (first < 0) return null
  return [va + ((vb - va) * first) / (n - 1), va + ((vb - va) * last) / (n - 1)]
}

/** Where the chances are split, and their names (as states.py's sides). Empty space: none. */
export function sides(shape: Shape): { cuts: number[]; names: string[] } {
  let j: number[]
  if (shape.kind === 'drawn') {
    const span = changes(shape)
    j = span ? [span[0], span[1]] : []
  } else j = [...shape.jumps].sort((p, q) => p - q)
  if (shape.kind === 'empty' || j.length === 0) return { cuts: [], names: [] }
  if (shape.kind === 'step' || j[0] === j[j.length - 1]) return { cuts: [j[0]], names: ['Left', 'Right'] }
  return { cuts: [j[0], j[j.length - 1]], names: ['Left', shape.kind === 'two-barriers' ? 'Between' : 'Inside', 'Right'] }
}

/** The probability on each side of the cuts, over the whole grid (so parts already off the graph count). Sums to 1. */
export function chances(x: ArrayLike<number>, density: ArrayLike<number>, cuts: number[]): number[] {
  const out = new Array<number>(cuts.length + 1).fill(0)
  let side = 0
  let total = 0
  for (let i = 1; i < x.length; i++) {
    const x0 = x[i - 1]
    const x1 = x[i]
    const piece = 0.5 * (density[i - 1] + density[i]) * (x1 - x0)
    total += piece
    // A piece that holds a cut is split by position.
    let lo = x0
    let rest = piece
    while (side < cuts.length && cuts[side] < x1) {
      const part = (piece * (Math.max(cuts[side], lo) - lo)) / (x1 - x0)
      out[side] += part
      rest -= part
      lo = Math.max(cuts[side], lo)
      side++
    }
    out[side] += rest
  }
  return total > 0 ? out.map((v) => v / total) : out
}

/** The share of the probability on the graph. */
export function onGraph(x: ArrayLike<number>, density: ArrayLike<number>, view: [number, number]): number {
  let inside = 0
  let total = 0
  for (let i = 1; i < x.length; i++) {
    const piece = 0.5 * (density[i - 1] + density[i]) * (x[i] - x[i - 1])
    total += piece
    const lo = Math.max(view[0], x[i - 1])
    const hi = Math.min(view[1], x[i])
    if (hi > lo) inside += (piece * (hi - lo)) / (x[i] - x[i - 1])
  }
  return total > 0 ? inside / total : 0
}

/**
 * The latest moment the run may go on to: a part that left the graph at
 * `leftAt`, moving at most at speed v, reaches the hidden region's end
 * (`margin` away) and comes back no sooner than leftAt + 2·margin/v.
 */
export const returnTime = (leftAt: number, region: [number, number], view: [number, number], v: number) =>
  leftAt + (2 * Math.min(view[0] - region[0], region[1] - view[1])) / Math.max(v, 1e-9)

/** Femtoseconds per second on screen: the fastest packet crosses the graph in CROSS_SECONDS at speed 1. */
export function crossRate(kinetics: number[], mass: number, speed = 1, width = 2 * MOVING_VIEW): number {
  const v = Math.max(...kinetics.map((k) => groupSpeed(k, mass)), 1e-6)
  return (width / v / CROSS_SECONDS) * speed
}

/** The span a packet must keep clear of: the barrier, step, well or drawing (null in empty space). */
export function obstacle(shape: Shape): [number, number] | null {
  const { cuts } = sides(shape)
  if (cuts.length === 0) return null
  return [cuts[0], cuts[cuts.length - 1]]
}

/** The widest packet that fits between the graph's left end and the obstacle (nm). */
export function widest(shape: Shape, max: number): number {
  const o = obstacle(shape)
  const room = o ? Math.min(o[0] - shape.view[0], shape.view[1] - o[1]) : shape.view[1] - shape.view[0]
  return Math.min(max, room / (CLEAR + ON_GRAPH))
}

/**
 * Where a packet of this width may start: on the graph, and clear of the
 * obstacle on the side it is on. `side` is the side to keep (−1 left, 1 right).
 */
export function startRange(shape: Shape, width: number, side: -1 | 1): [number, number] {
  let lo = shape.view[0] + ON_GRAPH * width
  let hi = shape.view[1] - ON_GRAPH * width
  const o = obstacle(shape)
  if (o) {
    if (side < 0) hi = Math.min(hi, o[0] - CLEAR * width)
    else lo = Math.max(lo, o[1] + CLEAR * width)
  }
  if (lo > hi) lo = hi = (lo + hi) / 2
  return [lo, hi]
}

/** Which side of the obstacle a position is on. */
export function sideOf(shape: Shape, x: number): -1 | 1 {
  const o = obstacle(shape)
  if (!o) return x <= 0 ? -1 : 1
  return x < (o[0] + o[1]) / 2 ? -1 : 1
}

/** A packet moved back where it may start (and narrowed if it cannot fit), keeping its side. */
export function fit(shape: Shape, p: Packet, widthMax: number, side = sideOf(shape, p.x)): Packet {
  const width = Math.min(p.width, widest(shape, widthMax))
  const [lo, hi] = startRange(shape, width, side)
  return { ...p, width, x: Math.min(hi, Math.max(lo, p.x)) }
}

/**
 * The second packet: on the other side, heading toward the first, with the
 * same energy and width (its energy is raised only where the ground on that
 * side is higher than the energy, so it can move at all).
 */
export function secondPacket(shape: Shape, first: Packet, widthMax: number, leastKinetic: number): Packet {
  const side = (-sideOf(shape, first.x)) as -1 | 1
  const o = obstacle(shape)
  const mirror = o ? o[0] + o[1] - first.x : -first.x
  const energy = Math.max(first.energy, shape.V(mirror) + leastKinetic)
  return fit(shape, { ...first, x: mirror, energy, direction: (-first.direction) as 1 | -1, share: 0.5, phase: 0 }, widthMax, side)
}

/**
 * Watches a run and says when it must pause: once less than ON_GRAPH_END is
 * on the graph ("left"), or at the latest just before anything reflected
 * from the hidden region's ends could be back on the graph ("return"). Time
 * only moves forward between calls; start a new one after Restart.
 */
export class RunEnd {
  /** The time when a part first left the graph (null: not yet). */
  leftAt: number | null = null
  readonly region: [number, number]
  readonly view: [number, number]
  readonly speed: number

  constructor(region: [number, number], view: [number, number], speed: number) {
    this.region = region
    this.view = view
    this.speed = speed
  }

  /** The latest time the run may reach (Infinity until a part has left the graph). */
  get latest(): number {
    return this.leftAt === null ? Infinity : returnTime(this.leftAt, this.region, this.view, this.speed)
  }

  /** Records the share on the graph at time t (reached from `before`); returns "left" if the run ends there. */
  observe(t: number, on: number, before: number): 'left' | null {
    if (this.leftAt === null && 1 - on > LEFT_GRAPH) this.leftAt = Math.max(0, before)
    return t > 0 && on < ON_GRAPH_END ? 'left' : null
  }

  copy(): RunEnd {
    const out = new RunEnd(this.region, this.view, this.speed)
    out.leftAt = this.leftAt
    return out
  }
}

/** One chance as shown: its name and its percentage (one decimal). */
export interface ShownChance {
  name: string
  percent: number
  /** Which side it is: 0 is the leftmost. */
  side: number
}

/**
 * The chances as the page shows them. "Inside" and "Between" are left out
 * below NAMED_LEAST, and their share is spread over the others, so the
 * shown ones always total exactly 100.0% (largest remainders, to 0.1%).
 * `ended`: a one-packet run that has ended, and the direction the packet set
 * out in; the sides are then named Reflected and Transmitted.
 */
export function shownChances(values: number[], names: string[], ended: 1 | -1 | null = null): ShownChance[] {
  if (values.length === 0) return []
  const keep = values.map((v, i) => !(i > 0 && i < values.length - 1 && v < NAMED_LEAST))
  const kept = values.map((v, i) => (keep[i] ? Math.max(0, v) : 0))
  const sum = kept.reduce((a, b) => a + b, 0) || 1
  const tenths = kept.map((v) => (1000 * v) / sum)
  const floors = tenths.map(Math.floor)
  let left = 1000 - floors.reduce((a, b) => a + b, 0)
  const order = tenths.map((v, i) => [v - floors[i], i] as const).filter(([, i]) => keep[i]).sort((p, q) => q[0] - p[0])
  for (const [, i] of order) {
    if (left <= 0) break
    floors[i]++
    left--
  }
  const out: ShownChance[] = []
  values.forEach((_, i) => {
    if (!keep[i]) return
    let name = names[i]
    if (ended !== null && values.length >= 2) {
      const last = values.length - 1
      if (i === 0) name = ended > 0 ? 'Reflected' : 'Transmitted'
      else if (i === last) name = ended > 0 ? 'Transmitted' : 'Reflected'
    }
    out.push({ name, percent: floors[i] / 10, side: i })
  })
  return out
}

/** Whether a packet heads toward the obstacle (so its run can end in Reflected and Transmitted). */
export function headsToward(shape: Shape, p: Packet): boolean {
  const o = obstacle(shape)
  if (!o) return false
  return p.direction > 0 ? p.x < o[0] : p.x > o[1]
}

/** The energy graph's axis for the Moving particle tab: the surroundings and every energy a packet may have. */
export function movingEnergyAxis(shape: Shape, energyMax: number, low?: number, high?: number): [number, number] {
  let lo = 0
  let hi = energyMax
  if (low !== undefined && high !== undefined) {
    lo = low
    hi = high
  } else {
    const [a, b] = shape.view
    for (let i = 0; i <= 1200; i++) {
      const v = shape.V(a + ((b - a) * i) / 1200)
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  }
  const span = hi - lo
  return [lo - 0.08 * span, hi + 0.1 * span]
}
