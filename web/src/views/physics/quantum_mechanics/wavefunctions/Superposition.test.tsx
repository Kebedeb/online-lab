// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shape, type Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { WavefunctionsLab } from './index'
import type { LoadTimings } from '../../../../runners/python/protocol'
import type { Solver } from './useSolver'

/*
 * The Superposition tab, measuring, and hydrogen, with a stand-in for Python
 * (the same kind of answers as Wavefunctions.test.tsx, plus the wide-region
 * calls used after a measurement and for "Keep Ψ").
 */

const POINTS = 201

function grid(s: Settings) {
  const sh = shape(s)
  const [a, b] = sh.view
  return { sh, x: Float64Array.from({ length: POINTS }, (_, i) => a + ((b - a) * i) / (POINTS - 1)) }
}

function sines(x: Float64Array, [r0, r1]: [number, number], count: number) {
  const psi = new Float64Array(count * POINTS)
  for (let n = 0; n < count; n++)
    for (let i = 0; i < POINTS; i++) {
      const u = (x[i] - r0) / (r1 - r0)
      psi[n * POINTS + i] = u > 0 && u < 1 ? Math.sqrt(2 / (r1 - r0)) * Math.sin((n + 1) * Math.PI * u) : 0
    }
  return psi
}

function solveAnswer(s: Settings) {
  const { sh, x } = grid(s)
  const V = x.map((q) => sh.V(q))
  const bottom = Math.min(...V.filter(Number.isFinite))
  const top = sh.limit !== null && Number.isFinite(sh.limit) ? sh.limit : bottom + 40
  // Several wells: as many levels as wells (so a count of 2 leaves 2 levels).
  const count = s.kind === 'several' ? Number(s.count) : 6
  const energies = Array.from({ length: count }, (_, n) => bottom + ((top - bottom) * (n + 1) ** 2) / 40)
  return {
    x: { shape: [POINTS], data: x },
    V: { shape: [POINTS], data: Float64Array.from(V) },
    energies: { shape: [count], data: Float64Array.from(energies) },
    psi: { shape: [count, POINTS], data: sines(x, sh.region, count) },
    bound: count,
    resolved: { shape: [count], data: new Int32Array(count).fill(1) },
    listed: { shape: [count], data: new Int32Array(count).fill(1) },
    region: sh.region,
    view: [x[0], x[POINTS - 1]],
    complete: true,
  }
}

/** A state in a "wide region": two sines, with amounts 0.8 and 0.6. */
function freeAnswer(s: Settings, lost: number) {
  const { sh, x } = grid(s)
  return {
    x: { shape: [POINTS], data: x },
    V: { shape: [POINTS], data: Float64Array.from(x, (q) => sh.V(q)) },
    region: [x[0], x[POINTS - 1]],
    energies: { shape: [2], data: Float64Array.from([1, 4]) },
    psi: { shape: [2, POINTS], data: sines(x, [x[0], x[POINTS - 1]], 2) },
    c_re: { shape: [2], data: Float64Array.from([0.8, 0.6]) },
    c_im: { shape: [2], data: new Float64Array(2) },
    unrepresented: lost,
    pause_at: 2,
    n_states: 300,
    ms: 1,
  }
}

interface Fake extends Solver {
  calls: { fn: string; args: unknown[] }[]
  finishLoad: () => void
  lost: number
}

function fakeSolver(): Fake {
  let done: (() => void) | null = null
  const fake: Fake = {
    calls: [],
    lost: 0,
    load: () => new Promise<LoadTimings>((res) => (done = () => res({} as LoadTimings))),
    call: (<T,>(fn: string, args: unknown[]) => {
      fake.calls.push({ fn, args })
      const s = args[0] as Settings
      const value = fn === 'solve' ? solveAnswer(s) : freeAnswer(s, fake.lost)
      return Promise.resolve({ status: 'done', value: value as T })
    }) as Solver['call'],
    onProgress: () => () => {},
    finishLoad: () => done?.(),
  }
  return fake
}

let reducedMotion = false
let frames: FrameRequestCallback[] = []
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') ? reducedMotion : false, media: q, addEventListener() {}, removeEventListener() {} }))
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
  reducedMotion = false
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

async function renderLab(solver = fakeSolver()) {
  const user = userEvent.setup()
  const view = render(<WavefunctionsLab makeSolver={() => solver} />)
  await tick()
  await act(async () => {
    solver.finishLoad()
    await Promise.resolve()
  })
  await tick()
  return { user, solver, ...view }
}

const field = (label: string) => screen.getByRole('textbox', { name: new RegExp(`^${label}`) }) as HTMLInputElement
const timeText = () => document.querySelector('.wf-time .reading')!.textContent
const mixMenu = () => screen.getByRole('combobox', { name: 'Mix' }) as HTMLSelectElement
const shares = () => screen.getAllByRole('textbox', { name: /^Amount of .*typed$/ }).map((i) => Number((i as HTMLInputElement).value))
const toSuperposition = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('tab', { name: 'Superposition' }))

