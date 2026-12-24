import { useEffect, useRef } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { type DeviceType, MAX_BENCH_DEVICES } from '@physics/quantum_mechanics/stern_gerlach/src'

/** Arrow keys move between a menu's items; Escape and Tab close it. */
function menuKeys(e: KeyboardEvent<HTMLElement>, close: (refocus: boolean) => void) {
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')]
  const at = items.indexOf(document.activeElement as HTMLButtonElement)
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
    e.preventDefault()
    items[(at + 1) % items.length]?.focus()
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
    e.preventDefault()
    items[(at - 1 + items.length) % items.length]?.focus()
  } else if (e.key === 'Home') {
    e.preventDefault()
    items[0]?.focus()
  } else if (e.key === 'End') {
    e.preventDefault()
    items[items.length - 1]?.focus()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close(true)
  } else if (e.key === 'Tab') {
    close(false)
  }
}

function useFocusFirst() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus()
  }, [])
  return ref
}

const SG = (sub: string) => (
  <>
    SG<sub>{sub}</sub>
  </>
)

export const TYPE_LABEL: Record<DeviceType, ReactNode> = { z: SG('z'), x: SG('x'), theta: SG('θ') }
export const TYPE_SPOKEN: Record<DeviceType, string> = { z: 'SG z', x: 'SG x', theta: 'SG theta' }

/** The menu beside an open channel: add a device there, or start combining. */
export function AddMenu({
  style,
  label,
  devices,
  canCombine,
  onAdd,
  onCombine,
  onClose,
}: {
  style: CSSProperties
  label: string
  devices: number
  canCombine: boolean
  onAdd: (type: DeviceType) => void
  onCombine: () => void
  onClose: (refocus: boolean) => void
}) {
  const ref = useFocusFirst()
  const full = devices >= MAX_BENCH_DEVICES
  return (
    <div
      ref={ref}
      className="sg-menu sg-menu--add"
      role="menu"
      aria-label={label}
      style={style}
      onKeyDown={(e) => menuKeys(e, onClose)}
      onClick={(e) => e.stopPropagation()}
    >
      {(['z', 'x', 'theta'] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="menuitem"
          className="sg-menu__item"
          disabled={full}
          aria-label={TYPE_SPOKEN[t]}
          onClick={() => onAdd(t)}
        >
          {TYPE_LABEL[t]}
        </button>
      ))}
      <button type="button" role="menuitem" className="sg-menu__item" disabled={!canCombine} onClick={onCombine}>
        Combine
      </button>
      {full && (
        <span className="sg-menu__state" role="note">
          {devices} of {MAX_BENCH_DEVICES}
        </span>
      )}
    </div>
  )
}

/** The list of ready-made benches. */
export function ExamplesMenu({
  examples,
  onPick,
  onClose,
}: {
  examples: { id: string; name: string }[]
  onPick: (id: string) => void
  onClose: (refocus: boolean) => void
}) {
  const ref = useFocusFirst()
  return (
    <div ref={ref} className="sg-menu sg-menu--examples" role="menu" aria-label="Examples" onKeyDown={(e) => menuKeys(e, onClose)}>
      {examples.map((x) => (
        <button key={x.id} type="button" role="menuitem" className="sg-menu__item" onClick={() => onPick(x.id)}>
          {x.name}
        </button>
      ))}
    </div>
  )
}
