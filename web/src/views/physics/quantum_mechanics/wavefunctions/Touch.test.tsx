// @vitest-environment jsdom
// Touch: drawing, erasing, every kind of handle, and choosing a region, with
// touch pointer events (pointerType "touch"), as a finger on a phone sends them.
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { field, inMoving, installLabFakes, moving, renderMoving, surroundings, tick } from './labTestKit'

installLabFakes()

// The graphs are 1000 px wide here: x runs from −6 nm at 76 px to 6 nm at 984 px.
const at = (x: number) => 76 + ((x + 6) / 12) * 908
const finger = { pointerType: 'touch', pointerId: 7, isPrimary: true }

/** A finger pressed on `el`, moved through `path`, and lifted. */
async function swipe(el: () => Element, path: [number, number][]) {
  fireEvent.pointerDown(el(), { ...finger, button: 0, clientX: path[0][0], clientY: path[0][1] })
  for (const [x, y] of path.slice(1)) fireEvent.pointerMove(el(), { ...finger, clientX: x, clientY: y })
  const [x, y] = path.at(-1)!
  fireEvent.pointerUp(el(), { ...finger, clientX: x, clientY: y })
  await tick()
  await tick()
}
const line = (x0: number, x1: number, y: number, n = 12): [number, number][] => Array.from({ length: n + 1 }, (_, i) => [at(x0 + ((x1 - x0) * i) / n), y])
const energyCanvas = () => moving().querySelector('.wf-graph--energy canvas')!
const densityCanvas = () => moving().querySelector('.wf-graph--density canvas')!
const slider = (name: string) => () => screen.getByRole('slider', { name })
const lastDrawn = (calls: { fn: string; args: unknown[] }[]) => (calls.filter((c) => c.fn === 'solve_moving' && (c.args[0] as Settings).kind === 'drawn').at(-1)!.args[0] as Settings).points as number[][]

describe('touch on the Moving particle tab', () => {
  it('draws and erases a potential', async () => {
    const { user, solver } = await renderMoving()
    await surroundings(user, /Draw your own/)
    await swipe(energyCanvas, line(-1.5, 1.5, 90))
    const drawn = lastDrawn(solver.calls)
    expect(Math.max(...drawn.map(([, v]) => Math.abs(v)))).toBeGreaterThan(1)
    expect(inMoving<HTMLButtonElement>('button', 'Undo').disabled).toBe(false)
    await user.click(inMoving('radio', 'Erase'))
    await swipe(energyCanvas, line(-2.2, 2.2, 90))
    expect(Math.max(...lastDrawn(solver.calls).map(([, v]) => Math.abs(v)))).toBe(0)
  })

  it('drags a handle of the surroundings (the barrier height)', async () => {
    await renderMoving()
    const before = Number(field('Height').value)
    const h = slider('Height')
    await swipe(h, [
      [500, 120],
      [500, 100],
      [500, 80],
    ])
    expect(Number(field('Height').value)).toBeGreaterThan(before)
  })

  it('drags the packet, its arrow, and the particle energy line', async () => {
    await renderMoving()
    await swipe(slider('Particle position'), line(-3.5, -4.5, 150))
    expect(Number(field('Position').value)).toBeCloseTo(-4.5, 1)
    // The arrow's tip, pulled back past the hump: the packet turns round.
    await swipe(slider('Speed and direction'), line(-2.5, -6, 150))
    expect(inMoving<HTMLButtonElement>('radio', 'Left').getAttribute('aria-checked')).toBe('true')
    const energy = Number(field('Energy').value)
    await swipe(slider('Particle energy'), [
      [at(-4), 150],
      [at(-4), 120],
      [at(-4), 90],
    ])
    expect(Number(field('Energy').value)).toBeGreaterThan(energy)
  })

  it('chooses a region by a sideways swipe on the density graph', async () => {
    await renderMoving()
    await swipe(densityCanvas, line(1, 4, 200))
    expect(moving().textContent).toMatch(/Probability in region/)
  })

  it('gives an overlapping touch to the nearer handle', async () => {
    await renderMoving()
    // Lay the hump at (100, 100) and the arrow tip at (120, 100): their 44 px areas overlap.
    const place = (el: Element, x: number) =>
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ left: x - 22, right: x + 22, top: 78, bottom: 122, width: 44, height: 44, x: x - 22, y: 78, toJSON() {} })
    const hump = slider('Particle position')()
    const tip = slider('Speed and direction')()
    place(hump, 100)
    place(tip, 120)
    const direction = inMoving<HTMLButtonElement>('radio', 'Right').getAttribute('aria-checked')
    // Pressed on the tip's area, but nearer the hump's middle: the hump moves, the arrow does not turn.
    fireEvent.pointerDown(tip, { ...finger, button: 0, clientX: 104, clientY: 100 })
    fireEvent.pointerMove(hump, { ...finger, clientX: at(-4.5), clientY: 100 })
    fireEvent.pointerUp(hump, { ...finger, clientX: at(-4.5), clientY: 100 })
    await tick()
    expect(Number(field('Position').value)).toBeCloseTo(-4.5, 1)
    expect(inMoving<HTMLButtonElement>('radio', 'Right').getAttribute('aria-checked')).toBe(direction)
  })
})