describe('the tabs', () => {
  it('share the potential and the view, and switching loses nothing', async () => {
    const { user } = await renderLab()
    await user.click(screen.getByRole('button', { name: 'Higher level' }))
    fireEvent.change(field('Depth'), { target: { value: '12' } })
    await tick()
    await user.click(screen.getByRole('radio', { name: 'Both' }))
    await toSuperposition(user)
    expect(screen.getByRole('tab', { name: 'Superposition' }).getAttribute('aria-selected')).toBe('true')
    expect(Number(field('Depth').value)).toBe(12)
    expect(screen.getByRole('radio', { name: 'Both' }).getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('tab', { name: 'Bound states' }))
    expect(document.querySelector('.wf-stepper__value')!.textContent).toBe('2 of 6')
  })

  it('move with the arrow keys', async () => {
    const { user } = await renderLab()
    screen.getByRole('tab', { name: 'Bound states' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Superposition' }).getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Superposition' }))
  })
})

describe('the Superposition tab', () => {
  it('opens on ψ₁ + ψ₂ in equal amounts, already playing', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    expect(mixMenu().value).toBe('p12')
    expect(shares()).toEqual([50, 50])
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    expect(screen.queryByText('Stationary state')).toBeNull()
    expect(within(document.querySelector('.wf-values') as HTMLElement).getByText('Average energy ⟨E⟩')).toBeTruthy()
  })

  it('opens paused with reduced motion', async () => {
    reducedMotion = true
    const { user } = await renderLab()
    await toSuperposition(user)
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  })

  it('disables mixes this potential cannot make, with a reason', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Several wells/ }))
    const count = field('Number of wells')
    await user.clear(count)
    await user.type(count, '2{Enter}')
    await tick()
    const options = [...mixMenu().options]
    const p123 = options.find((o) => o.value === 'p123')!
    expect(p123.disabled).toBe(true)
    expect(p123.textContent).toBe('ψ₁ + ψ₂ + ψ₃ (needs 3 levels)')
    expect(options.find((o) => o.value === 'p12')!.disabled).toBe(false)
  })

  it('turns an edited ready-made mix into Custom, with shares adding up to 100%', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    await user.selectOptions(mixMenu(), 'p123')
    expect(shares().map((v) => Math.round(v))).toEqual([33, 33, 33])
    const amount = screen.getByRole('slider', { name: 'Amount of E₁' })
    fireEvent.change(amount, { target: { value: '70' } })
    expect(mixMenu().value).toBe('custom')
    const s = shares()
    expect(s[0]).toBe(70)
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6)
    // A typed amount works too, and still adds up.
    const typed = screen.getByRole('textbox', { name: 'Amount of E₂, typed' })
    fireEvent.change(typed, { target: { value: '5' } })
    expect(shares().reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6)
  })

  it('adds and removes levels from the graph and the panel, keeping the last one', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    // Click a level's label on the energy graph: it joins the mix.
    await user.click(screen.getByRole('button', { name: /^E₄, / }))
    expect(screen.getAllByRole('slider', { name: /^Amount of/ })).toHaveLength(3)
    expect(mixMenu().value).toBe('custom')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add level' }), '4')
    expect(screen.getAllByRole('slider', { name: /^Amount of/ })).toHaveLength(4)
    for (const name of ['E₁', 'E₂', 'E₄']) await user.click(screen.getByRole('button', { name: `Remove ${name}` }))
    expect((screen.getByRole('button', { name: 'Remove E₅' }) as HTMLButtonElement).disabled).toBe(true)
    expect(shares()).toEqual([100])
  })

  it('makes a 5-level custom mix that plays and keeps its shares', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    for (const level of ['2', '3', '4']) await user.selectOptions(screen.getByRole('combobox', { name: 'Add level' }), level)
    expect(shares()).toHaveLength(5)
    expect(shares().reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6)
    runFrames()
    runFrames(500)
    expect(timeText()).not.toMatch(/^0\.0+ fs$/)
  })

  it('removes a level that no longer exists, with a short note', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Several wells/ }))
    await tick()
    await user.selectOptions(mixMenu(), 'p123')
    const count = field('Number of wells')
    await user.clear(count)
    await user.type(count, '2{Enter}')
    await tick()
    expect(screen.getByText('Level 3 no longer exists')).toBeTruthy()
    expect(shares()).toEqual([50, 50])
  })

  it('keeps Ψ when asked, and says how much could not be kept', async () => {
    const { user, solver } = await renderLab()
    await toSuperposition(user)
    solver.lost = 0.04
    await user.click(screen.getByRole('checkbox', { name: 'Keep Ψ when the potential changes' }))
    fireEvent.change(field('Depth'), { target: { value: '8' } })
    await tick()
    const keep = solver.calls.find((c) => c.fn === 'keep_psi')!
    expect(keep).toBeTruthy()
    expect((keep.args[0] as Settings).depth).toBe(8)
    // Ψ is sent as samples: positions, real and imaginary parts.
    expect((keep.args[2] as Float64Array).length).toBe((keep.args[3] as Float64Array).length)
    expect(screen.getByText('4.0% of Ψ could not be kept')).toBeTruthy()
    expect(timeText()).toMatch(/^0\.0+ fs$/)
  })
})

