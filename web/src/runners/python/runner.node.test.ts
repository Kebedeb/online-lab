import { afterAll, describe, expect, it } from 'vitest'
import { type Channel, PythonError, PythonRunner } from './client'
import type { NDArray } from './protocol'
import { nodeConnect, nodeRunnerOptions } from './testing'

// A tiny program that is not any simulation: the runner must not care.
const PROGRAM = {
  module: 'demo',
  files: {
    'demo.py': `
import numpy as np
import time
from helpers import double

calls = []

def add(a, b):
    return a + b

def grid(n):
    x = np.linspace(0.0, 1.0, n)
    return {"x": x, "square": np.outer(x, x), "count": n, "wave": np.exp(1j * x)}

def tagged(tag, seconds=0.0):
    end = time.perf_counter() + seconds
    while time.perf_counter() < end:
        pass
    calls.append(tag)
    return tag

def history():
    return list(calls)

def fail(message):
    raise ValueError(message)

def echo(value):
    return value
`,
    'helpers.py': 'def double(x):\n    return 2 * x\n',
  },
}

const runner = new PythonRunner({ program: PROGRAM, packages: ['numpy'], ...nodeRunnerOptions() })
afterAll(() => runner.dispose())

describe('Python runner (real Pyodide, in Node)', () => {
  it('loads in stages and answers calls', { timeout: 60_000 }, async () => {
    const stages: string[] = []
    runner.onProgress((p) => stages.push(p.stage))
    const timings = await runner.load()
    expect(stages).toEqual(expect.arrayContaining(['packages', 'program', 'ready']))
    expect(stages.at(-1)).toBe('ready')
    expect(timings.totalMs).toBeGreaterThan(0)
    const r = await runner.call('add', [2, 3])
    expect(r).toMatchObject({ status: 'done', value: 5 })
  })

  it('returns NumPy arrays as typed arrays with their shape', async () => {
    const r = await runner.call<{ x: NDArray; square: NDArray; count: number; wave: { re: Float64Array; im: Float64Array } }>('grid', [5])
    if (r.status !== 'done') throw new Error('skipped')
    expect(r.value.x.data).toBeInstanceOf(Float64Array)
    expect(Array.from(r.value.x.data)).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(r.value.square.shape).toEqual([5, 5])
    expect(r.value.square.data[5 * 4 + 4]).toBe(1)
    expect(r.value.count).toBe(5)
    expect(r.value.wave.re[4]).toBeCloseTo(Math.cos(1), 12)
    expect(r.value.wave.im[4]).toBeCloseTo(Math.sin(1), 12)
  })

  it('sends arrays and nested data to Python', async () => {
    const r = await runner.call('echo', [{ shape: [2], data: new Float64Array([1.5, 2.5]) }])
    expect(r.status === 'done' && (r.value as NDArray).data).toEqual(new Float64Array([1.5, 2.5]))
    const nested = await runner.call('echo', [{ a: [1, { b: 'c' }], n: null }])
    expect(nested).toMatchObject({ status: 'done', value: { a: [1, { b: 'c' }], n: null } })
  })

  it('turns a Python error into one short message, and keeps working', async () => {
    const error = await runner.call('fail', ['The width must be between 0.05 and 10 nm.']).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PythonError)
    expect((error as PythonError).message).toBe('ValueError: The width must be between 0.05 and 10 nm.')
    expect((error as PythonError).pythonType).toBe('ValueError')
    expect((error as PythonError).detail).toMatch(/Traceback[\s\S]*demo\.py/)
    await expect(runner.call('no_such_function')).rejects.toThrow(/AttributeError: The program has no function named 'no_such_function'/)
    await expect(runner.call('_private')).rejects.toThrow(/AttributeError/)
    expect(await runner.call('add', [1, 1])).toMatchObject({ status: 'done', value: 2 })
  })

  it('newest request wins: finishes the running one, then runs only the latest', async () => {
    const first = runner.call('tagged', ['first', 0.2], 'drag')
    const middle = [1, 2, 3, 4].map((i) => runner.call('tagged', [`middle ${i}`], 'drag'))
    const last = runner.call('tagged', ['last'], 'drag')
    // Another lane is not affected by the drag lane's skipping.
    const other = runner.call('tagged', ['other lane'], 'other')
    expect(await first).toMatchObject({ status: 'done', value: 'first' })
    for (const m of middle) expect(await m).toEqual({ status: 'skipped' })
    expect(await last).toMatchObject({ status: 'done', value: 'last' })
    expect(await other).toMatchObject({ status: 'done', value: 'other lane' })
    const h = await runner.call<string[]>('history')
    expect(h.status === 'done' && h.value).toEqual(['first', 'other lane', 'last'])
  })

  it('a bad request does not break the ones after it, even on the same lane', async () => {
    const bad = runner.call('fail', ['bad'], 'drag')
    const good = runner.call('add', [20, 22], 'drag')
    await expect(bad).rejects.toThrow('ValueError: bad')
    expect(await good).toMatchObject({ status: 'done', value: 42 })
  })
})

describe('loading failures', () => {
  it('reports a failed start and retries with a fresh worker', { timeout: 60_000 }, async () => {
    let attempts = 0
    const flaky = (): Channel => {
      attempts++
      if (attempts > 1) return nodeConnect()
      // First attempt: the download fails.
      const ch: Channel = {
        onmessage: null,
        postMessage: () => queueMicrotask(() => ch.onmessage?.({ data: { type: 'load-error', message: 'Failed to fetch' } } as never)),
      }
      return ch
    }
    const r = new PythonRunner({ program: PROGRAM, packages: ['numpy'], ...nodeRunnerOptions(), connect: flaky })
    await expect(r.load()).rejects.toThrow('Python could not start. Failed to fetch')
    await expect(r.call('add', [1, 2])).resolves.toMatchObject({ status: 'done', value: 3 })
    expect(attempts).toBe(2)
    r.dispose()
  })
})
