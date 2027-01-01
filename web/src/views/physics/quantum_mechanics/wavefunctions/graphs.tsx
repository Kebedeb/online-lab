import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { columnX } from '@physics/quantum_mechanics/wavefunctions/src/drawing'
import type { SettingSpec, Shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { axes, band, curve, type Frame, hatch, hline, makeFrame, NARROW, type Palette, phaseColor, pointerLine, wall } from './draw'
import type { Handle } from './handles'
import { Legend, type LegendItem } from './Legend'
import { PlotCanvas } from './PlotCanvas'
import { groupLevels, signed, type Solution } from './solution'
import { passToNearer } from './touchArea'

const SUB = '₀₁₂₃₄₅₆₇₈₉'
/** "E₁₂": level numbers as subscripts. */
export function levelName(n: number): string {
  return `E${String(n + 1).replace(/\d/g, (d) => SUB[Number(d)])}`
}

/** Bottom padding: room for numbers and the title under the graph that carries the x axis. */
const AXIS_BOTTOM = 46
const NO_AXIS_BOTTOM = 6
/** Levels closer than this on screen (px) share one label. */
const LABEL_GAP = 20
/** A click within this distance of a level's line (px) selects it. */
const HIT = 10

/** Samples V across the shown range, with exact vertical sides at jumps. */
function sampleShape(shape: Shape, range: [number, number], n: number) {
  const xs: number[] = []
  for (let i = 0; i <= n; i++) xs.push(range[0] + ((range[1] - range[0]) * i) / n)
  for (const j of shape.jumps) xs.push(j - 1e-9, j + 1e-9)
  xs.sort((a, b) => a - b)
  const inside = xs.filter((x) => x >= shape.region[0] && x <= shape.region[1])
  if (shape.radial && inside[0] === 0) inside[0] = 1e-6
  return { xs: inside, vs: inside.map((x) => shape.V(x)) }
}

const vAt = (shape: Shape, x: number) => shape.V(shape.radial ? Math.max(x, 1e-9) : x)

/** Horizontal x ranges where V is above E (classically forbidden at that energy). */
function forbidden(shape: Shape, range: [number, number], E: number, n = 600): [number, number][] {
  const out: [number, number][] = []
  let start: number | null = null
  const step = (range[1] - range[0]) / n
  for (let i = 0; i <= n; i++) {
    const x = range[0] + step * i
    const inRegion = x >= shape.region[0] && x <= shape.region[1]
    const above = inRegion && vAt(shape, x) > E
    if (above && start === null) start = x - step / 2
    if (!above && start !== null) {
      out.push([start, x - step / 2])
      start = null
    }
  }
  if (start !== null) out.push([start, range[1]])
  return out
}

function walls(ctx: CanvasRenderingContext2D, f: Frame, shape: Shape, p: Palette) {
  // Hydrogen has no wall: its levels come from their formulas, with no edge.
  if (!shape.walls || shape.radial) return
  hatch(ctx, f, f.x0, shape.region[0], p.line)
  hatch(ctx, f, shape.region[1], f.x1, p.line)
  wall(ctx, f, shape.region[0], p.text)
  wall(ctx, f, shape.region[1], p.text)
}

/** Places an HTML box beside the pointer line, on whichever side has more room. */
function besideStyle(f: Frame, x: number) {
  const X = f.px(x)
  return X < (f.left + f.right) * 0.6 ? { left: X + 10 } : { right: f.width - X + 10 }
}

function Readout({ f, x, text }: { f: Frame; x: number; text: string }) {
  return (
    <p className="wf-readout reading" style={besideStyle(f, x)}>
      {text}
    </p>
  )
}

// ---------------------------------------------------------------- energy graph

export interface Drawing {
  values: Float64Array
  tool: 'draw' | 'erase'
  /** The column the keyboard shapes, when the graph has focus. */
  cursor: number
  /** True until the first stroke: shows "Drag to draw". */
  empty: boolean
}

/** A superposition on the energy graph: each level's share, and the average energy. */
export interface MixMarks {
  /** Share of each level (0 for levels not in the mix). */
  shares: Float64Array
  /** The average energy ⟨E⟩ (eV). */
  mean: number
}

export interface EnergyGraphProps {
  palette: Palette | null
  shape: Shape
  solution: Solution
  /** Levels offered (at most the solution's bound levels). */
  count: number
  /** True while the shown levels belong to older settings. */
  stale: boolean
  range: [number, number]
  energy: [number, number]
  level: number
  pointer: number | null
  onPointer: (x: number | null) => void
  onPickLevel: (n: number) => void
  onKeyDown: (e: KeyboardEvent<HTMLCanvasElement>) => void
  xAxis: boolean
  xTitle: string
  handles: Handle[]
  specFor: (id: string) => SettingSpec
  valueOf: (id: string) => number
  onHandle: (h: Handle, value: number, phase: 'start' | 'move' | 'end') => void
  onHandleStep: (id: string, steps: number) => void
  drawing: Drawing | null
  onStroke: (x: number, v: number, phase: 'start' | 'move' | 'end') => void
  /** A superposition (Superposition tab, or after a measurement): its levels light up by share. */
  mix?: MixMarks | null
  /** What to say when there are no levels (default "No bound states"; empty: nothing). */
  emptyText?: string
  /** For the Moving particle tab: its own title, legend and description, and more to draw. */
  title?: string
  legendItems?: LegendItem[]
  description?: string
  extraDraw?: (ctx: CanvasRenderingContext2D, f: Frame) => void
  extraOverlay?: (f: Frame) => ReactNode
}

export function EnergyGraph(props: EnergyGraphProps) {
  const { palette: p, shape, solution, stale, range, energy, level, pointer, count: n, drawing } = props
  const mix = props.mix ?? null
  const E = solution.energies
  const sel = !mix && level < n ? E[level] : null
  const inMix = (i: number) => (mix ? (mix.shares[i] ?? 0) > 0 : i === level)
  const [openGroup, setOpenGroup] = useState<number[] | null>(null)
  const frameFor = (w: number, h: number) => makeFrame(w, h, range, energy, props.xAxis ? AXIS_BOTTOM : NO_AXIS_BOTTOM)

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (!p) return
    const f = frameFor(w, h)
    // Where the particle could not be, classically, at the selected energy.
    if (sel !== null && !stale) for (const [a, b] of forbidden(shape, range, sel)) band(ctx, f, a, b, p.muted, 0.07)
    walls(ctx, f, shape, p)
    axes(ctx, f, p, { y: 'Energy (eV)', x: props.xAxis ? props.xTitle : undefined, xNumbers: props.xAxis })
    const alpha = stale ? 0.3 : 1
    // Between hard walls, the levels stop at the walls.
    const from = shape.walls ? Math.max(f.x0, shape.region[0]) : f.x0
    const to = shape.walls || shape.radial ? Math.min(f.x1, shape.region[1]) : f.x1
    const most = mix ? Math.max(...Array.from(mix.shares.subarray(0, n)), 1e-12) : 1
    for (let i = 0; i < n; i++) {
      if (E[i] < energy[0] || E[i] > energy[1]) continue
      const share = mix ? (mix.shares[i] ?? 0) : i === level ? 1 : 0
      // Levels in a mix light up, brighter for a larger share.
      const lit = share > 0 ? (mix ? 0.3 + 0.7 * (share / most) : 1) : 0
      hline(ctx, f, E[i], lit > 0 ? { color: p.density, width: 2, glow: true, alpha: lit * alpha } : { color: p.control, width: 1, alpha: 0.9 * alpha }, from, to)
    }
    // The average energy: a thin separate line (it stays still while playing).
    if (mix && mix.mean >= energy[0] && mix.mean <= energy[1]) hline(ctx, f, mix.mean, { color: p.text, width: 1, style: 'dashed', alpha: 0.85 * alpha }, from, to)
    // The potential: a solid, neutral light line.
    const { xs, vs } = sampleShape(shape, range, Math.max(200, Math.round(w)))
    curve(ctx, f, xs, vs, { color: p.text, width: 1.75 }, true)
    props.extraDraw?.(ctx, f)
    if (drawing && document.activeElement === ctx.canvas) {
      // The column the arrow keys shape.
      const x = columnX(drawing.cursor)
      pointerLine(ctx, f, x, p.text)
    }
    if (pointer !== null) pointerLine(ctx, f, pointer, p.text)
  }

  const legend: LegendItem[] = props.legendItems ?? [
    { label: shape.radial ? 'Potential V(r)' : 'Potential V(x)', color: '--text', width: 1.75 },
    { label: 'Energy levels', color: '--control', width: 1 },
    ...(mix
      ? [
          { label: 'Levels in the mix', color: '--q1', width: 2, glow: true } as LegendItem,
          { label: 'Average energy ⟨E⟩', color: '--text', width: 1, style: 'dashed' } as LegendItem,
        ]
      : [
          { label: 'Selected level', color: '--q1', width: 2, glow: true } as LegendItem,
          { label: 'Classically forbidden', color: '--muted', area: true } as LegendItem,
        ]),
  ]
  if (!props.legendItems && shape.walls && !shape.radial) legend.push({ label: 'Beyond the wall', color: '--line', hatched: true })

  const readout = pointer !== null && pointer >= shape.region[0] && pointer <= shape.region[1] ? `V = ${signed(vAt(shape, pointer), 2)} eV` : null
  const drawingHere = drawing !== null

  return (
    <section className="wf-graph wf-graph--energy" aria-label={props.title ?? 'Potential and energy levels'}>
      <header className="wf-graph__head">
        <h2 className="wf-graph__title">{props.title ?? 'Potential and energy levels'}</h2>
        <Legend items={legend} label="Lines in the energy graph" />
      </header>
      <PlotCanvas
        className={drawingHere ? `wf-plot--draw wf-plot--${drawing.tool}` : undefined}
        label={drawingHere ? 'Drawing area: drag to draw the potential' : (props.title ?? 'Potential and energy levels')}
        description={
          props.description ??
          (n > 0
            ? mix
              ? `${n} bound level${n === 1 ? '' : 's'}. In the mix: ${Array.from({ length: n }, (_, i) => i)
                  .filter(inMix)
                  .map(levelName)
                  .join(', ')}. Average energy ${signed(mix.mean, 3)} eV. `
              : `${n} bound level${n === 1 ? '' : 's'}. Selected: ${levelName(level)} at ${signed(E[level] ?? 0, 3)} eV. `
            : `${props.emptyText ?? 'No bound states'}. `) +
          (drawingHere
            ? 'Left and right arrows move along the drawing, up and down arrows raise and lower it there. Page up and page down choose a level.'
            : mix
              ? 'Click a level, or its label, to add it to the mix or take it out.'
              : 'Use the up and down arrow keys to choose a level.')
        }
        draw={draw}
        focusable
        onKeyDown={props.onKeyDown}
        onDown={({ px, py, width, height }) => {
          const f = frameFor(width, height)
          if (drawingHere) {
            if (px < f.left || px > f.right) return false
            props.onStroke(f.xAt(px), f.yAt(py), 'start')
            return true
          }
          // A level is easy to hit: anywhere within HIT pixels of its line.
          let best = -1
          let dist = HIT
          for (let i = 0; i < n; i++) {
            const d = Math.abs(f.py(E[i]) - py)
            if (d < dist) {
              dist = d
              best = i
            }
          }
          if (best >= 0) props.onPickLevel(best)
          return false
        }}
        onMove={({ px, py, width, height }, dragging) => {
          const f = frameFor(width, height)
          if (dragging && drawingHere) props.onStroke(f.xAt(px), f.yAt(py), 'move')
          props.onPointer(px < f.left || px > f.right ? null : f.xAt(px))
        }}
        onUp={({ px, py, width, height }) => {
          const f = frameFor(width, height)
          if (drawingHere) props.onStroke(f.xAt(px), f.yAt(py), 'end')
        }}
        onLeave={() => props.onPointer(null)}
        overlay={(w, h) => {
          const f = frameFor(w, h)
          return (
            <>
              {mix && mix.mean >= energy[0] && mix.mean <= energy[1] && (
                <span className="wf-mean-label reading" style={{ top: f.py(mix.mean), left: f.left + 6 }} aria-hidden="true">
                  ⟨E⟩
                </span>
              )}
              <LevelLabels
                f={f}
                energies={E}
                count={n}
                level={level}
                inMix={inMix}
                stale={stale}
                energy={energy}
                avoid={props.handles.map((h) => [Math.min(f.right, Math.max(f.left, f.px(h.x))), Math.min(f.bottom, Math.max(f.top, f.py(h.y)))])}
                open={openGroup}
                onOpen={setOpenGroup}
                onPick={(i) => {
                  setOpenGroup(null)
                  props.onPickLevel(i)
                }}
              />
              {props.handles.map((h) => (
                <HandleButton
                  key={h.id}
                  f={f}
                  handle={h}
                  spec={props.specFor(h.id)}
                  value={props.valueOf(h.id)}
                  onHandle={props.onHandle}
                  onStep={props.onHandleStep}
                />
              ))}
              {props.extraOverlay?.(f)}
              {n === 0 && !stale && !drawingHere && props.emptyText !== '' && <p className="wf-graph__empty">{props.emptyText ?? 'No bound states'}</p>}
              {drawingHere && drawing.empty && <p className="wf-graph__hint">Drag to draw</p>}
              {readout && <Readout f={f} x={pointer!} text={readout} />}
            </>
          )
        }}
      />
    </section>
  )
}

