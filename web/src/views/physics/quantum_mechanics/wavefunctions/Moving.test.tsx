// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HBAR2_2M, type Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { WavefunctionsLab } from './index'
import type { LoadTimings } from '../../../../runners/python/protocol'
import type { Solver } from './useSolver'

/*
 * The Moving particle tab with a stand-in for Python. Its "levels" are the
 * box states of the region themselves (so the surroundings behave as empty
 * space, whatever they are): enough to check the page, not the physics
 * (moving.node.test.ts runs the real solver).
 */

const REGION: [number, number] = [-18, 18]
const STATES = 240
const POINTS = 721

function movingAnswer(s: Settings) {
  const L = REGION[1] - REGION[0]
  const x = Float64Array.from({ length: POINTS }, (_, i) => REGION[0] + (L * i) / (POINTS - 1))
  const psi = new Float64Array(STATES * POINTS)
  const vectors = new Float64Array(STATES * STATES)
  const energies = new Float64Array(STATES)
  for (let n = 0; n < STATES; n++) {
    vectors[n * STATES + n] = 1
    energies[n] = (HBAR2_2M / Number(s.mass)) * (((n + 1) * Math.PI) / L) ** 2
    for (let i = 0; i < POINTS; i++) psi[n * POINTS + i] = Math.sqrt(2 / L) * Math.sin(((n + 1) * Math.PI * (x[i] - REGION[0])) / L)
  }
  return {
    n_states: STATES,
    x: { shape: [POINTS], data: x },
    V: { shape: [POINTS], data: new Float64Array(POINTS) },
    energies: { shape: [STATES], data: energies },
    psi: { shape: [STATES, POINTS], data: psi },
    vectors: { shape: [STATES, STATES], data: vectors },
    region: REGION,
    view: [-6, 6],
    ms: 5,
  }
}

/** After a measurement: two box states of the wide region. */
function freeAnswer() {
  const a = movingAnswer({ kind: 'empty', mass: 1 })
  return {
    x: a.x,
    V: a.V,
    region: REGION,
    energies: { shape: [2], data: a.energies.data.slice(0, 2) },
    psi: { shape: [2, POINTS], data: a.psi.data.slice(0, 2 * POINTS) },
    c_re: { shape: [2], data: Float64Array.from([0.8, 0.6]) },
    c_im: { shape: [2], data: new Float64Array(2) },
    unrepresented: 0,
    pause_at: 2,
    n_states: 300,
    ms: 1,
  }
}

interface Fake extends Solver {
  calls: { fn: string; args: unknown[] }[]
  finishLoad: () => void
}

function fakeSolver(): Fake {
  let done: (() => void) | null = null
  const fake: Fake = {
    calls: [],
    load: () => new Promise<LoadTimings>((res) => (done = () => res({} as LoadTimings))),
    call: (<T,>(fn: string, args: unknown[]) => {
      fake.calls.push({ fn, args })
      const s = args[0] as Settings
      const value = fn === 'solve_moving' ? movingAnswer(s) : fn === 'collapse_wide' ? freeAnswer() : null
      if (value === null) return new Promise(() => {})
      return Promise.resolve({ status: 'done', value: value as T })
    }) as Solver['call'],
    onProgress: () => () => {},
    finishLoad: () => done?.(),
  }
  return fake
}

let frames: FrameRequestCallback[] = []
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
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
})

function runFrames(ms = 16) {
  const now = performance.now() + ms
  const waiting = frames
  frames = []
  act(() => waiting.forEach((f) => f(now)))
}

const tick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 1))
  })

/** The lab on the Moving particle tab; `load`: let Python finish loading. */
async function renderMoving(load = true, solver = fakeSolver()) {
  const user = userEvent.setup()
  const view = render(<WavefunctionsLab makeSolver={() => solver} />)
  await tick()
  await user.click(screen.getByRole('tab', { name: 'Moving particle' }))
  if (load) {
    await act(async () => {
      solver.finishLoad()
      await Promise.resolve()
    })
    await tick()
    await tick()
  }
  return { user, solver, ...view }
}

