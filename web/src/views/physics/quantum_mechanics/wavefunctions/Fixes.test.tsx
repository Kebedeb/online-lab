// @vitest-environment jsdom
// The bugs fixed in step 5 (finish), each checked on the page.
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { fakeSolver, field, inMoving, moving, renderMoving, runFrames, surroundings, tick, timeText, installLabFakes } from './labTestKit'
import { timeLabel } from './solution'

installLabFakes()

describe('time never shows a negative zero', () => {
  it('formats a time that rounds to zero as zero', () => {
    expect(timeLabel(-1e-6, 1.5)).toBe('0.0 fs')
    expect(timeLabel(-0, 0.01)).toBe('0.000 fs')
    expect(timeLabel(-0.2, 1.5)).toBe('-0.2 fs')
  })

  it('shows 0.0 fs when the first frame after Play is timed a little before the click', async () => {
    const { user } = await renderMoving()
    await user.click(inMoving('button', /Play/))
    // requestAnimationFrame passes the frame's start time, which can be earlier than the click.
    runFrames(-300)
    expect(timeText()).toBe('0.0 fs')
  })
})

describe('two packets that cancel completely', () => {
  it('say so, and the controls stay usable', async () => {
    const { user } = await renderMoving()
    await surroundings(user, /Empty space/)
    await user.click(inMoving('button', 'Add second packet'))
    fireEvent.change(field('Position, packet 2'), { target: { value: '-3.5' } })
    await user.click(inMoving('radio', 'Right, packet 2'))
    fireEvent.change(field('Phase, packet 2'), { target: { value: '180' } })
    await tick()
    expect(moving().textContent).toContain('These packets cancel each other out')
    // Still usable: the fields, the handles, and changing back.
    expect(field('Position, packet 1').disabled).toBe(false)
    expect(screen.getAllByRole('slider', { name: /^Particle position, packet/ })).toHaveLength(2)
    fireEvent.change(field('Phase, packet 2'), { target: { value: '0' } })
    await tick()
    expect(moving().textContent).not.toContain('These packets cancel each other out')
    expect(inMoving<HTMLButtonElement>('button', /Play/).disabled).toBe(false)
  })
})

describe('drawing by keyboard', () => {
  it('moving along and setting the height draws a continuous line, not a comb', async () => {
    const { user, solver } = await renderMoving()
    await surroundings(user, /Draw your own/)
    const canvas = moving().querySelector<HTMLCanvasElement>('.wf-graph--energy canvas')!
    canvas.focus()
    const up4 = () => {
      for (let k = 0; k < 4; k++) fireEvent.keyDown(canvas, { key: 'ArrowUp' })
    }
    up4() // 2 eV at the middle
    for (let n = 0; n < 5; n++) {
      fireEvent.keyDown(canvas, { key: 'ArrowRight', shiftKey: true })
      up4()
    }
    await tick()
    await tick()
    const drawn = solver.calls.filter((c) => c.fn === 'solve_moving' && (c.args[0] as Settings).kind === 'drawn').at(-1)!
    const points = (drawn.args[0] as Settings).points as number[][]
    // From the first point set to the last (0 to 1.25 nm), the line stays at 2 eV.
    const along = points.filter(([x]) => x >= 0 && x <= 1.25)
    expect(along.length).toBeGreaterThan(40)
    for (const [, v] of along) expect(v).toBeCloseTo(2, 6)
  })
})

describe('loading the solver', () => {
  it('shows how much has downloaded, never names Python, and disappears once ready', async () => {
    const solver = fakeSolver()
    let report: Parameters<typeof solver.onProgress>[0] = () => {}
    solver.onProgress = (cb) => {
      report = cb
      return () => {}
    }
    await renderMoving(false, solver)
    const status = () => moving().querySelector('.wf-status')?.textContent ?? null
    expect(status()).toBe('Loading the solver')
    act(() => report({ stage: 'download', label: 'Downloading Python: 4.1 of 16.4 MB', loaded: 4.1e6, total: 16.4e6 }))
    expect(status()).toBe('Loading the solver: 4.1 of 16.4 MB')
    // After the download, whatever the runner's label says, only the plain line.
    for (const [stage, label] of [['start', 'Starting Python'], ['packages', 'Loading NumPy'], ['program', 'Loading the program']] as const) {
      act(() => report({ stage, label, loaded: 16.4e6, total: 16.4e6 }))
      expect(status()).toBe('Loading the solver')
    }
    expect(moving().textContent).not.toMatch(/Python|NumPy|program/)
    await act(async () => {
      solver.finishLoad()
      await Promise.resolve()
    })
    await tick()
    expect(status()).toBeNull()
  })
})
