import { useState } from 'react'
import { type BenchDevice, type DeviceType, formatAngle } from '@physics/quantum_mechanics/stern_gerlach/src'
import { TYPE_LABEL, TYPE_SPOKEN } from './Menus'

interface Props {
  device: BenchDevice
  onType: (type: DeviceType) => void
  /** A change of angle; `group` joins it to the current slider drag. */
  onAngle: (angle: number, group: boolean) => void
  /** The current drag or run of key presses has ended. */
  onAngleDone: () => void
}

/** Accepts "60", "60.5" or "60,5", from 0 to 180 with at most one decimal. */
export function parseAngle(text: string): number | null {
  const t = text.trim().replace(',', '.').replace(/°$/, '')
  if (!/^\d{1,3}(\.\d)?$/.test(t)) return null
  const v = Number(t)
  return v >= 0 && v <= 180 ? v : null
}

/** Type, angle slider and exact-angle box for the selected device. */
export function DeviceControls({ device, onType, onAngle, onAngleDone }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = String(Number(device.angle.toFixed(1)))
  const invalid = draft !== null && parseAngle(draft) === null

  const commit = () => {
    if (draft === null) return
    const v = parseAngle(draft)
    if (v !== null) {
      onAngle(v, false)
      onAngleDone()
    }
  }

  return (
    <div className="sg-controls">
      <div className="sg-types" role="radiogroup" aria-label="Device type">
        {(['z', 'x', 'theta'] as const).map((t) => (
          <label key={t} className="sg-type">
            <input
              type="radio"
              name={`sg-type-${device.id}`}
              value={t}
              checked={device.type === t}
              aria-label={TYPE_SPOKEN[t]}
              onChange={() => onType(t)}
            />
            <span aria-hidden="true">{TYPE_LABEL[t]}</span>
          </label>
        ))}
      </div>
      {device.type === 'theta' && (
        <div className="sg-angle">
          <input
            className="sg-angle__slider"
            type="range"
            min={0}
            max={180}
            step={0.1}
            value={device.angle}
            aria-label="θ"
            aria-valuetext={formatAngle(device.angle)}
            onChange={(e) => onAngle(Number(e.target.value), true)}
            onPointerUp={onAngleDone}
            onBlur={onAngleDone}
          />
          <label className="sg-angle__box">
            <span className="visually-hidden">θ in degrees</span>
            <input
              type="text"
              inputMode="decimal"
              className="reading"
              size={5}
              value={draft ?? shown}
              aria-invalid={invalid || undefined}
              onFocus={() => setDraft(shown)}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commit()
                  const v = draft === null ? null : parseAngle(draft)
                  if (v !== null) setDraft(String(v))
                } else if (e.key === 'Escape') {
                  setDraft(shown)
                }
              }}
              onBlur={() => {
                commit()
                setDraft(null)
              }}
            />
            <span aria-hidden="true">°</span>
          </label>
        </div>
      )}
    </div>
  )
}
