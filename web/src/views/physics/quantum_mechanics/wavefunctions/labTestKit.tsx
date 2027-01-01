import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import { HBAR2_2M, type Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { WavefunctionsLab } from './index'
import type { LoadTimings } from '../../../../runners/python/protocol'
import type { Solver } from './useSolver'

/*
 * For page tests of the Moving particle tab (Fixes.test.tsx, Touch.test.tsx):
 * the same stand-in for Python as Moving.test.tsx. Its "levels" are the box
 * states of the region themselves, so every surroundings behave as empty
 * space. installLabFakes() installs the browser stand-ins for one test file.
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

export interface Fake extends Solver {
  calls: { fn: string; args: unknown[] }[]
  finishLoad: () => void
}

export function fakeSolver(): Fake {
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

export function installLabFakes() {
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
}

export function runFrames(ms = 16) {
  const now = performance.now() + ms
  const waiting = frames
  frames = []
  act(() => waiting.forEach((f) => f(now)))
}

export const tick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 1))
  })

/** The lab on the Moving particle tab; `load`: let Python finish loading. */
export async function renderMoving(load = true, solver = fakeSolver()) {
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

export const moving = () => document.querySelector('.wf-lab[data-tab="moving"]') as HTMLElement
export const inMoving = <T extends HTMLElement>(role: string, name: string | RegExp) => {
  const all = screen.getAllByRole(role, { name }) as T[]
  const here = all.filter((e) => moving().contains(e))
  if (here.length !== 1) throw new Error(`${here.length} ${role} named ${name} on the Moving tab`)
  return here[0]
}
export const field = (label: string) => inMoving<HTMLInputElement>('textbox', new RegExp(`^${label}`))
export const timeText = () => moving().querySelector('.wf-time .reading')!.textContent

/** Picks the surroundings from the gallery. */
export async function surroundings(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(inMoving('button', /Barrier/))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  await tick()
}
