import { useState } from 'react'
import type { SettingSpec } from '@physics/quantum_mechanics/wavefunctions/src/potentials'

/** A typed number with its unit. Values outside the range are brought back to it when the field is left. */
export function NumberField({ spec, value, onChange, name }: { spec: SettingSpec; value: number; onChange: (v: number) => void; name?: string }) {
  const decimals = spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? value.toFixed(decimals)
  const commit = (text: string) => {
    const v = Number(text.replace('−', '-'))
    if (text.trim() !== '' && Number.isFinite(v)) onChange(Math.min(spec.max, Math.max(spec.min, spec.integer ? Math.round(v) : v)))
    setDraft(null)
  }
  return (
    <label className="wf-field">
      <span className="wf-field__label">{spec.label}</span>
      <span className="wf-number">
        <input
          className="reading wf-number__input"
          type="text"
          inputMode="decimal"
          aria-label={name}
          value={shown}
          onChange={(e) => {
            setDraft(e.target.value)
            const v = Number(e.target.value.replace('−', '-'))
            if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= spec.min && v <= spec.max && (!spec.integer || Number.isInteger(v))) onChange(v)
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(e.currentTarget.value)
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const next = Math.min(spec.max, Math.max(spec.min, value + (e.key === 'ArrowUp' ? 1 : -1) * spec.step * (e.shiftKey ? 10 : 1)))
              setDraft(null)
              onChange(Number(next.toFixed(decimals)))
            }
          }}
        />
        {spec.unit && <span className="wf-number__unit">{spec.unit}</span>}
      </span>
      <span className="visually-hidden">
        From {spec.min} to {spec.max} {spec.unit}
      </span>
    </label>
  )
}