const moving = () => document.querySelector('.wf-lab[data-tab="moving"]') as HTMLElement
const inMoving = <T extends HTMLElement>(role: string, name: string | RegExp) => {
  const all = screen.getAllByRole(role, { name }) as T[]
  const here = all.filter((e) => moving().contains(e))
  if (here.length !== 1) throw new Error(`${here.length} ${role} named ${name} on the Moving tab`)
  return here[0]
}
const field = (label: string) => inMoving<HTMLInputElement>('textbox', new RegExp(`^${label}`))
const chanceTotal = () => [...moving().querySelectorAll('.wf-chance__value')].reduce((a, e) => a + Number(e.textContent!.replace('%', '')), 0)
const chanceNames = () => [...moving().querySelectorAll('.wf-chance__name')].map((e) => e.textContent)

describe('the Moving particle tab', () => {
  it('opens on the saved barrier and packet, paused at 0 fs and ready to play before Python has loaded', async () => {
    await renderMoving(false)
    expect(Number(field('Height').value)).toBe(6)
    expect(Number(field('Position').value)).toBe(-3.5)
    expect(Number(field('Energy').value)).toBe(5)
    expect(inMoving<HTMLButtonElement>('button', /Play/).disabled).toBe(false)
    expect(chanceNames()).toEqual(['Left', 'Right'])
    expect(chanceTotal()).toBeCloseTo(100, 6)
    // The particle cannot be changed until the opening is solved (its box-state amounts are not saved).
    expect(screen.queryByRole('slider', { name: 'Particle position' })).toBeNull()
  })

  it('solves the opening again once Python has loaded, with the moving solver, and then offers the handles', async () => {
    const { solver } = await renderMoving()
    const calls = solver.calls.filter((c) => c.fn === 'solve_moving')
    expect(calls.length).toBeGreaterThanOrEqual(1)
    expect((calls.at(-1)!.args[0] as Settings).quality).toBe('accurate')
    expect(screen.getByRole('slider', { name: 'Particle position' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: 'Speed and direction' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: 'Particle energy' })).toBeTruthy()
  })

  it('keeps its own settings when switching tabs, and the other tabs keep theirs', async () => {
    const { user } = await renderMoving()
    fireEvent.change(field('Position'), { target: { value: '-4' } })
    await tick()
    await user.click(screen.getByRole('tab', { name: 'Bound states' }))
    const depth = screen.getAllByRole('textbox', { name: /^Depth/ }).find((e) => !moving().contains(e)) as HTMLInputElement
    fireEvent.change(depth, { target: { value: '12' } })
    await tick()
    await user.click(screen.getByRole('tab', { name: 'Moving particle' }))
    expect(Number(field('Position').value)).toBe(-4)
    expect(Number(field('Height').value)).toBe(6)
    await user.click(screen.getByRole('tab', { name: 'Bound states' }))
    expect(Number((screen.getAllByRole('textbox', { name: /^Depth/ }).find((e) => !moving().contains(e)) as HTMLInputElement).value)).toBe(12)
  })

  it('moves the packet by keyboard, and stops it short of the barrier', async () => {
    await renderMoving()
    const hump = screen.getByRole('slider', { name: 'Particle position' })
    fireEvent.keyDown(hump, { key: 'ArrowRight' })
    await tick()
    expect(Number(field('Position').value)).toBeCloseTo(-3.4, 6)
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Particle position' }), { key: 'End' })
    await tick()
    // The barrier's left side is at −0.1 nm; the packet keeps 2 widths (1.2 nm) clear.
    expect(Number(field('Position').value)).toBeCloseTo(-1.3, 6)
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Particle position' }), { key: 'ArrowRight', shiftKey: true })
    await tick()
    expect(Number(field('Position').value)).toBeCloseTo(-1.3, 6)
  })

  it('moves the packet by mouse, and the drag stops at the edge of where it may start', async () => {
    await renderMoving()
    const hump = screen.getByRole('slider', { name: 'Particle position' })
    // The graph is 1000 px wide: x runs from −6 nm at 76 px to 6 nm at 984 px.
    const at = (x: number) => 76 + ((x + 6) / 12) * 908
    fireEvent.pointerDown(hump, { button: 0, pointerId: 1, clientX: at(-3.5), clientY: 100 })
    fireEvent.pointerMove(hump, { pointerId: 1, clientX: at(-5), clientY: 100 })
    await tick()
    expect(Number(field('Position').value)).toBeCloseTo(-5, 1)
    fireEvent.pointerMove(screen.getByRole('slider', { name: 'Particle position' }), { pointerId: 1, clientX: at(3), clientY: 100 })
    fireEvent.pointerUp(screen.getByRole('slider', { name: 'Particle position' }), { pointerId: 1 })
    await tick()
    expect(Number(field('Position').value)).toBeCloseTo(-1.3, 6)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('aims the packet by keyboard: the arrow turns round through the middle, and sets the energy', async () => {
    await renderMoving()
    const right = () => inMoving<HTMLButtonElement>('radio', 'Right')
    expect(right().getAttribute('aria-checked')).toBe('true')
    for (let k = 0; k < 40; k++) fireEvent.keyDown(screen.getByRole('slider', { name: 'Speed and direction' }), { key: 'ArrowLeft' })
    await tick()
    expect(inMoving<HTMLButtonElement>('radio', 'Left').getAttribute('aria-checked')).toBe('true')
    // The particle energy line, by keyboard.
    const before = Number(field('Energy').value)
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Particle energy' }), { key: 'ArrowUp' })
    await tick()
    expect(Number(field('Energy').value)).toBeCloseTo(before + 0.1, 6)
  })

  it('hides the handles once time has passed, and Restart brings them back', async () => {
    const { user } = await renderMoving()
    await user.click(inMoving('button', /Play/))
    runFrames(100)
    runFrames(100)
    expect(screen.queryByRole('slider', { name: 'Particle position' })).toBeNull()
    expect(screen.queryByRole('slider', { name: 'Particle energy' })).toBeNull()
    await user.click(inMoving('button', 'Restart'))
    expect(screen.getByRole('slider', { name: 'Particle position' })).toBeTruthy()
  })

  it('shows chances that always total 100% while playing', async () => {
    const { user } = await renderMoving()
    await user.click(inMoving('button', /Play/))
    for (let k = 1; k <= 60; k++) {
      runFrames(100 * k)
      expect(chanceTotal()).toBeCloseTo(100, 6)
    }
  })

  it('adds a second packet on the other side, heading toward the first, and removes it', async () => {
    const { user } = await renderMoving()
    await user.click(inMoving('button', 'Add second packet'))
    expect(Number(field('Position, packet 2').value)).toBeCloseTo(3.5, 6)
    expect(Number(field('Energy, packet 2').value)).toBe(5)
    expect(Number(field('Width, packet 2').value)).toBe(0.6)
    expect(inMoving<HTMLButtonElement>('radio', 'Left, packet 2').getAttribute('aria-checked')).toBe('true')
    expect(Number(field('Share, packet 2').value)).toBe(50)
    expect(Number(field('Phase, packet 2').value)).toBe(0)
    expect(screen.getAllByRole('slider', { name: /^Particle position, packet/ })).toHaveLength(2)
    await user.click(inMoving('button', 'Remove'))
    expect(screen.queryByRole('textbox', { name: /packet 2/ })).toBeNull()
  })

  it('names the chances Reflected and Transmitted once a one-packet run has left the graph', async () => {
    const { user } = await renderMoving()
    await user.click(inMoving('button', /Play/))
    for (let k = 1; k < 4000 && !moving().querySelector('.wf-left'); k++) runFrames(100 * k)
    expect(moving().querySelector('.wf-left')!.textContent).toBe('Left the graph')
    expect(chanceNames()).toEqual(['Reflected', 'Transmitted'])
    expect(inMoving<HTMLButtonElement>('button', /Play/).disabled).toBe(true)
    // In empty space (here), all of it passes the barrier's place.
    expect(chanceTotal()).toBeCloseTo(100, 6)
    await user.click(inMoving('button', 'Restart'))
    expect(chanceNames()).toEqual(['Left', 'Right'])
  })

  it('measures this one with the existing collapse, and goes back to before it', async () => {
    const { user, solver } = await renderMoving()
    await user.click(inMoving('button', /Play/))
    runFrames(100)
    runFrames(100)
    await user.click(inMoving('button', 'Measure this one'))
    await tick()
    expect(solver.calls.some((c) => c.fn === 'collapse_wide')).toBe(true)
    expect(screen.getByText('After measurement')).toBeTruthy()
    await user.click(inMoving('button', 'Back to before the measurement'))
    expect(Number(field('Position').value)).toBe(-3.5)
    expect(document.querySelector('.wf-lab[data-tab="moving"] .wf-time .reading')!.textContent).not.toBe('0.0 fs')
  })
})
