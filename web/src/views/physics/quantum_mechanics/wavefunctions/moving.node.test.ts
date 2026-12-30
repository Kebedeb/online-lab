import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { superpose, activeLevels } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import { chances, crossRate, kinetic, type MovingLevels, onGraph, type Packet, packetAmounts, RunEnd, fastest, shownChances, sides } from '@physics/quantum_mechanics/wavefunctions/src/moving'
import { type Settings, shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { PythonRunner, pythonFiles } from '../../../../runners/python'
import { nodeRunnerOptions } from '../../../../runners/python/testing'
import { fromMoving, type MovingAnswer, settingsKey } from './solution'

/*
 * A whole run as the page does it: the real solver (Pyodide, as on the site)
 * gives the levels, and the page's own code makes the packet, moves time on,
 * pauses it and reads the chances. The table is the task's: transmission
 * through a barrier averaged over the packet's wavenumbers (tests/test_moving.py
 * checks the same numbers from Python, and the formula itself).
 */

const files = import.meta.glob('@physics/quantum_mechanics/wavefunctions/src/*.py', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const runner = new PythonRunner({ program: { files: pythonFiles(files), module: 'api' }, packages: ['numpy'], ...nodeRunnerOptions() })
beforeAll(() => runner.load(), 60_000)
afterAll(() => runner.dispose())

const VIEW: [number, number] = [-6, 6]

async function run(s: Settings, packets: Packet[]) {
  const r = await runner.call<MovingAnswer>('solve_moving', [{ ...s, quality: 'accurate' }])
  if (r.status !== 'done') throw new Error('no answer')
  const sol = fromMoving(settingsKey(s), r.value, Number(s.mass), 'accurate')
  const sh = shape(s)
  const levels: MovingLevels = { ...sol, vectors: sol.vectors!, nStates: sol.nStates, region: sol.region, mass: sol.mass }
  const { cRe, cIm } = packetAmounts(levels, sh, packets)
  const active = activeLevels(cRe, cIm)
  const re = new Float64Array(sol.points)
  const im = new Float64Array(sol.points)
  const density = (t: number) => {
    superpose(sol, cRe, cIm, t, re, im, active)
    return Float64Array.from(re, (v, i) => v * v + im[i] * im[i])
  }
  const end = new RunEnd(sol.region, VIEW, fastest(packets.map((p) => ({ kinetic: kinetic(sh, p), width: p.width })), sol.mass))
  // Steps of 0.1 fs (the page takes smaller ones, a frame at a time).
  let t = 0
  let why: 'left' | 'return' = 'return'
  for (;;) {
    const next = t + 0.1
    if (next >= end.latest) break
    const d = density(next)
    const left = end.observe(next, onGraph(sol.x, d, VIEW), t)
    t = next
    if (left) {
      why = 'left'
      break
    }
  }
  const { cuts, names } = sides(sh)
  const values = chances(sol.x, density(t), cuts)
  return { t, why, values, names, ms: r.value.ms, rate: crossRate(packets.map((p) => kinetic(sh, p)), sol.mass) }
}

const TABLE = [
  // energy, packet width, barrier height, barrier width, transmitted, allowed
  [5, 0.6, 6, 0.2, 0.282, 0.003],
  [5, 0.4, 6, 0.2, 0.291, 0.003],
  [2, 0.6, 3, 0.2, 0.38, 0.003],
  [10, 0.6, 12, 0.2, 0.13, 0.005],
  [1, 0.6, 1.5, 0.3, 0.35, 0.003],
] as const

describe('a run on the page, through the real solver', () => {
  for (const [E, sigma, V, a, expected, allowed] of TABLE) {
    it(`${E} eV, ${sigma} nm packet, ${V} eV × ${a} nm barrier: transmits ${expected}`, async () => {
      const r = await run({ kind: 'barrier', mass: 1, height: V, width: a }, [{ x: -3.5, width: sigma, energy: E, direction: 1 }])
      expect(r.why).toBe('left')
      expect(r.values[2]).toBeCloseTo(expected, 2)
      expect(Math.abs(r.values[2] - expected)).toBeLessThan(allowed + 5e-4)
      expect(r.values.reduce((p, q) => p + q, 0)).toBeCloseTo(1, 9)
      const shown = shownChances(r.values, r.names, 1)
      expect(shown.map((c) => c.name)).toEqual(['Reflected', 'Transmitted'])
      expect(Math.round(10 * shown.reduce((p, c) => p + c.percent, 0))).toBe(1000)
    }, 120_000)
  }

  it('the opening crosses the graph in about 6 s at normal speed, and ends by itself', async () => {
    const r = await run({ kind: 'barrier', mass: 1, height: 6, width: 0.2 }, [{ x: -3.5, width: 0.6, energy: 5, direction: 1 }])
    expect(r.why).toBe('left')
    // On screen: about 6 s to cross (12 nm), so the run ends after 5–8 s.
    expect(r.t / r.rate).toBeGreaterThan(5)
    expect(r.t / r.rate).toBeLessThan(8)
  }, 120_000)

  it('a step too high to climb reflects everything', async () => {
    const r = await run({ kind: 'step', mass: 1, height: 8 }, [{ x: -3.5, width: 0.6, energy: 5, direction: 1 }])
    expect(r.why).toBe('left')
    expect(r.values[0]).toBeGreaterThan(0.999)
  }, 120_000)
})
