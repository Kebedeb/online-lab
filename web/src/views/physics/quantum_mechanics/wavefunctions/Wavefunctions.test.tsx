// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shape, type Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { WavefunctionsLab } from './index'
import type { LoadTimings } from '../../../../runners/python/protocol'
import type { Solver } from './useSolver'

/*
 * The lab with a stand-in for Python. The stand-in answers like the real
 * solver: a grid over the view, and levels below the potential's limit made
 * from sine waves in the region. For several wells it gives tight bands, as
 * eight wells do, to test combined labels.
 */

const POINTS = 201

function answer(s: Settings) {
  const sh = shape(s)
  const [a, b] = sh.view
  const x = Float64Array.from({ length: POINTS }, (_, i) => a + ((b - a) * i) / (POINTS - 1))
  const V = x.map((q) => sh.V(q))
  const bottom = Math.min(...V.filter(Number.isFinite))
  const top = sh.limit !== null && Number.isFinite(sh.limit) ? sh.limit : bottom + 40
  let energies: number[]
  if (s.kind === 'several') {
    const count = Number(s.count)
    energies = [0, 1].flatMap((band) => Array.from({ length: count }, (_, j) => bottom + 1 + band * 5 + j * 0.01))
  } else if (s.kind === 'drawn') {
    // A drawing has walls: many levels.
    energies = Array.from({ length: 40 }, (_, n) => bottom + 0.02 * (n + 1) ** 2)
  } else {
    energies = Array.from({ length: 6 }, (_, n) => bottom + ((top - bottom) * (n + 1) ** 2) / 40)
  }
  energies = energies.filter((e) => e < top)
  const [r0, r1] = sh.region
  const psi = new Float64Array(energies.length * POINTS)
  energies.forEach((_, n) => {
    for (let i = 0; i < POINTS; i++) {
      const u = (x[i] - r0) / (r1 - r0)
      psi[n * POINTS + i] = u > 0 && u < 1 ? Math.sqrt(2 / (r1 - r0)) * Math.sin((n + 1) * Math.PI * u) : 0
    }
  })
  return {
    x: { shape: [POINTS], data: x },
    V: { shape: [POINTS], data: Float64Array.from(V) },
    energies: { shape: [energies.length], data: Float64Array.from(energies) },
    psi: { shape: [energies.length, POINTS], data: psi },
    bound: energies.length,
    resolved: { shape: [energies.length], data: new Int32Array(energies.length).fill(1) },
    region: [r0, r1],
    view: [a, b],
    complete: true,
  }
}

interface Fake extends Solver {
  loads: number
  calls: Settings[]
  finishLoad: () => void
  failLoad: () => void
}

/** A solver whose loading the test finishes (or fails) by hand. `solveError` makes every solve fail. */
function fakeSolver(solveError?: string): Fake {
  let done: (() => void) | null = null
  let fail: ((e: Error) => void) | null = null
  const fake: Fake = {
    loads: 0,
    calls: [],
    load: () => {
      fake.loads++
      return new Promise<LoadTimings>((res, rej) => {
        done = () => res({} as LoadTimings)
        fail = rej
      })
    },
    call: (<T,>(_fn: string, args: unknown[]) => {
      const s = args[0] as Settings
      fake.calls.push(s)
      if (solveError) return Promise.reject(new Error(solveError))
      return Promise.resolve({ status: 'done', value: answer(s) as T })
    }) as Solver['call'],
    onProgress: () => () => {},
    finishLoad: () => done?.(),
    failLoad: () => fail?.(new Error('NetworkError: failed to fetch pyodide.asm.wasm')),
  }
  return fake
}

let frames: FrameRequestCallback[] = []
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  // A laptop-sized graph, so labels and handles are laid out.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(320)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      cb: () => void
      constructor(cb: () => void) {
        this.cb = cb
      }
      observe() {
        this.cb()
      }
      disconnect() {}
    },
  )
  frames = []
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** Runs the waiting animation frames (time moves on `ms`). */
function runFrames(ms = 16) {
  const now = performance.now() + ms
  const waiting = frames
  frames = []
  act(() => waiting.forEach((f) => f(now)))
}

