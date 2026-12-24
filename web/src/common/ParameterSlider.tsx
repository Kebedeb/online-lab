import type { CSSProperties, Ref } from 'react'
import type { LinkedHighlight } from './useLinkedHighlight'
import './ParameterSlider.css'

interface Props {
  id: string
  /** Matches the LinkedEquation symbol key. */
  linkKey: string
  link: LinkedHighlight
  label: string
  /** The symbol as plain text, e.g. "c" or "γ". */
  symbol: string
  unit: string
  /** CSS color variable of the quantity, e.g. "--q4". */
  color: string
  min: number
  max: number
  step: number
  value: number
  onChange: (value: number) => void
  format?: (value: number) => string
  inputRef?: Ref<HTMLInputElement>
}

/** A labelled slider for one quantity, lit up together with its symbol. */
export function ParameterSlider({
  id,
  linkKey,
  link,
  label,
  symbol,
  unit,
  color,
  min,
  max,
  step,
  value,
  onChange,
  format = (v) => v.toFixed(2),
  inputRef,
}: Props) {
  const active = link.active === linkKey
  const fill = ((value - min) / (max - min)) * 100
  const reading = `${format(value)}${unit ? ` ${unit}` : ''}`
  return (
    <div
      className="param"
      data-active={active || undefined}
      style={{ '--qty': `var(${color})`, '--fill': `${fill}%` } as CSSProperties}
      onPointerEnter={() => link.onHover(linkKey)}
      onPointerLeave={() => link.onHover(null)}
    >
      <div className="param__head">
        <label className="param__label" htmlFor={id}>
          {label} <i className="param__symbol">{symbol}</i>
        </label>
        <output className="param__value reading" htmlFor={id} aria-live="off">
          {reading}
        </output>
      </div>
      <input
        ref={inputRef}
        id={id}
        className="param__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={reading}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        onFocus={() => link.onFocusChange(linkKey)}
        onBlur={() => link.onFocusChange(null)}
      />
    </div>
  )
}
