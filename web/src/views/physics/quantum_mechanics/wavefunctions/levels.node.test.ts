import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { emptyDrawing, toPoints } from '@physics/quantum_mechanics/wavefunctions/src/drawing'
import { defaultSettings, KINDS, type Settings, shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { PythonRunner, pythonFiles } from '../../../../runners/python'
import { nodeRunnerOptions } from '../../../../runners/python/testing'
import { fromSolver, hydrogenSolution, MOST_LEVELS, settingsKey, type SolveAnswer, unlimited } from './solution'

/*
 * The levels the page lists, from the real solver (Pyodide, as on the site)
 * through the page's own code. A level the solver finds but the page hides
 * is a bug that hides correct results (hydrogen showed "No bound states",
 * and the V-shaped well lost 20 of its 30 levels in quick solves).
 */

const files = import.meta.glob('@physics/quantum_mechanics/wavefunctions/src/*.py', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const runner = new PythonRunner({ program: { files: pythonFiles(files), module: 'api' }, packages: ['numpy'], ...nodeRunnerOptions() })
beforeAll(() => runner.load(), 60_000)
afterAll(() => runner.dispose())

/** Levels on the page for these settings, and the bound levels the solver found. */
async function listed(s: Settings, quality: 'quick' | 'accurate') {
  const r = await runner.call<SolveAnswer>('solve', [{ ...s, quality }])
  if (r.status !== 'done') throw new Error('no answer')
  const page = fromSolver(settingsKey(s), r.value)
  const cap = unlimited(shape(s)) ? MOST_LEVELS : Infinity
  return { shown: Math.min(page.bound, cap), bound: Math.min(r.value.bound, cap) }
}

describe('levels listed on the page', () => {
  const kinds = KINDS.map((k) => k.kind).filter((k) => k !== 'hydrogen')
  for (const quality of ['quick', 'accurate'] as const) {
    it(`every ready-made potential and a drawing, at their defaults (${quality}): all bound levels, at least one`, async () => {
      for (const kind of kinds) {
        const { shown, bound } = await listed(defaultSettings(kind), quality)
        expect(shown, kind).toBeGreaterThanOrEqual(1)
        expect(shown, kind).toBe(bound)
      }
      const { shown, bound } = await listed({ kind: 'drawn', mass: 1, points: toPoints(emptyDrawing()) }, quality)
      expect(shown).toBeGreaterThanOrEqual(1)
      expect(shown).toBe(bound)
    }, 120_000)

    it(`a wide range of finite wells (${quality}): every bound level`, async () => {
      for (const width of [0.2, 0.6, 1, 3, 10])
        for (const depth of [0.5, 5, 20, 50])
          for (const mass of [0.1, 1, 5]) {
            const s = { ...defaultSettings('finite', mass), width, depth }
            // (A very shallow, narrow, light well still has one level, but it can lie
            // closer to the rim than the solver resolves, 0.015 eV: 0.2 nm, 0.5 eV,
            // 0.1 mₑ has it 0.0064 eV below. Then none is listed, and the page says
            // "The only level is too close to the rim to show".)
            // Wells with more levels than the box states can hold (the page then says
            // "Some levels close to the rim are not shown") are compared on their lowest 30.
            const { shown, bound } = await listed(s, quality)
            expect(Math.min(shown, 30), JSON.stringify(s)).toBe(Math.min(bound, 30))
            if (depth >= 5) expect(shown, JSON.stringify(s)).toBeGreaterThanOrEqual(1)
          }
    }, 300_000)
  }

  it('hydrogen: its six levels, from their formulas', () => {
    const h = hydrogenSolution()
    expect(h.bound).toBe(6)
    expect(Array.from(h.energies, (e) => Number(e.toFixed(3)))).toEqual([-13.606, -3.401, -1.512, -0.85, -0.544, -0.378])
  })
})