async function renderLab(solver: Fake) {
  const user = userEvent.setup()
  const view = render(<WavefunctionsLab makeSolver={() => solver} />)
  // The solver starts loading after the first picture.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1))
  })
  return { user, ...view }
}

const field = (label: string) => screen.getByRole('textbox', { name: new RegExp(`^${label}`) }) as HTMLInputElement
const handle = (label: string) => screen.getByRole('slider', { name: label })
const levelText = () => document.querySelector('.wf-stepper__value')!.textContent
const timeText = () => document.querySelector('.wf-time .reading')!.textContent

async function ready(solver: Fake) {
  await act(async () => {
    solver.finishLoad()
    await Promise.resolve()
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1))
  })
}

describe('before Python loads', () => {
  it('shows the saved opening at once, with one small loading line and no Python', async () => {
    const solver = fakeSolver()
    await renderLab(solver)
    expect(screen.getByText('Loading the solver')).toBeTruthy()
    expect(levelText()).toBe('1 of 6')
    expect(document.querySelectorAll('.wf-level-label')).toHaveLength(6)
    expect(document.body.textContent).not.toMatch(/python|pyodide/i)
    expect(solver.calls).toHaveLength(0)
  })

  it('still lets the visitor choose levels, play, and change settings', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await user.click(screen.getByRole('button', { name: 'Higher level' }))
    expect(levelText()).toBe('2 of 6')
    // Energies are measured from the well's floor.
    await user.click(screen.getByRole('button', { name: 'E₄, 4.663 eV' }))
    expect(levelText()).toBe('4 of 6')
    await user.click(screen.getByRole('button', { name: 'Play' }))
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    // A new depth is asked for once the solver is ready.
    fireEvent.change(field('Depth'), { target: { value: '12' } })
    expect(document.querySelector('.wf-lab')!.getAttribute('data-stale')).toBe('true')
    await ready(solver)
    expect(solver.calls.at(-1)).toMatchObject({ kind: 'finite', depth: 12, quality: 'accurate' })
    expect(document.querySelector('.wf-lab')!.getAttribute('data-stale')).toBe('false')
  })
})

describe('after a failed load', () => {
  it('says so plainly, keeps working, and Retry loads again', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await act(async () => {
      solver.failLoad()
      await Promise.resolve()
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/could not be loaded/)
    expect(alert.textContent).not.toMatch(/NetworkError|pyodide|wasm/i)
    // The saved levels can still be explored.
    await user.click(screen.getByRole('button', { name: 'Higher level' }))
    expect(levelText()).toBe('2 of 6')
    await user.click(within(alert).getByRole('button', { name: 'Retry' }))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(solver.loads).toBe(2)
    await ready(solver)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('never shows the text of a Python error', async () => {
    const solver = fakeSolver('Traceback (most recent call last):\n  File "api.py", line 40, in solve\nValueError: bad')
    await renderLab(solver)
    await ready(solver)
    fireEvent.change(field('Depth'), { target: { value: '12' } })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('These settings could not be solved. Try different values.')
  })
})

describe('handles and typed numbers', () => {
  it('always agree, and stay within the limits', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    const depth = handle('Depth')
    expect(depth.getAttribute('aria-valuenow')).toBe('10')
    expect(field('Depth').value).toBe('10.0')
    // Arrow keys on the handle change the typed number. The depth handle
    // sits on the rim (the floor is 0 eV), so Up makes the well deeper.
    depth.focus()
    await user.keyboard('{ArrowUp}')
    expect(field('Depth').value).toBe('10.1')
    expect(handle('Depth').getAttribute('aria-valuenow')).toBe('10.1')
    // End goes to the largest value; nothing goes past it.
    await user.keyboard('{End}')
    expect(field('Depth').value).toBe('50.0')
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(field('Depth').value).toBe('50.0')
    // A typed number moves the handle; one out of range is brought back.
    const width = field('Width')
    await user.clear(width)
    await user.type(width, '2.5')
    expect(handle('Width').getAttribute('aria-valuenow')).toBe('2.5')
    await user.clear(width)
    await user.type(width, '999{Enter}')
    expect(field('Width').value).toBe('10.00')
    expect(handle('Width').getAttribute('aria-valuenow')).toBe('10')
    await user.clear(width)
    await user.type(width, '0{Enter}')
    expect(field('Width').value).toBe('0.10')
  })

  it('return time to 0 when the potential or the level changes', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await user.click(screen.getByRole('button', { name: 'Step' }))
    expect(timeText()).not.toMatch(/^0\.0+ fs$/)
    await user.click(screen.getByRole('button', { name: 'Higher level' }))
    expect(timeText()).toMatch(/^0\.0+ fs$/)
    await user.click(screen.getByRole('button', { name: 'Step' }))
    handle('Depth').focus()
    await user.keyboard('{ArrowUp}')
    expect(timeText()).toMatch(/^0\.0+ fs$/)
  })
})

