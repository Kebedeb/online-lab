// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { WaveEquationPanel } from '../home/WaveEquationPanel'

afterEach(cleanup)

function renderPanel() {
  const state = { c: 1, gamma: 0.25 }
  const utils = render(
    <WaveEquationPanel
      c={state.c}
      gamma={state.gamma}
      onC={(v) => (state.c = v)}
      onGamma={(v) => (state.gamma = v)}
      paused={false}
      onTogglePause={() => {}}
    />,
  )
  const symbolC = screen.getByRole('button', { name: /wave speed, c/i })
  const symbolGamma = screen.getByRole('button', { name: /damping, gamma/i })
  const sliderC = screen.getByRole('slider', { name: /wave speed/i })
  const sliderGamma = screen.getByRole('slider', { name: /damping/i })
  const rowOf = (slider: HTMLElement) => slider.closest('.param') as HTMLElement
  return { ...utils, state, symbolC, symbolGamma, sliderC, sliderGamma, rowOf }
}

describe('LinkedEquation with the wave panel', () => {
  it('renders the symbols inside the KaTeX equation, not hidden from assistive technology', () => {
    const { symbolC } = renderPanel()
    expect(symbolC.closest('.katex')).not.toBeNull()
    expect(symbolC.closest('[aria-hidden="true"]')).toBeNull()
    expect(symbolC.textContent).toBe('c')
  })

  it('works with the keyboard: Tab to a symbol lights its slider, Enter moves to the slider', async () => {
    const user = userEvent.setup()
    const { symbolC, symbolGamma, sliderC, sliderGamma, rowOf } = renderPanel()

    // Pause button first, then the two symbols, in reading order.
    await user.tab()
    expect(document.activeElement?.textContent).toBe('Pause')
    await user.tab()
    expect(document.activeElement).toBe(symbolC)
    expect(rowOf(sliderC).dataset.active).toBe('true')
    expect(rowOf(sliderGamma).dataset.active).toBeUndefined()
    expect(symbolC.getAttribute('aria-pressed')).toBe('true')

    await user.tab()
    expect(document.activeElement).toBe(symbolGamma)
    expect(rowOf(sliderGamma).dataset.active).toBe('true')
    expect(rowOf(sliderC).dataset.active).toBeUndefined()

    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(sliderGamma)
    // Using the slider keeps its symbol lit.
    expect(symbolGamma.hasAttribute('data-active')).toBe(true)

  })

  it('a slider change reaches the page state', () => {
    // Arrow keys on a range input are handled by the browser itself, which
    // jsdom does not imitate; that part is checked by hand in a browser.
    const { state, sliderGamma } = renderPanel()
    fireEvent.change(sliderGamma, { target: { value: '0.3' } })
    expect(state.gamma).toBeCloseTo(0.3)
  })

  it('Space on a symbol also moves to its slider', async () => {
    const user = userEvent.setup()
    const { symbolC, sliderC } = renderPanel()
    act(() => symbolC.focus())
    await user.keyboard(' ')
    expect(document.activeElement).toBe(sliderC)
  })

  it('focusing a slider lights its symbol, and leaving clears it', () => {
    const { symbolC, sliderC } = renderPanel()
    act(() => sliderC.focus())
    expect(symbolC.hasAttribute('data-active')).toBe(true)
    act(() => sliderC.blur())
    expect(symbolC.hasAttribute('data-active')).toBe(false)
  })

  it('pointing at a symbol lights its slider; tapping keeps it lit', () => {
    const { symbolGamma, sliderGamma, rowOf } = renderPanel()
    fireEvent.pointerOver(symbolGamma)
    expect(rowOf(sliderGamma).dataset.active).toBe('true')
    fireEvent.pointerOut(symbolGamma, { relatedTarget: document.body })
    expect(rowOf(sliderGamma).dataset.active).toBeUndefined()
    fireEvent.click(symbolGamma)
    expect(rowOf(sliderGamma).dataset.active).toBe('true')
  })
})
