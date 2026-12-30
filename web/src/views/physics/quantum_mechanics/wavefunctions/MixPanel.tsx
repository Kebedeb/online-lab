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
        <div className="wf-terms-block">
          <div className="wf-terms__head" aria-hidden="true">
            <span>Level</span>
            <span>Amount</span>
            <span />
            <span>Phase</span>
          </div>
          <ul className="wf-terms" aria-label="Levels in the mix">
            {terms.map((t, i) => {
              const energy = t.level < energies.length ? `${signed(energies[t.level], 3)} eV` : ''
              const name = levelName(t.level)
              return (
                // One compact line per level, so that five levels and the values fit together.
                <li key={t.level} className="wf-term">
                  <span className="wf-term__name" title={energy}>
                    {name}
                    <span className="visually-hidden">, {energy}</span>
                  </span>
                  <input
                    className="wf-slider"
                    type="range"
                    min={AMOUNT.min}
                    max={AMOUNT.max}
                    step={AMOUNT.step}
                    value={100 * t.share}
                    aria-label={`Amount of ${name}`}
                    aria-valuetext={`${(100 * t.share).toFixed(1)}%`}
                    style={{ ['--fill' as string]: `${100 * t.share}%` }}
                    onChange={(e) => props.onShare(i, Number(e.target.value) / 100)}
                  />
                  <NumberField spec={AMOUNT} value={100 * t.share} onChange={(v) => props.onShare(i, v / 100)} name={`Amount of ${name}, typed`} />
                  <NumberField spec={PHASE} value={t.phase} onChange={(v) => props.onPhase(i, v)} name={`Phase of ${name}`} />
                  <button
                    type="button"
                    className="button wf-small-button wf-term__remove"
                    aria-label={`Remove ${name}`}
                    disabled={terms.length <= 1}
                    onClick={() => props.onRemove(t.level)}
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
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