describe('combined labels with eight wells', () => {
  it('gather close levels, and every level can still be chosen', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await ready(solver)
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog', { name: 'Choose a potential' })).getByRole('button', { name: /Several wells/ }))
    const count = field('Number of wells')
    await user.clear(count)
    await user.type(count, '8{Enter}')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(levelText()).toBe('1 of 16')
    const labels = [...document.querySelectorAll('.wf-level-label')].map((l) => l.textContent)
    expect(labels).toEqual(['E₁–E₈ ▾', 'E₉–E₁₆ ▾'])
    for (const [group, first] of [
      ['Levels 1 to 8', 0],
      ['Levels 9 to 16', 8],
    ] as const) {
      for (let k = 0; k < 8; k++) {
        await user.click(screen.getByRole('button', { name: group }))
        const list = screen.getByRole('list', { name: group })
        await user.click(within(list).getAllByRole('button')[k])
        expect(levelText()).toBe(`${first + k + 1} of 16`)
        expect(screen.queryByRole('list', { name: group })).toBeNull()
      }
    }
    // Escape closes an open list.
    await user.click(screen.getByRole('button', { name: 'Levels 1 to 8' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('list', { name: 'Levels 1 to 8' })).toBeNull()
  }, 20000)

  it('select the highest remaining level when the selected one disappears', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await ready(solver)
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Several wells/ }))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    const n = Number(levelText()!.split(' of ')[1])
    for (let i = 1; i < n; i++) await user.click(screen.getByRole('button', { name: 'Higher level' }))
    expect(levelText()).toBe(`${n} of ${n}`)
    const count = field('Number of wells')
    await user.clear(count)
    await user.type(count, '2{Enter}')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(levelText()).toBe('4 of 4')
  })
})

describe('the main flow', () => {
  it('works with the keyboard alone', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await ready(solver)
    // Open the gallery, choose with Enter; Escape closes it.
    const choose = screen.getByRole('button', { name: /Finite well/ })
    choose.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog', { name: 'Choose a potential' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Choose a potential' })).toBeNull()
    choose.focus()
    await user.keyboard('{Enter}')
    within(screen.getByRole('dialog')).getByRole('button', { name: /Harmonic oscillator/ }).focus()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(solver.calls.at(-1)).toMatchObject({ kind: 'harmonic' })
    // Arrow keys on the energy graph choose levels.
    const energy = document.querySelector<HTMLCanvasElement>('.wf-graph--energy canvas')!
    energy.focus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(levelText()).toBe('3 of 6')
    await user.keyboard('{ArrowDown}')
    expect(levelText()).toBe('2 of 6')
    // Space plays and pauses; typing a space in a field does not.
    ;(document.activeElement as HTMLElement).blur()
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    runFrames()
    runFrames(500)
    expect(timeText()).not.toMatch(/^0\.0+ fs$/)
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    field('Mass').focus()
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    // The views switch, with full names.
    await user.click(screen.getByRole('radio', { name: 'Wavefunction' }))
    expect(screen.getByRole('region', { name: 'Wavefunction' })).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: 'Both' }))
    expect(screen.getByRole('region', { name: 'Wavefunction' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Probability density' })).toBeTruthy()
    // Help opens only when asked, and Reset returns to the opening.
    expect(screen.queryByRole('dialog', { name: 'Help' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Help' }))
    const help = screen.getByRole('dialog', { name: 'Help' })
    expect(help.querySelectorAll('li').length).toBeLessThanOrEqual(6)
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.getByRole('button', { name: /Finite well/ })).toBeTruthy()
    expect(levelText()).toBe('1 of 6')
  })

  it('draws a potential, with undo and redo, and shapes it by keyboard', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await ready(solver)
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Draw your own/ }))
    expect(screen.getByText('Drag to draw')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true)
    const energy = document.querySelector<HTMLCanvasElement>('.wf-graph--energy canvas')!
    energy.focus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    const drawn = solver.calls.at(-1)!
    expect(drawn.kind).toBe('drawn')
    expect(screen.queryByText('Drag to draw')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Redo' }))
    await user.click(screen.getByRole('button', { name: 'Redo' }))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(JSON.stringify(solver.calls.at(-1)!.points)).toBe(JSON.stringify(drawn.points))
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(screen.getByText('Drag to draw')).toBeTruthy()
  })
})

