import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import reference from '@physics/quantum_mechanics/wavefunctions/tests/reference.json'
import { PythonError, PythonRunner, pythonFiles } from '../../../../runners/python'
import type { NDArray } from '../../../../runners/python'
import { nodeRunnerOptions } from '../../../../runners/python/testing'

/*
 * The wavefunction solver, run through Pyodide (the same engine and NumPy
 * the site uses) and compared with ordinary Python: reference.json is written
 * by tests/test_reference.py with NumPy 2.4.6 on this computer's Python.
 */

const files = import.meta.glob('@physics/quantum_mechanics/wavefunctions/src/*.py', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const runner = new PythonRunner({ program: { files: pythonFiles(files), module: 'api' }, packages: ['numpy'], ...nodeRunnerOptions() })
// Starting Pyodide and NumPy takes a few seconds in Node.
beforeAll(() => runner.load(), 60_000)
afterAll(() => runner.dispose())

interface Solved {
  id: number
  energies: NDArray
  psi: NDArray
  x: NDArray
  bound: number
  ms: number
}

describe('wavefunction solver through Pyodide', () => {
  it('loads the solver files', () => {
    expect(Object.keys(pythonFiles(files)).sort()).toEqual(['api.py', 'potentials.py', 'solver.py', 'states.py', 'units.py'])
  })

  for (const quality of ['quick', 'accurate'] as const) {
    it(`solves the finite well (${quality}) with the same energies as ordinary Python`, async () => {
      const r = await runner.call<Solved>('solve', [{ ...reference.settings, quality }])
      expect(r.status).toBe('done')
      if (r.status !== 'done') return
      const want = reference[quality]
      expect(r.value.bound).toBe(want.bound)
      expect(r.value.energies.data).toBeInstanceOf(Float64Array)
      const got = Array.from(r.value.energies.data.slice(0, want.energies.length))
      // Different builds of the same NumPy: agreement to rounding, not bit for bit.
      got.forEach((e, i) => expect(Math.abs(e - want.energies[i])).toBeLessThan(1e-9))
      // The wavefunctions arrive as one typed array, levels by positions.
      expect(r.value.psi.shape).toEqual([r.value.energies.shape[0], r.value.x.shape[0]])
      expect(r.value.psi.data).toBeInstanceOf(Float64Array)
      console.log(`[pyodide] ${quality} solve: ${r.value.ms.toFixed(1)} ms in Python, ${r.totalMs.toFixed(1)} ms round trip`)
    })
  }

  it('the newest request wins while dragging', async () => {
    const depths = [2, 4, 6, 8, 10]
    const calls = depths.map((depth) => runner.call<Solved>('solve', [{ kind: 'finite', width: 1, depth, quality: 'quick' }], 'drag'))
    const results = await Promise.all(calls)
    // The first had already started; the middle ones were replaced; the last ran.
    expect(results[0].status).toBe('done')
    expect(results.slice(1, -1).every((r) => r.status === 'skipped')).toBe(true)
    const last = results.at(-1)!
    expect(last.status).toBe('done')
    if (last.status === 'done') expect(last.value.energies.data[0]).toBeCloseTo(reference.quick.energies[0], 9)
  })

  it('a bad request gives a plain message and does not break the next one', async () => {
    const bad = runner.call('solve', [{ kind: 'finite', width: 1, depth: 500 }], 'drag')
    await expect(bad).rejects.toBeInstanceOf(PythonError)
    await expect(bad).rejects.toMatchObject({ pythonType: 'ValueError' })
    await expect(bad).rejects.toThrow(/depth/i)
    const unknown = runner.call('solve', [{ kind: 'nonsense' }], 'drag')
    await expect(unknown).rejects.toThrow(/Unknown potential/)
    const good = await runner.call<Solved>('solve', [{ ...reference.settings, quality: 'quick' }], 'drag')
    expect(good.status).toBe('done')
    // A state built from the good solve, by its id.
    if (good.status !== 'done') return
    const mix = await runner.call<{ c_re: NDArray; unrepresented: number }>('mix', [good.value.id, [1, 2], [1, 1]])
    expect(mix.status === 'done' && mix.value.unrepresented).toBe(0)
  })
})