describe('measuring', () => {
  it('many: pauses, adds up, shows the bars with their count, and playing clears them', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    await user.click(screen.getByRole('radio', { name: 'Wavefunction' }))
    await user.click(screen.getByRole('button', { name: 'Measure many' }))
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    // The density was hidden: it is shown.
    expect(screen.getByRole('radio', { name: 'Probability density' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Measurements (1,000)')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Measure many' }))
    expect(screen.getByText('Measurements (2,000)')).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'How many measurements' }), '1')
    await user.click(screen.getByRole('button', { name: 'Measure many' }))
    expect(screen.getByText('Measurements (2,001)')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Play' }))
    expect(screen.queryByText(/^Measurements \(/)).toBeNull()
  })

  it('this one: collapses, and Back to before restores the state, time and potential exactly', async () => {
    const { user, solver } = await renderLab()
    await toSuperposition(user)
    runFrames()
    runFrames(700)
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    const before = timeText()
    const shareBefore = shares()
    await user.click(screen.getByRole('button', { name: 'Measure this one' }))
    await tick()
    expect(solver.calls.at(-1)!.fn).toBe('collapse_wide')
    expect(screen.getByText('After measurement')).toBeTruthy()
    expect(screen.getByText(/^Found at x =/)).toBeTruthy()
    expect(timeText()).toMatch(/^0\.0+ fs$/)
    // Paused until Play; Restart returns to just after the collapse.
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Step' }))
    expect(timeText()).not.toMatch(/^0\.0+ fs$/)
    await user.click(screen.getByRole('button', { name: 'Restart' }))
    expect(timeText()).toMatch(/^0\.0+ fs$/)
    expect(screen.getByText('After measurement')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Back to before the measurement' }))
    expect(timeText()).toBe(before)
    expect(shares()).toEqual(shareBefore)
    expect(mixMenu().value).toBe('p12')
    expect(field('Depth').value).toBe('10.0')
  })

  it('this one, on Bound states too, and it pauses where the particle leaves the graph', async () => {
    const { user } = await renderLab()
    await user.click(screen.getByRole('button', { name: 'Measure this one' }))
    await tick()
    expect(screen.getByText('After measurement')).toBeTruthy()
    // The stand-in pauses at 2 fs: playing stops there, labelled, and Play is off.
    await user.click(screen.getByRole('button', { name: 'Play' }))
    // Each frame 100 ms after the last.
    for (let k = 1; k <= 3000 && screen.queryByText('Left the graph') === null; k++) runFrames(100 * k)
    expect(screen.getByText('Left the graph')).toBeTruthy()
    expect(timeText()).toMatch(/^2\.0+ fs$/)
    expect((screen.getByRole('button', { name: 'Play' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Back to before the measurement' }))
    expect(document.querySelector('.wf-stepper__value')!.textContent).toBe('1 of 6')
  })

  it('works with the keyboard alone', async () => {
    const { user } = await renderLab()
    await toSuperposition(user)
    screen.getByRole('button', { name: 'Measure many' }).focus()
    await user.keyboard('{Enter}')
    expect(screen.getByText('Measurements (1,000)')).toBeTruthy()
    screen.getByRole('button', { name: 'Measure this one' }).focus()
    await user.keyboard('{Enter}')
    await tick()
    screen.getByRole('button', { name: 'Back to before the measurement' }).focus()
    await user.keyboard('{Enter}')
    expect(screen.queryByText('After measurement')).toBeNull()
    mixMenu().focus()
    await user.selectOptions(mixMenu(), 'p13')
    expect(shares()).toEqual([50, 50])
  })
})

describe('hydrogen', () => {
  it('has six levels, no settings, no "Measure this one", and no "Keep Ψ"', async () => {
    const { user, solver } = await renderLab()
    await user.click(screen.getByRole('button', { name: /Finite well/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Hydrogen/ }))
    await tick()
    expect(document.querySelector('.wf-stepper__value')!.textContent).toBe('1 of 6')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryAllByRole('slider')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Measure this one' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Radial probability density' })).toBeTruthy()
    expect(screen.getByText('−13.606 eV')).toBeTruthy()
    // Nothing is solved for hydrogen.
    expect(solver.calls.filter((c) => (c.args[0] as Settings).kind === 'hydrogen')).toHaveLength(0)
    await toSuperposition(user)
    expect(screen.queryByRole('checkbox', { name: 'Keep Ψ when the potential changes' })).toBeNull()
    expect([...mixMenu().options].find((o) => o.value === 'slosh')!.disabled).toBe(true)
  })
})