describe('levels with no solution', () => {
  const levels = () => document.querySelectorAll('.wf-level-label').length

  it('are hidden, not dimmed, when the potential changed and the solver failed to load', async () => {
    const solver = fakeSolver()
    await renderLab(solver)
    await act(async () => {
      solver.failLoad()
      await Promise.resolve()
    })
    // The saved opening is still the potential on screen: its levels stay.
    expect(levels()).toBe(6)
    fireEvent.change(field('Depth'), { target: { value: '20' } })
    expect(levels()).toBe(0)
    expect(screen.getByText('No levels for these settings yet')).toBeTruthy()
    expect(screen.queryByText('No bound states')).toBeNull()
    expect(screen.queryByText(/^Energy E/)).toBeNull()
    // Back to the solved settings: the levels return.
    fireEvent.change(field('Depth'), { target: { value: '10' } })
    expect(levels()).toBe(6)
  })

  it('leave no empty "Values" heading after a failed load', async () => {
    const solver = fakeSolver()
    await renderLab(solver)
    await act(async () => {
      solver.failLoad()
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { name: 'Values' })).toBeTruthy()
    fireEvent.change(field('Depth'), { target: { value: '20' } })
    expect(screen.queryByRole('heading', { name: 'Values' })).toBeNull()
  })

  it('are hidden when these settings could not be solved, and only for them', async () => {
    const solver = fakeSolver()
    let fail = false
    const call = solver.call
    solver.call = ((fn: string, args: unknown[], lane?: string) =>
      fail ? Promise.reject(new Error('bad')) : call(fn, args as never, lane as never)) as Solver['call']
    await renderLab(solver)
    await ready(solver)
    fail = true
    fireEvent.change(field('Depth'), { target: { value: '20' } })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(levels()).toBe(0)
    expect(screen.getByRole('alert').textContent).toMatch(/could not be solved/)
    // New settings that do solve: the old failure is not shown for them.
    fail = false
    fireEvent.change(field('Depth'), { target: { value: '15' } })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(levels()).toBeGreaterThan(0)
    expect(levelText()).toBe('1 of 6')
  })

  it('stay, dimmed, while the solver is still loading', async () => {
    const solver = fakeSolver()
    await renderLab(solver)
    fireEvent.change(field('Depth'), { target: { value: '20' } })
    expect(levels()).toBe(6)
    expect(screen.queryByText('No levels for these settings yet')).toBeNull()
  })
})

describe('a single level playing', () => {
  it('is labelled "Stationary state" beside the time', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    expect(screen.queryByText('Stationary state')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Play' }))
    const label = screen.getByText('Stationary state')
    expect(label.closest('.wf-time')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    expect(screen.queryByText('Stationary state')).toBeNull()
  })
})

describe('a drawn potential', () => {
  it('offers the 10 lowest levels first, and more on request', async () => {
    const solver = fakeSolver()
    const { user } = await renderLab(solver)
    await ready(solver)
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Draw your own/ }))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1))
    })
    expect(levelText()).toBe('1 of 10')
    expect(screen.getByText('The lowest 10 levels')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show more' }))
    expect(levelText()).toBe('1 of 30')
    for (let i = 1; i < 30; i++) await user.click(screen.getByRole('button', { name: 'Higher level' }))
    expect(levelText()).toBe('30 of 30')
    // Fewer again: the selected level comes down to the highest one offered.
    await user.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(levelText()).toBe('10 of 10')
  })
})