/** The energy labels: one per level, or one combined label for levels too close to label apart. */
function LevelLabels(props: {
  f: Frame
  energies: Float64Array
  count: number
  level: number
  /** Whether a level is selected, or in the mix. */
  inMix: (i: number) => boolean
  stale: boolean
  energy: [number, number]
  /** Handle positions (px) that labels move left of, so neither covers the other. */
  avoid: number[][]
  open: number[] | null
  onOpen: (g: number[] | null) => void
  onPick: (n: number) => void
}) {
  const { f, energies, count, level, inMix, stale, open, onOpen, onPick } = props
  const listRef = useRef<HTMLUListElement>(null)
  const narrow = f.width < NARROW
  // Close the list on Escape or a click elsewhere.
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"], button')?.focus()
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onOpen(null)
    const onDown = (e: globalThis.PointerEvent) => {
      if (!listRef.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.wf-level-label')) onOpen(null)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open, onOpen])

  // Only levels whose label fits inside the graph.
  const shown: number[] = []
  for (let i = 0; i < count; i++) {
    const y = f.py(energies[i])
    if (y >= f.top + 15 && y <= f.bottom) shown.push(i)
  }
  const groups = groupLevels(
    shown.map((i) => f.py(energies[i])),
    LABEL_GAP,
  ).map((g) => ({ levels: g.levels.map((k) => shown[k]), y: g.y }))
  const style = (y: number) => {
    // On a phone, in the right margin, against the screen's edge.
    if (narrow) return { top: y, right: 2 }
    // A label spans about 18 px above its line and 150 px left of the graph's edge.
    const near = props.avoid.filter(([X, Y]) => X > f.right - 160 && Y > y - 32 && Y < y + 14)
    const right = near.length ? f.width - Math.min(...near.map(([X]) => X)) + 18 : f.width - f.right + 6
    return { top: y, right }
  }
  const name = (i: number) => (narrow ? levelName(i) : `${levelName(i)}  ${signed(energies[i], 3)} eV`)
  return (
    <div className={`wf-levels ${stale ? 'wf-levels--stale' : ''}`}>
      {groups.map((g) => {
        const single = g.levels.length === 1
        const first = g.levels[0]
        const last = g.levels[g.levels.length - 1]
        const has = g.levels.some(inMix)
        // On a phone the margin is narrow: "E₁–₈" instead of "E₁–E₈".
        const text = single ? name(first) : `${levelName(first)}–${narrow ? levelName(last).slice(1) : levelName(last)}`
        const isOpen = open !== null && open[0] === first
        return (
          <div key={first} className="wf-level-label-wrap" style={style(g.y)}>
            <button
              type="button"
              tabIndex={-1}
              className={`wf-level-label reading ${has ? 'wf-level-label--selected' : ''}`}
              aria-label={single ? `${levelName(first)}, ${signed(energies[first], 3)} eV` : `Levels ${first + 1} to ${last + 1}`}
              aria-expanded={single ? undefined : isOpen}
              onClick={() => (single ? onPick(first) : onOpen(isOpen ? null : g.levels))}
            >
              {text}
              {!single && <span aria-hidden="true"> ▾</span>}
            </button>
            {isOpen && (
              <ul className="wf-level-list" ref={listRef} aria-label={`Levels ${first + 1} to ${last + 1}`}>
                {g.levels.map((i) => (
                  <li key={i}>
                    <button type="button" className={`wf-level-list__item reading ${inMix(i) ? 'wf-level-list__item--in' : ''}`} aria-current={i === level} onClick={() => onPick(i)}>
                      <span>{levelName(i)}</span>
                      <span>{signed(energies[i], 4)} eV</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** A draggable handle for one setting; arrow keys work too. */
function HandleButton(props: {
  f: Frame
  handle: Handle
  spec: SettingSpec
  value: number
  onHandle: (h: Handle, value: number, phase: 'start' | 'move' | 'end') => void
  onStep: (id: string, steps: number) => void
}) {
  const { f, handle, spec, value } = props
  const drag = useRef<Handle | null>(null)
  // Kept on the graph's edge when its point is off the graph, and never
  // removed during a drag (that would lose the pointer's release).
  const X = Math.min(f.right, Math.max(f.left, f.px(handle.x)))
  const Y = Math.min(f.bottom, Math.max(f.top, f.py(handle.y)))
  const toData = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
    return [f.xAt(e.clientX - r.left), f.yAt(e.clientY - r.top)] as const
  }
  const decimals = spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))
  return (
    <button
      type="button"
      className={`wf-handle wf-handle--${handle.axis}`}
      style={{ left: X, top: Y }}
      role="slider"
      aria-label={spec.label}
      aria-valuemin={spec.min}
      aria-valuemax={spec.max}
      aria-valuenow={Number(value.toFixed(decimals))}
      aria-valuetext={`${value.toFixed(decimals)} ${spec.unit}`.trim()}
      aria-orientation={handle.axis === 'x' ? 'horizontal' : 'vertical'}
      onPointerDown={(e) => {
        if (e.button !== 0 || passToNearer(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        e.currentTarget.focus({ preventScroll: true })
        drag.current = handle
        props.onHandle(handle, value, 'start')
      }}
      onPointerMove={(e) => {
        const h = drag.current
        if (!h) return
        const [x, y] = toData(e)
        props.onHandle(h, h.value(x, y), 'move')
      }}
      onPointerUp={(e) => {
        const h = drag.current
        if (!h) return
        drag.current = null
        const [x, y] = toData(e)
        props.onHandle(h, h.value(x, y), 'end')
      }}
      onPointerCancel={() => {
        const h = drag.current
        if (!h) return
        drag.current = null
        props.onHandle(h, value, 'end')
      }}
      onLostPointerCapture={() => {
        const h = drag.current
        if (!h) return
        drag.current = null
        props.onHandle(h, value, 'end')
      }}
      onKeyDown={(e) => {
        const big = e.shiftKey ? 10 : 1
        const up = handle.axis === 'x' ? ['ArrowRight', 'ArrowUp'] : ['ArrowUp', 'ArrowRight']
        const down = handle.axis === 'x' ? ['ArrowLeft', 'ArrowDown'] : ['ArrowDown', 'ArrowLeft']
        // Moving a handle down makes a well deeper: for depth-like settings the keys follow the picture.
        const sign = handleSign(handle)
        if (up.includes(e.key)) props.onStep(handle.id, sign * big)
        else if (down.includes(e.key)) props.onStep(handle.id, -sign * big)
        else if (e.key === 'PageUp') props.onStep(handle.id, sign * 10)
        else if (e.key === 'PageDown') props.onStep(handle.id, -sign * 10)
        else if (e.key === 'Home') props.onStep(handle.id, -Infinity)
        else if (e.key === 'End') props.onStep(handle.id, Infinity)
        else return
        e.preventDefault()
      }}
    >
      <span className="wf-handle__mark" aria-hidden="true" />
      <span className="wf-handle__name" aria-hidden="true">
        {spec.label}
      </span>
    </button>
  )
}

/** +1 when moving the handle up or right raises the setting, -1 when it lowers it. */
function handleSign(h: Handle): number {
  const a = h.axis === 'x' ? h.value(h.x + 1e-3, h.y) : h.value(h.x, h.y + 1e-3)
  const b = h.axis === 'x' ? h.value(h.x - 1e-3, h.y) : h.value(h.x, h.y - 1e-3)
  return a >= b ? 1 : -1
}

// ---------------------------------------------------------------- wave graphs

export type WaveMode = 'density' | 'wave'
export interface WaveParts {
  re: boolean
  im: boolean
  abs: boolean
  phase: boolean
}

export interface WaveGraphProps {
  palette: Palette | null
  mode: WaveMode
  parts: WaveParts
  shape: Shape
  solution: Solution
  count: number
  stale: boolean
  range: [number, number]
  /** Re and Im of Psi at the current time, on the solution's grid. */
  re: Float64Array
  im: Float64Array
  /** The largest |Psi| over all times (fixed vertical scale). */
  peak: number
  pointer: number | null
  onPointer: (x: number | null) => void
  xAxis: boolean
  xTitle: string
  /** Shown in place of the legend (the wavefunction's part switches). */
  head?: ReactNode
  /** The chosen region (density graph only). */
  region?: [number, number] | null
  onRegion?: (r: [number, number] | null, phase: 'move' | 'end') => void
  /** Measurement results (density graph only): bars on the same scale as |Ψ|². */
  bars?: Bars | null
  /** For the Moving particle tab: more to draw, under the curves and over the graph. */
  extraDraw?: (ctx: CanvasRenderingContext2D, f: Frame) => void
  extraOverlay?: (f: Frame) => ReactNode
  /** Said to screen readers along with the graph (the chances, for example). */
  extraDescription?: string
}

/** Measurement results as bars: `heights` per nm, in equal bins from `lo`. */
export interface Bars {
  heights: Float64Array
  lo: number
  width: number
  count: number
}

export function WaveGraph(props: WaveGraphProps) {
  const { palette: p, mode, parts, shape, solution, stale, range, re, im, peak, pointer, region } = props
  const x = solution.x
  const N = solution.points
  const density = mode === 'density'
  const top = density ? peak * peak * 1.12 || 1 : peak * 1.12 || 1
  const y: [number, number] = density ? [0, top] : [-top, top]
  const frameFor = (w: number, h: number) => makeFrame(w, h, range, y, props.xAxis ? AXIS_BOTTOM : NO_AXIS_BOTTOM)
  // Hydrogen: the chance per nm of distance from the nucleus, and u(r) = r R(r).
  const radial = shape.radial
  const title = density ? (radial ? 'Radial probability density' : 'Probability density') : radial ? 'Radial wavefunction u(r)' : 'Wavefunction'
  const yTitle = density ? (radial ? 'Radial probability density |u|² (1/nm)' : 'Probability density |Ψ|² (1/nm)') : radial ? 'Radial wavefunction u(r) (1/√nm)' : 'Wavefunction Ψ (1/√nm)'
  const dragFrom = useRef<number | null>(null)
  const empty = props.count === 0
  const bars = density ? (props.bars ?? null) : null

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (!p) return
    const f = frameFor(w, h)
    walls(ctx, f, shape, p)
    props.extraDraw?.(ctx, f)
    // On a phone the graph's own title already names it, so the axis gives the symbol and unit.
    const yShort = density ? (radial ? '|u|² (1/nm)' : '|Ψ|² (1/nm)') : radial ? 'u (1/√nm)' : 'Ψ (1/√nm)'
    axes(ctx, f, p, { y: f.width < NARROW ? yShort : yTitle, yShort, x: props.xAxis ? props.xTitle : undefined, xNumbers: props.xAxis }, !density)
    const alpha = stale ? 0.3 : 1
    if (!empty) {
      if (density) {
        // Measurement results, faint, behind the curve and on its scale.
        if (bars) drawBars(ctx, f, bars, p.text, 0.2 * alpha)
        const d = new Float64Array(N)
        for (let i = 0; i < N; i++) d[i] = re[i] * re[i] + im[i] * im[i]
        if (region) fillUnder(ctx, f, x, d, region, p.region, 0.3 * alpha)
        curve(ctx, f, x, d, { color: p.density, width: 2, glow: true, alpha })
      } else {
        const mag = new Float64Array(N)
        for (let i = 0; i < N; i++) mag[i] = Math.hypot(re[i], im[i])
        if (parts.phase) {
          // Phase colors the area under |Psi|.
          ctx.save()
          ctx.beginPath()
          ctx.rect(f.left, f.top, f.right - f.left, f.bottom - f.top)
          ctx.clip()
          ctx.globalAlpha = 0.55 * alpha
          const base = f.py(0)
          for (let i = 0; i < N - 1; i++) {
            if (mag[i] < 1e-9 && mag[i + 1] < 1e-9) continue
            const X0 = f.px(x[i])
            const X1 = f.px(x[i + 1])
            if (X1 < f.left || X0 > f.right) continue
            ctx.fillStyle = phaseColor(p, Math.atan2(im[i], re[i]))
            ctx.beginPath()
            ctx.moveTo(X0, base)
            ctx.lineTo(X0, f.py(mag[i]))
            ctx.lineTo(X1, f.py(mag[i + 1]))
            ctx.lineTo(X1, base)
            ctx.fill()
          }
          ctx.restore()
        }
        if (parts.abs || parts.phase) curve(ctx, f, x, mag, { color: p.abs, width: 2.5, style: 'dotted', glow: true, alpha })
        // Im over Re, so its dashes show where the two lines meet.
        if (parts.re) curve(ctx, f, x, re, { color: p.re, width: 2, glow: true, alpha })
        if (parts.im) curve(ctx, f, x, im, { color: p.im, width: 2, style: 'dashed', glow: true, alpha })
      }
    }
    if (pointer !== null) pointerLine(ctx, f, pointer, p.text)
  }

  const legend: LegendItem[] = density
    ? [
        { label: radial ? 'Radial probability density |u|²' : 'Probability density |Ψ|²', color: '--q1', glow: true },
        ...(bars ? [{ label: `Measurements (${bars.count.toLocaleString('en-US')})`, color: '--text', area: true, faint: true } as LegendItem] : []),
        ...(region ? [{ label: 'Chosen region', color: '--q4', area: true } as LegendItem] : []),
      ]
    : []

  let readout: string | null = null
  if (pointer !== null && !empty) {
    const i = Math.max(0, Math.min(N - 1, Math.round((pointer - x[0]) / solution.dx)))
    if (density) readout = `${radial ? '|u|²' : '|Ψ|²'} = ${(re[i] * re[i] + im[i] * im[i]).toFixed(3)} /nm`
    else {
      const bits: string[] = []
      if (parts.re) bits.push(`Re ${signed(re[i], 3)}`)
      if (parts.im) bits.push(`Im ${signed(im[i], 3)}`)
      if (parts.abs || parts.phase) bits.push(`|Ψ| ${Math.hypot(re[i], im[i]).toFixed(3)}`)
      if (parts.phase) bits.push(`phase ${signed((Math.atan2(im[i], re[i]) * 180) / Math.PI, 0)}°`)
      readout = bits.join('  ')
    }
    if (props.xAxis) readout = `${radial ? 'r' : 'x'} = ${signed(pointer, 3)} nm   ${readout}`
  }

  const canChoose = density && props.onRegion !== undefined && !empty
  return (
    <section className={`wf-graph wf-graph--${mode}`} aria-label={title}>
      <header className="wf-graph__head">
        <h2 className="wf-graph__title">{title}</h2>
        {props.head ?? <Legend items={legend} label={`Lines in the ${title.toLowerCase()} graph`} />}
        {!density && parts.phase && <PhaseKey />}
      </header>
      <PlotCanvas
        className={canChoose ? 'wf-plot--region' : undefined}
        label={title}
        description={[props.extraDescription, canChoose ? 'Drag across the graph to choose a region and see the probability of finding the particle there.' : undefined].filter(Boolean).join(' ') || undefined}
        draw={draw}
        onDown={({ px, width, height }) => {
          if (!canChoose) return false
          const f = frameFor(width, height)
          if (px < f.left || px > f.right) return false
          dragFrom.current = f.xAt(px)
          return true
        }}
        onMove={({ px, width, height }, dragging) => {
          const f = frameFor(width, height)
          const xx = Math.min(f.x1, Math.max(f.x0, f.xAt(px)))
          if (dragging && dragFrom.current !== null && Math.abs(f.px(xx) - f.px(dragFrom.current)) > 3) {
            props.onRegion?.([Math.min(dragFrom.current, xx), Math.max(dragFrom.current, xx)], 'move')
          }
          props.onPointer(px < f.left || px > f.right ? null : f.xAt(px))
        }}
        onUp={({ px, width, height }) => {
          const f = frameFor(width, height)
          const from = dragFrom.current
          dragFrom.current = null
          if (from === null) return
          const xx = Math.min(f.x1, Math.max(f.x0, f.xAt(px)))
          if (Math.abs(f.px(xx) - f.px(from)) > 3) props.onRegion?.([Math.min(from, xx), Math.max(from, xx)], 'end')
        }}
        onLeave={() => props.onPointer(null)}
        overlay={(w, h) => {
          const f = frameFor(w, h)
          return (
            <>
              {props.extraOverlay?.(f)}
              {canChoose && region && <RegionEdges f={f} region={region} onRegion={props.onRegion!} />}
              {readout && <Readout f={f} x={pointer!} text={readout} />}
            </>
          )
        }}
      />
    </section>
  )
}

/** Measurement results as bars from the axis, clipped to the plot. */
function drawBars(ctx: CanvasRenderingContext2D, f: Frame, bars: Bars, color: string, alpha: number) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(f.left, f.top, f.right - f.left, f.bottom - f.top)
  ctx.clip()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  const base = f.py(0)
  for (let b = 0; b < bars.heights.length; b++) {
    if (bars.heights[b] <= 0) continue
    const X0 = f.px(bars.lo + b * bars.width)
    const X1 = f.px(bars.lo + (b + 1) * bars.width)
    const Y = Math.max(f.top, f.py(bars.heights[b]))
    // A hairline gap between bars keeps them readable as separate counts.
    ctx.fillRect(X0 + 0.5, Y, Math.max(1, X1 - X0 - 1), base - Y)
  }
  ctx.restore()
}

/** Fills the area under a curve between two positions (the chosen region). */
function fillUnder(ctx: CanvasRenderingContext2D, f: Frame, xs: ArrayLike<number>, ys: ArrayLike<number>, [a, b]: [number, number], color: string, alpha: number) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(Math.max(f.px(a), f.left), f.top, Math.min(f.px(b), f.right) - Math.max(f.px(a), f.left), f.bottom - f.top)
  ctx.clip()
  ctx.beginPath()
  ctx.moveTo(f.px(xs[0]), f.py(0))
  for (let i = 0; i < xs.length; i++) ctx.lineTo(f.px(xs[i]), f.py(ys[i]))
  ctx.lineTo(f.px(xs[xs.length - 1]), f.py(0))
  ctx.closePath()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.fill()
  // Its edges.
  ctx.globalAlpha = 0.9
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  for (const e of [a, b]) {
    const X = Math.round(f.px(e)) + 0.5
    ctx.beginPath()
    ctx.moveTo(X, f.top)
    ctx.lineTo(X, f.bottom)
    ctx.stroke()
  }
  ctx.restore()
}

/** The region's two edges, draggable, and movable with the arrow keys. */
function RegionEdges({ f, region, onRegion }: { f: Frame; region: [number, number]; onRegion: (r: [number, number] | null, phase: 'move' | 'end') => void }) {
  const drag = useRef<number | null>(null)
  const step = (f.x1 - f.x0) / 200
  const set = (edge: number, value: number, phase: 'move' | 'end') => {
    const v = Math.min(f.x1, Math.max(f.x0, value))
    const next: [number, number] = edge === 0 ? [v, region[1]] : [region[0], v]
    onRegion([Math.min(next[0], next[1]), Math.max(next[0], next[1])], phase)
  }
  return (
    <>
      {[0, 1].map((edge) => (
        <button
          key={edge}
          type="button"
          className="wf-region-edge"
          style={{ left: f.px(region[edge]), top: f.top, height: f.bottom - f.top }}
          role="slider"
          aria-label={edge === 0 ? 'Region, left edge' : 'Region, right edge'}
          aria-valuemin={Number(f.x0.toFixed(3))}
          aria-valuemax={Number(f.x1.toFixed(3))}
          aria-valuenow={Number(region[edge].toFixed(3))}
          aria-valuetext={`${signed(region[edge], 3)} nm`}
          onPointerDown={(e) => {
            if (passToNearer(e)) return
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.setPointerCapture?.(e.pointerId)
            drag.current = edge
          }}
          onPointerMove={(e) => {
            if (drag.current === null) return
            const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
            set(edge, f.xAt(e.clientX - r.left), 'move')
          }}
          onPointerUp={() => {
            drag.current = null
            onRegion(region, 'end')
          }}
          onKeyDown={(e) => {
            const big = e.shiftKey ? 10 : 1
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(edge, region[edge] + step * big, 'end')
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') set(edge, region[edge] - step * big, 'end')
            else return
            e.preventDefault()
          }}
        >
          <span className="wf-region-edge__grip" aria-hidden="true" />
        </button>
      ))}
    </>
  )
}

/** The round color key for the phase, with its angles marked. */
export function PhaseKey() {
  return (
    <figure className="wf-phase-key" aria-label="Phase key: a color wheel with 0° at the right, 90° at the top, 180° at the left and 270° at the bottom">
      <span className="wf-phase-key__dial" aria-hidden="true">
        <span className="wf-phase-key__wheel wf-phase-key__wheel--large" />
        <span className="wf-phase-key__angle wf-phase-key__angle--0">0°</span>
        <span className="wf-phase-key__angle wf-phase-key__angle--90">90°</span>
        <span className="wf-phase-key__angle wf-phase-key__angle--180">180°</span>
        <span className="wf-phase-key__angle wf-phase-key__angle--270">270°</span>
      </span>
      <figcaption className="wf-phase-key__caption">Phase of Ψ</figcaption>
    </figure>
  )
}

