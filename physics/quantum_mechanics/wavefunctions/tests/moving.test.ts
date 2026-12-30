import {
  headsToward,
  movingEnergyAxis,
  shownChances,
  addBoxAmounts,
  chances,
  changes,
  CLEAR,
  crossRate,
  fit,
  groupSpeed,
  ON_GRAPH,
  onGraph,
  type MovingLevels,
  packetAmounts,
  returnTime,
  secondPacket,
  sides,
  startRange,
  widest,
} from '../src/moving'
import { HBAR2_2M, MOVING_KINDS, PARTICLE, shape } from '../src/potentials'
import { toPoints, emptyDrawing } from '../src/drawing'

// Model tests use Vitest globals (no import from 'vitest'): model folders have no node_modules.

const region: [number, number] = [-18, 18]
const L = region[1] - region[0]

/** Box states as levels: each level is one box state (so amounts are the box amounts). */
function boxLevels(N: number, points = 3 * N + 1): MovingLevels {
  const x = Float64Array.from({ length: points }, (_, i) => region[0] + (L * i) / (points - 1))
  const psi = new Float64Array(N * points)
  const vectors = new Float64Array(N * N)
  for (let n = 0; n < N; n++) {
    vectors[n * N + n] = 1
    for (let i = 0; i < points; i++) psi[n * points + i] = Math.sqrt(2 / L) * Math.sin(((n + 1) * Math.PI * (x[i] - region[0])) / L)
  }
  return { x, psi, points, energies: Float64Array.from({ length: N }, (_, n) => HBAR2_2M * ((n + 1) * Math.PI / L) ** 2), vectors, nStates: N, region, mass: 1 }
}

function gaussian(x: number, x0: number, s: number, k0: number): [number, number] {
  const m = (2 * Math.PI * s * s) ** -0.25 * Math.exp(-((x - x0) ** 2) / (4 * s * s))
  return [m * Math.cos(k0 * x), m * Math.sin(k0 * x)]
}

describe('a packet in box states, in closed form', () => {
  it('matches the integral done numerically', () => {
    const N = 300
    const re = new Float64Array(N)
    const im = new Float64Array(N)
    const p = { x: -3.5, width: 0.6, k0: 11.456 }
    addBoxAmounts(region, N, p, 1, 0, re, im)
    const M = 200_000
    const h = L / M
    for (const j of [1, 50, 137, 140, 200, 299]) {
      let r = 0
      let q = 0
      for (let i = 0; i < M; i++) {
        const x = region[0] + (i + 0.5) * h
        const s = Math.sqrt(2 / L) * Math.sin((j * Math.PI * (x - region[0])) / L)
        const [gr, gi] = gaussian(x, p.x, p.width, p.k0)
        r += s * gr * h
        q += s * gi * h
      }
      expect(re[j - 1]).toBeCloseTo(r, 10)
      expect(im[j - 1]).toBeCloseTo(q, 10)
    }
  })

  it('holds the whole packet when the box states can (Parseval)', () => {
    const lv = boxLevels(500)
    const sh = shape({ kind: 'empty', mass: 1 })
    const { cRe, cIm, held } = packetAmounts(lv, sh, [{ x: -3.5, width: 0.6, energy: 5, direction: 1 }])
    expect(held).toBeCloseTo(1, 9)
    let total = 0
    for (let n = 0; n < cRe.length; n++) total += cRe[n] ** 2 + cIm[n] ** 2
    expect(total).toBeCloseTo(1, 12)
  })

  it('normalizes two overlapping packets as one state', () => {
    const lv = boxLevels(500)
    const sh = shape({ kind: 'empty', mass: 1 })
    const p = { x: 0, width: 0.6, energy: 5, direction: 1 as const }
    // The same packet twice, in phase: the sum is twice the packet, normalized to one.
    const one = packetAmounts(lv, sh, [p])
    const two = packetAmounts(lv, sh, [p, { ...p, share: 0.5, phase: 0 }])
    for (const n of [130, 137, 145]) expect(two.cRe[n]).toBeCloseTo(one.cRe[n], 12)
    // Out of phase they cancel; nothing is left to normalize.
    const none = packetAmounts(lv, sh, [p, { ...p, share: 0.5, phase: 180 }])
    expect(none.total).toBeLessThan(1e-12)
    expect(two.total).toBeCloseTo(2, 9)
  })
})

