import { useRef } from 'react'
import { LinkedEquation, type LinkedSymbol } from '../common/LinkedEquation'
import { ParameterSlider } from '../common/ParameterSlider'
import { useLinkedHighlight } from '../common/useLinkedHighlight'
import equationHtml from './wave-equation.tex?katex'
import { FIELD_SPAN, MAX_SPEED } from './wave/WaveField'

export const SPEED_RANGE = { min: 0.2, max: Math.floor(MAX_SPEED * 10) / 10, step: 0.05 }
export const DAMPING_RANGE = { min: 0, max: 2, step: 0.05 }


const SYMBOLS: LinkedSymbol[] = [
  { key: 'c', label: 'Wave speed, c. Press Enter to adjust.', color: '--q4' },
  { key: 'gamma', label: 'Damping, gamma. Press Enter to adjust.', color: '--q5' },
]

interface Props {
  c: number
  gamma: number
  onC: (v: number) => void
  onGamma: (v: number) => void
  paused: boolean
  onTogglePause: () => void
}

/** The wave equation, live values, and the controls it is linked to. */
export function WaveEquationPanel({ c, gamma, onC, onGamma, paused, onTogglePause }: Props) {
  const link = useLinkedHighlight()
  const inputs = useRef<Record<string, HTMLInputElement | null>>({})

  return (
    <section className="equation-panel" aria-labelledby="equation-title" data-no-wave>
      <div className="equation-panel__top">
        <h2 id="equation-title" className="equation-panel__title">
          The wave behind this page
        </h2>
        <button
          type="button"
          className="button equation-panel__play"
          onClick={onTogglePause}
          aria-pressed={paused}
        >
          {paused ? 'Play' : 'Pause'}
        </button>
      </div>

      <LinkedEquation
        html={equationHtml}
        symbols={SYMBOLS}
        description="The damped wave equation: the second time derivative of u equals c squared times the sum of the second derivatives of u in x and y, minus gamma times the first time derivative of u."
        link={link}
        onActivate={(key) => inputs.current[key]?.focus()}
      />

      <div className="equation-panel__sliders">
        <ParameterSlider
          id="wave-speed"
          linkKey="c"
          link={link}
          label="Wave speed"
          symbol="c"
          unit="m/s"
          color="--q4"
          {...SPEED_RANGE}
          value={c}
          onChange={onC}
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
          {...DAMPING_RANGE}
          value={gamma}
          onChange={onGamma}
          inputRef={(el) => {
            inputs.current.gamma = el
          }}
        />
      </div>

      <div className="equation-panel__legend">
        <span className="legend-swatch legend-swatch--neg" aria-hidden="true" />
        <span>Below rest</span>
        <span className="legend-swatch legend-swatch--pos" aria-hidden="true" />
        <span>Above rest</span>
      </div>
      <p className="equation-panel__note">
        u is the height of the surface. The field is {FIELD_SPAN} m across, and its edges let
        waves leave.
      </p>
    </section>
  )
}
