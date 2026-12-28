import { useEffect, useMemo, useRef } from 'react'
import { emptyDrawing, toPoints } from '@physics/quantum_mechanics/wavefunctions/src/drawing'
import { defaultSettings, KINDS, type Settings, shape as shapeOf } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { displayRange, energyAxis } from './solution'

const W = 96
const H = 56

/** A small picture of a potential, from the same code that draws the graph. */
export function PotentialPicture({ settings }: { settings: Settings }) {
  const path = useMemo(() => {
    const shape = shapeOf(settings)
    const range = displayRange(shape)
    const [lo, hi] = energyAxis(shape, settings, range)
    const px = (x: number) => ((x - range[0]) / (range[1] - range[0])) * W
    const py = (v: number) => H - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H
    const xs: number[] = []
    for (let i = 0; i <= 120; i++) xs.push(range[0] + ((range[1] - range[0]) * i) / 120)
    for (const j of shape.jumps) xs.push(j - 1e-9, j + 1e-9)
    xs.sort((a, b) => a - b)
    const inside = xs.filter((x) => x >= shape.region[0] && x <= shape.region[1])
    const d = inside.map((x, i) => `${i ? 'L' : 'M'}${px(x).toFixed(1)} ${py(shape.V(shape.radial ? Math.max(x, 1e-6) : x)).toFixed(1)}`).join(' ')
    const walls = shape.walls ? [px(shape.region[0]), px(shape.region[1])] : []
    return { d, walls }
  }, [settings])
  return (
    <svg className="wf-picture" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {path.walls.map((x) => (
        <line key={x} x1={x} x2={x} y1={0} y2={H} className="wf-picture__wall" />
      ))}
      <path d={path.d} className="wf-picture__line" />
    </svg>
  )
}

const DRAWN: Settings = { kind: 'drawn', mass: 1, points: toPoints(emptyDrawing()) }

/** Picks a potential: ten named pictures, and "Draw your own" set apart. Closes on a choice, Escape, or a click elsewhere. */
export function Gallery({ current, onChoose, onClose }: { current: string; onChoose: (kind: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null
      if (t && !ref.current?.contains(t) && !t.closest('.wf-gallery-button')) onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [onClose])

  const pictures = useMemo(() => KINDS.map((k) => ({ kind: k.kind, name: k.name, settings: defaultSettings(k.kind) })), [])
  return (
    <div className="wf-gallery" id="wf-gallery" ref={ref} role="dialog" aria-label="Choose a potential">
      <ul className="wf-gallery__grid">
        {pictures.map((p) => (
          <li key={p.kind}>
            <button type="button" className="wf-gallery__item" aria-current={p.kind === current} onClick={() => onChoose(p.kind)}>
              <PotentialPicture settings={p.settings} />
              <span>{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="wf-gallery__item wf-gallery__draw" aria-current={current === 'drawn'} onClick={() => onChoose('drawn')}>
        <PotentialPicture settings={DRAWN} />
        <span>Draw your own</span>
      </button>
    </div>
  )
}
