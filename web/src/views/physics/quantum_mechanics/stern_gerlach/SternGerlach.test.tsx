// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Simulation } from '../../../../simulations/schema'
import SternGerlachLab from './index'

const simulation: Simulation = {
  name: 'Stern–Gerlach',
  language: 'typescript',
  inputs: [],
  outputs: [],
  area: 'physics',
  topic: 'quantum_mechanics',
  slug: 'stern_gerlach',
}

let reduce = false
beforeEach(() => {
  reduce = false
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduce') ? reduce : false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }))
  // jsdom draws nothing on a canvas; the lab copes without one.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const device = (name: RegExp) => screen.getByRole('button', { name })
const marker = (name: string) => screen.getByRole('button', { name })
const menuItem = (name: string) => within(screen.getByRole('menu')).getByRole('menuitem', { name })
const selectedTitle = () => document.getElementById('sg-selected-title')?.textContent ?? null
const benchText = () => document.querySelector('.sg-bench-svg')!.textContent

describe('Stern–Gerlach lab', () => {
  it('opens with the oven and one SG_z at 50% and 50%, and no teaching text', () => {
    render(<SternGerlachLab simulation={simulation} />)
    expect(device(/^SG_z 1, axis at 0°: \+ 50%, − 50%$/)).toBeTruthy()
    expect(benchText()).toContain('+50%')
    expect(benchText()).toContain('−50%')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Stern–Gerlach')
    // Labels only: no paragraphs of explanation anywhere on the page.
    const visibleParagraphs = [...document.querySelectorAll('p')].filter((p) => !p.classList.contains('visually-hidden'))
    expect(visibleParagraphs).toHaveLength(0)
    expect(document.body.textContent).not.toMatch(/atom/i)
  })

  it('by mouse: add, combine, edit, remove, undo', async () => {
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)

    // Add an SG_x on the + channel: it becomes selected.
    await user.click(marker('Add to SG_z 1 +'))
    await user.click(menuItem('SG x'))
    expect(selectedTitle()).toBe('SG_x 2'.replace('_', ''))
    expect(device(/^SG_x 2, axis at 90°: \+ 50%, − 50%$/)).toBeTruthy()

    // Combine both channels of the SG_x: nothing is lost.
    await user.click(marker('Add to SG_x 2 +'))
    await user.click(menuItem('Combine'))
    expect(screen.getByText('Combining')).toBeTruthy()
    await user.click(marker('Combine with SG_x 2 −'))
    expect(device(/^Junction A: combined 100%$/)).toBeTruthy()
    expect(benchText()).not.toContain('lost')

    // An SG_z after the junction gets everything at +.
    await user.click(marker('Add to Junction A combined'))
    await user.click(menuItem('SG z'))
    expect(device(/^SG_z 3, axis at 0°: \+ 100%, − 0%$/)).toBeTruthy()

    // Turn the SG_x into an SG_θ and drag its slider: the junction follows it.
    await user.click(device(/^SG_x 2/))
    await user.click(screen.getByRole('radio', { name: 'SG theta' }))
    expect(device(/^SG_θ 2, axis at 45°/)).toBeTruthy()
    const slider = screen.getByRole('slider', { name: 'θ' })
    for (const v of ['50', '61.5', '77']) fireEvent.change(slider, { target: { value: v } })
    fireEvent.pointerUp(slider)
    expect(device(/^SG_θ 2, axis at 77°/)).toBeTruthy()
    expect(device(/^Junction A: combined 100%$/)).toBeTruthy()

    // One drag is one undo step.
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(device(/^SG_θ 2, axis at 45°/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Redo' }))
    expect(device(/^SG_θ 2, axis at 77°/)).toBeTruthy()

    // Remove the device: both its channels led to the junction, so the junction
    // goes too and the SG_z after it attaches to the SG_z before.
    await user.click(device(/^SG_θ 2/))
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.queryByRole('button', { name: /Junction/ })).toBeNull()
    expect(device(/^SG_z 2, axis at 0°: \+ 100%, − 0%$/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(device(/^Junction A/)).toBeTruthy()
    expect(device(/^SG_θ 2/)).toBeTruthy()
  })

  it('by keyboard: menu, add, combine, Escape, Delete, undo and redo', async () => {
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)
    const plus = marker('Add to SG_z 1 +')
    for (let i = 0; i < 30 && document.activeElement !== plus; i++) await user.tab()
    expect(document.activeElement).toBe(plus)

    // Enter opens the menu with focus on its first item; arrows move; Enter adds.
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(menuItem('SG z'))
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    const theta = device(/^SG_θ 2, axis at 45°/)
    expect(document.activeElement).toBe(theta)

    // Escape closes a menu and puts focus back on its marker.
    act(() => marker('Add to SG_θ 2 +').focus())
    await user.keyboard('{Enter}')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(marker('Add to SG_θ 2 +'))

    // Combine by keyboard; Escape cancels combining.
    await user.keyboard('{Enter}')
    act(() => menuItem('Combine').focus())
    await user.keyboard('{Enter}')
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Combine with/)
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Combining')).toBeNull()
    await user.keyboard('{Enter}')
    act(() => menuItem('Combine').focus())
    await user.keyboard('{Enter}')
    act(() => marker('Combine with SG_θ 2 −').focus())
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(device(/^Junction A/))

    // Typing in the angle box: Delete and Ctrl+Z belong to the box.
    act(() => device(/^SG_θ 2/).focus())
    await user.keyboard('{Enter}')
    const box = screen.getByRole('textbox', { name: 'θ in degrees' })
    await user.click(box)
    await user.keyboard('{Control>}a{/Control}{Delete}60.5')
    await user.keyboard('{Control>}z{/Control}')
    expect(device(/^SG_θ 2/)).toBeTruthy()
    await user.clear(box)
    await user.type(box, '60.5{Enter}')
    expect(device(/^SG_θ 2, axis at 60.5°/)).toBeTruthy()

    // Delete removes the selected device; Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y work.
    act(() => device(/^SG_θ 2/).focus())
    await user.keyboard('{Delete}')
    expect(screen.queryByRole('button', { name: /^SG_θ 2/ })).toBeNull()
    await user.keyboard('{Control>}z{/Control}')
    expect(device(/^SG_θ 2, axis at 60.5°/)).toBeTruthy()
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    expect(screen.queryByRole('button', { name: /^SG_θ 2/ })).toBeNull()
    await user.keyboard('{Control>}z{/Control}{Control>}y{/Control}')
    expect(screen.queryByRole('button', { name: /^SG_θ 2/ })).toBeNull()
  })

  it('with 4 devices the device choices are disabled and the menu says 4 of 4', async () => {
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)
    await user.click(screen.getByRole('button', { name: 'Examples' }))
    await user.click(menuItem('Z → X → Z on one path → combine → Z'))
    expect(device(/^Junction A: combined 83.3%, lost 16.7%$/)).toBeTruthy()
    expect(device(/^SG_z 4, axis at 0°: \+ 90%, − 10%$/)).toBeTruthy()
    await user.click(marker('Add to SG_z 4 +'))
    for (const t of ['SG z', 'SG x', 'SG theta']) expect((menuItem(t) as HTMLButtonElement).disabled).toBe(true)
    expect((menuItem('Combine') as HTMLButtonElement).disabled).toBe(false)
    expect(within(screen.getByRole('menu')).getByText('4 of 4')).toBeTruthy()
    // Loading an example can be undone.
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(device(/^SG_z 1/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^SG_z 4/ })).toBeNull()
  })

  it('Combine is disabled with no second open channel; Clear returns to the opening state', async () => {
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)
    await user.click(device(/^SG_z 1/))
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    expect(benchText()).toContain('100%')
    await user.click(marker('Add to Oven beam'))
    expect((menuItem('Combine') as HTMLButtonElement).disabled).toBe(true)
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(device(/^SG_z 1, axis at 0°: \+ 50%, − 50%$/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.queryByRole('button', { name: /^SG_z 1/ })).toBeNull()
  })

  it('a device no particles reach shows – at both channels', async () => {
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)
    await user.click(screen.getByRole('button', { name: 'Examples' }))
    await user.click(menuItem('Z → Z'))
    await user.click(marker('Add to SG_z 2 −'))
    await user.click(menuItem('SG x'))
    expect(device(/^SG_x 3, axis at 90°: \+ –, − –$/)).toBeTruthy()
  })

  it('plot and table open from the bar; selecting a device highlights its rows', async () => {
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)
    await user.click(screen.getByRole('button', { name: 'Examples' }))
    await user.click(menuItem('Z → X → θ'))
    await user.click(screen.getByRole('button', { name: 'Plot' }))
    await user.click(screen.getByRole('button', { name: 'Table' }))
    // No device selected: the plot follows the last device.
    expect(screen.getByRole('img', { name: /P\(\+\) = 0\.933/ })).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(7) // header + 3 devices × 2 channels
    await user.click(device(/^SG_x 2/))
    const highlighted = table.querySelectorAll('tr[data-selected]')
    expect(highlighted).toHaveLength(2)
    expect(highlighted[0].textContent).toContain('2')
    expect(screen.getByRole('img', { name: /P\(\+\) = 0\.500/ })).toBeTruthy()
    // The share of all particles fired: SG_x 2 + carries 25%.
    expect(highlighted[0].textContent).toMatch(/50%\s*25%/)
  })

  it('firing with reduced motion works and draws nothing that counts', async () => {
    reduce = true
    const user = userEvent.setup()
    render(<SternGerlachLab simulation={simulation} />)
    await user.click(screen.getByRole('button', { name: 'Fire one' }))
    await user.click(screen.getByRole('button', { name: 'Fire burst' }))
    expect(document.body.textContent).not.toMatch(/\bcount/i)
  })
})
