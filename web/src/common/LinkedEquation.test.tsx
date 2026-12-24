// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import equationHtml from './__fixtures__/linked-equation.tex?katex'
import { LinkedEquation, type LinkedSymbol } from './LinkedEquation'
import { ParameterSlider } from './ParameterSlider'
import { useLinkedHighlight } from './useLinkedHighlight'

afterEach(cleanup)

const SYMBOLS: LinkedSymbol[] = [
  { key: 'c', label: 'Wave speed, c. Press Enter to adjust.', color: '--q4' },
  { key: 'gamma', label: 'Damping, gamma. Press Enter to adjust.', color: '--q5' },
]

/** An equation with two linked symbols and their sliders, as a simulation page would use them. */
function Harness({
  value,
  onChange,
}: {
  value: { c: number; gamma: number }
  onChange: (key: 'c' | 'gamma', v: number) => void
}) {
  const link = useLinkedHighlight()
  const inputs = useRef<Record<string, HTMLInputElement | null>>({})
  return (
    <div>
      <LinkedEquation
        html={equationHtml}
        symbols={SYMBOLS}
        description="Test equation."
        link={link}
        onActivate={(key) => inputs.current[key]?.focus()}
      />
      <ParameterSlider
        id="wave-speed"
        linkKey="c"
        link={link}
        label="Wave speed"
        symbol="c"
        unit="m/s"
        color="--q4"
        min={0.2}
        max={3.5}
        step={0.05}
        value={value.c}
        onChange={(v) => onChange('c', v)}
        inputRef={(el) => {
          inputs.current.c = el
        }}
      />
      <ParameterSlider
        id="damping"
        linkKey="gamma"
        link={link}
        label="Damping"
        symbol="γ"
        unit="1/s"
        color="--q5"
        min={0}
        max={2}
        step={0.05}
        value={value.gamma}
        onChange={(v) => onChange('gamma', v)}
        inputRef={(el) => {
          inputs.current.gamma = el
        }}
      />
    </div>
  )
}

function renderHarness() {
  const state = { c: 1, gamma: 0.25 }
  render(<Harness value={{ c: 1, gamma: 0.25 }} onChange={(key, v) => (state[key] = v)} />)
  const symbolC = screen.getByRole('button', { name: /wave speed, c/i })
  const symbolGamma = screen.getByRole('button', { name: /damping, gamma/i })
  const sliderC = screen.getByRole('slider', { name: /wave speed/i })
  const sliderGamma = screen.getByRole('slider', { name: /damping/i })
  const rowOf = (slider: HTMLElement) => slider.closest('.param') as HTMLElement
  return { state, symbolC, symbolGamma, sliderC, sliderGamma, rowOf }
}

describe('LinkedEquation with ParameterSlider', () => {
  it('renders the symbols inside the KaTeX equation, not hidden from assistive technology', () => {
    const { symbolC } = renderHarness()
    expect(symbolC.closest('.katex')).not.toBeNull()
    expect(symbolC.closest('[aria-hidden="true"]')).toBeNull()
    expect(symbolC.textContent).toBe('c')
  })

  it('works with the keyboard: Tab to a symbol lights its slider, Enter moves to the slider', async () => {
    const user = userEvent.setup()
    const { symbolC, symbolGamma, sliderC, sliderGamma, rowOf } = renderHarness()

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
    const { state, sliderGamma } = renderHarness()
    fireEvent.change(sliderGamma, { target: { value: '0.3' } })
    expect(state.gamma).toBeCloseTo(0.3)
  })

  it('Space on a symbol also moves to its slider', async () => {
    const user = userEvent.setup()
    const { symbolC, sliderC } = renderHarness()
    act(() => symbolC.focus())
    await user.keyboard(' ')
    expect(document.activeElement).toBe(sliderC)
  })

  it('focusing a slider lights its symbol, and leaving clears it', () => {
    const { symbolC, sliderC } = renderHarness()
    act(() => sliderC.focus())
    expect(symbolC.hasAttribute('data-active')).toBe(true)
    act(() => sliderC.blur())
    expect(symbolC.hasAttribute('data-active')).toBe(false)
  })

  it('pointing at a symbol lights its slider; tapping keeps it lit', () => {
    const { symbolGamma, sliderGamma, rowOf } = renderHarness()
    fireEvent.pointerOver(symbolGamma)
    expect(rowOf(sliderGamma).dataset.active).toBe('true')
    fireEvent.pointerOut(symbolGamma, { relatedTarget: document.body })
    expect(rowOf(sliderGamma).dataset.active).toBeUndefined()
    fireEvent.click(symbolGamma)
    expect(rowOf(sliderGamma).dataset.active).toBe('true')
  })
})
