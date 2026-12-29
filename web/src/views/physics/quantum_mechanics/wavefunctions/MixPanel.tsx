import { MOST_TERMS, type Term } from '@physics/quantum_mechanics/wavefunctions/src/mix'
import type { SettingSpec } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { levelName } from './graphs'
import { NumberField } from './NumberField'
import { signed } from './solution'

export type PresetId = 'p12' | 'p13' | 'p23' | 'p123' | 'slosh' | 'custom'

export interface PresetChoice {
  id: PresetId
  name: string
  /** Why this potential cannot make it (null when it can). */
  reason: string | null
}

const AMOUNT: SettingSpec = { id: 'share', label: 'Amount', unit: '%', min: 0, max: 100, default: 50, step: 0.1 }
const PHASE: SettingSpec = { id: 'phase', label: 'Phase', unit: '°', min: 0, max: 360, default: 0, step: 1, integer: true }

/** The Superposition tab's State section: a ready-made mix or a custom one, level by level. */
export function MixPanel(props: {
  preset: PresetId
  choices: PresetChoice[]
  terms: Term[]
  energies: Float64Array
  /** Levels on offer. */
  count: number
  onPreset: (id: PresetId) => void
  onShare: (index: number, share: number) => void
  onPhase: (index: number, phase: number) => void
  onAdd: (level: number) => void
  onRemove: (level: number) => void
}) {
  const { preset, choices, terms, energies, count } = props
  // A packet is made of many levels: its rows would be a long list, so it is summed up.
  const rows = preset !== 'slosh'
  const missing = Array.from({ length: count }, (_, i) => i).filter((i) => !terms.some((t) => t.level === i))
  return (
    <>
      <label className="wf-field">
        <span className="wf-field__label">Mix</span>
        <select className="wf-select" value={preset} onChange={(e) => props.onPreset(e.target.value as PresetId)}>
          {choices.map((c) => (
            <option key={c.id} value={c.id} disabled={c.reason !== null}>
              {c.reason ? `${c.name} (${c.reason})` : c.name}
            </option>
          ))}
        </select>
      </label>
      {!rows && (
        <p className="wf-note">
          Made of {terms.length} level{terms.length === 1 ? '' : 's'}
        </p>
      )}
      {rows && (
        <ul className="wf-terms" aria-label="Levels in the mix">
          {terms.map((t, i) => (
            <li key={t.level} className="wf-term">
              <div className="wf-term__head">
                <span className="wf-term__name">{levelName(t.level)}</span>
                <span className="reading wf-term__energy">{t.level < energies.length ? `${signed(energies[t.level], 3)} eV` : ''}</span>
                <button
                  type="button"
                  className="button wf-small-button wf-term__remove"
                  aria-label={`Remove ${levelName(t.level)}`}
                  disabled={terms.length <= 1}
                  onClick={() => props.onRemove(t.level)}
                >
                  ×
                </button>
              </div>
              <TermControl
                spec={AMOUNT}
                name={`Amount of ${levelName(t.level)}`}
                value={100 * t.share}
                onChange={(v) => props.onShare(i, v / 100)}
              />
              <TermControl spec={PHASE} name={`Phase of ${levelName(t.level)}`} value={t.phase} onChange={(v) => props.onPhase(i, v)} />
            </li>
          ))}
        </ul>
      )}
      {rows && terms.length < MOST_TERMS && missing.length > 0 && (
        <label className="wf-field wf-add">
          <span className="wf-field__label">Add level</span>
          <select
            className="wf-select"
            value=""
            onChange={(e) => {
              if (e.target.value !== '') props.onAdd(Number(e.target.value))
            }}
          >
            <option value="">Choose…</option>
            {missing.map((i) => (
              <option key={i} value={i}>
                {levelName(i)}, {signed(energies[i], 3)} eV
              </option>
            ))}
          </select>
        </label>
      )}
      {rows && terms.length >= MOST_TERMS && <p className="wf-note">At most {MOST_TERMS} levels</p>}
    </>
  )
}

/** A slider and a typed number for the same value. */
function TermControl({ spec, name, value, onChange }: { spec: SettingSpec; name: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="wf-term__control">
      <span className="wf-term__label" aria-hidden="true">
        {spec.label}
      </span>
      <input
        className="wf-slider"
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        aria-label={name}
        aria-valuetext={`${value.toFixed(spec.integer ? 0 : 1)}${spec.unit === '%' ? '%' : ' degrees'}`}
        style={{ ['--fill' as string]: `${(100 * (value - spec.min)) / (spec.max - spec.min)}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <NumberField spec={spec} value={value} onChange={onChange} name={`${name}, typed`} />
    </div>
  )
}