describe('chances', () => {
  const x = Float64Array.from({ length: 1001 }, (_, i) => -10 + (20 * i) / 1000)
  const flat = new Float64Array(1001).fill(1)
  it('split the probability at the cuts and always add up to 1', () => {
    const c = chances(x, flat, [-0.1, 0.1])
    expect(c[0]).toBeCloseTo(9.9 / 20, 12)
    expect(c[1]).toBeCloseTo(0.2 / 20, 12)
    expect(c[2]).toBeCloseTo(9.9 / 20, 12)
    for (let k = 0; k < 50; k++) {
      const d = Float64Array.from(x, (q) => Math.exp(-((q - 3 * Math.sin(k)) ** 2)) + 0.01 * ((k * q) % 1) ** 2)
      const cuts = [Math.cos(k) * 4 - 1, Math.cos(k) * 4 + 1]
      expect(chances(x, d, cuts).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    }
  })

  it('count what is on the graph', () => {
    expect(onGraph(x, flat, [-6, 6])).toBeCloseTo(12 / 20, 12)
  })

  it('are named by place for each kind of surroundings', () => {
    expect(sides(shape({ kind: 'empty', mass: 1 }))).toEqual({ cuts: [], names: [] })
    expect(sides(shape({ kind: 'barrier', mass: 1, height: 6, width: 0.2 }))).toEqual({ cuts: [-0.1, 0.1], names: ['Left', 'Inside', 'Right'] })
    expect(sides(shape({ kind: 'open-well', mass: 1, depth: 5, width: 1 })).names).toEqual(['Left', 'Inside', 'Right'])
    expect(sides(shape({ kind: 'step', mass: 1, height: 3 }))).toEqual({ cuts: [0], names: ['Left', 'Right'] })
    expect(sides(shape({ kind: 'two-barriers', mass: 1, height: 6, width: 0.2, gap: 1 }))).toEqual({ cuts: [-0.7, 0.7], names: ['Left', 'Between', 'Right'] })
  })

  it('for a drawing, split where it first and last changes height', () => {
    const flatDrawing = shape({ kind: 'drawn', mass: 1, open: 1, points: toPoints(emptyDrawing()) })
    expect(changes(flatDrawing)).toBeNull()
    expect(sides(flatDrawing).cuts).toEqual([])
    const v = emptyDrawing()
    for (let i = 40; i < 60; i++) v[i] = 3
    for (let i = 100; i < 120; i++) v[i] = 1
    const s = shape({ kind: 'drawn', mass: 1, open: 1, points: toPoints(v) })
    const [lo, hi] = sides(s).cuts
    expect(lo).toBeCloseTo(-1, 2)
    expect(hi).toBeCloseTo(1, 2)
    // No walls: beyond the drawing, it goes on at its end heights.
    v[0] = 2
    v[159] = -1
    const t = shape({ kind: 'drawn', mass: 1, open: 1, points: toPoints(v) })
    expect(t.V(-5)).toBe(2)
    expect(t.V(5)).toBe(-1)
    expect(t.walls).toBe(false)
    expect(t.region).toEqual([-18, 18])
  })
})

describe('the surroundings', () => {
  it('are the shapes potentials.py makes', () => {
    const b = shape({ kind: 'barrier', mass: 1, height: 6, width: 0.2 })
    expect([b.V(-0.11), b.V(0), b.V(0.11)]).toEqual([0, 6, 0])
    const w = shape({ kind: 'open-well', mass: 1, depth: 5, width: 1 })
    expect([w.V(-0.6), w.V(0), w.V(0.6)]).toEqual([0, -5, 0])
    const s = shape({ kind: 'step', mass: 1, height: -2 })
    expect([s.V(-1), s.V(1)]).toEqual([0, -2])
    const t = shape({ kind: 'two-barriers', mass: 1, height: 6, width: 0.2, gap: 1 })
    expect([t.V(-0.6), t.V(0), t.V(0.6), t.V(0.8)]).toEqual([6, 0, 6, 0])
    for (const k of MOVING_KINDS) {
      const sh = shape({ kind: k.kind, mass: 1 })
      expect(sh.view).toEqual([-6, 6])
      expect(sh.region).toEqual([-18, 18])
      expect(sh.walls).toBe(false)
    }
  })
})

describe('where a packet may start', () => {
  const widthMax = PARTICLE.find((p) => p.id === 'width')!.max
  const barrier = shape({ kind: 'barrier', mass: 1, height: 6, width: 0.2 })
  it('keeps clear of the barrier and on the graph', () => {
    const [lo, hi] = startRange(barrier, 0.6, -1)
    expect(lo).toBeCloseTo(-6 + ON_GRAPH * 0.6, 12)
    expect(hi).toBeCloseTo(-0.1 - CLEAR * 0.6, 12)
    expect(fit(barrier, { x: 0, width: 0.6, energy: 5, direction: 1 }, widthMax, -1).x).toBeCloseTo(hi, 12)
    expect(fit(barrier, { x: -9, width: 0.6, energy: 5, direction: 1 }, widthMax).x).toBeCloseTo(lo, 12)
  })

  it('narrows a packet that cannot fit beside a wide well', () => {
    const well = shape({ kind: 'open-well', mass: 1, depth: 5, width: 3 })
    expect(widest(well, widthMax)).toBeCloseTo(4.5 / (CLEAR + ON_GRAPH), 12)
    const p = fit(well, { x: -3.5, width: 1.5, energy: 5, direction: 1 }, widthMax)
    expect(p.width).toBeLessThan(1.5)
    const [lo, hi] = startRange(well, p.width, -1)
    expect(lo).toBeLessThanOrEqual(hi + 1e-12)
  })

  it('puts a second packet on the other side, heading back', () => {
    const q = secondPacket(barrier, { x: -3.5, width: 0.6, energy: 5, direction: 1 }, widthMax, 0.5)
    expect(q.x).toBeCloseTo(3.5, 12)
    expect(q.direction).toBe(-1)
    expect(q.energy).toBe(5)
    // A step higher than the energy: the second packet gets enough energy to move.
    const step = shape({ kind: 'step', mass: 1, height: 7 })
    expect(secondPacket(step, { x: -3.5, width: 0.6, energy: 5, direction: 1 }, widthMax, 0.5).energy).toBeCloseTo(7.5, 12)
  })
})

describe('time', () => {
  it('crosses the graph in 6 seconds at normal speed', () => {
    const v = groupSpeed(5, 1)
    expect(v).toBeCloseTo((2 * HBAR2_2M * Math.sqrt(5 / HBAR2_2M)) / 0.6582119569, 12)
    expect(crossRate([5], 1) * 6 * v).toBeCloseTo(12, 9)
    expect(crossRate([5, 1], 1)).toBeCloseTo(crossRate([5], 1), 12)
  })

  it('pauses before anything from the hidden ends could come back', () => {
    expect(returnTime(2, [-18, 18], [-6, 6], 1.5)).toBeCloseTo(2 + 24 / 1.5, 12)
  })
})

describe('the chances as shown', () => {
  it('total exactly 100.0%, leave out a small Inside, and name an ended run', () => {
    const many = [
      [0.3333, 0.3333, 0.3334],
      [0.7181, 0.0004, 0.2815],
      [0.5, 0.5],
      [0.12345, 0.0009, 0.87565],
    ]
    for (const v of many) {
      const names = v.length === 2 ? ['Left', 'Right'] : ['Left', 'Inside', 'Right']
      const shown = shownChances(v, names)
      expect(Math.round(10 * shown.reduce((a, c) => a + c.percent, 0))).toBe(1000)
    }
    expect(shownChances([0.7181, 0.0004, 0.2815], ['Left', 'Inside', 'Right']).map((c) => c.name)).toEqual(['Left', 'Right'])
    expect(shownChances([0.7, 0.002, 0.298], ['Left', 'Between', 'Right']).map((c) => c.name)).toEqual(['Left', 'Between', 'Right'])
    expect(shownChances([0.718, 0.282], ['Left', 'Right'], 1).map((c) => c.name)).toEqual(['Reflected', 'Transmitted'])
    expect(shownChances([0.282, 0.718], ['Left', 'Right'], -1).map((c) => `${c.name} ${c.percent}`)).toEqual(['Transmitted 28.2', 'Reflected 71.8'])
    expect(shownChances([], [])).toEqual([])
  })

  it('know whether a packet heads toward the obstacle', () => {
    const s = shape({ kind: 'barrier', mass: 1, height: 6, width: 0.2 })
    expect(headsToward(s, { x: -3.5, width: 0.6, energy: 5, direction: 1 })).toBe(true)
    expect(headsToward(s, { x: -3.5, width: 0.6, energy: 5, direction: -1 })).toBe(false)
    expect(headsToward(s, { x: 3, width: 0.6, energy: 5, direction: -1 })).toBe(true)
    expect(headsToward(shape({ kind: 'empty', mass: 1 }), { x: -3, width: 0.6, energy: 5, direction: 1 })).toBe(false)
  })

  it('give an energy axis that holds the surroundings and every particle energy', () => {
    const [lo, hi] = movingEnergyAxis(shape({ kind: 'open-well', mass: 1, depth: 5, width: 1 }), 10)
    expect(lo).toBeLessThan(-5)
    expect(hi).toBeGreaterThan(10)
  })
})
