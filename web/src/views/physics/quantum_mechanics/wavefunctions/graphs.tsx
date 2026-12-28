import type { KeyboardEvent, ReactNode } from 'react'
import type { Shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { axes, band, curve, type Frame, hatch, hline, makeFrame, type Palette, phaseColor, pointerLine, wall } from './draw'
import { Legend, type LegendItem } from './Legend'
import { PlotCanvas } from './PlotCanvas'
import { signed, type Solution } from './solution'

const SUB = '₀₁₂₃₄₅₆₇₈₉'
/** "E₁₂": level numbers as subscripts. */
export function levelName(n: number): string {
  return `E${String(n + 1).replace(/\d/g, (d) => SUB[Number(d)])}`
}

/** Bottom padding: room for numbers and the title under the graph that carries the x axis. */
const AXIS_BOTTOM = 46
const NO_AXIS_BOTTOM = 8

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

/** Horizontal x ranges where V is above E (classically forbidden at that energy). */
function forbidden(shape: Shape, range: [number, number], E: number, n = 600): [number, number][] {
  const out: [number, number][] = []
  let start: number | null = null
  const step = (range[1] - range[0]) / n
  for (let i = 0; i <= n; i++) {
    const x = range[0] + step * i
    const inRegion = x >= shape.region[0] && x <= shape.region[1]
    const above = inRegion && shape.V(shape.radial ? Math.max(x, 1e-9) : x) > E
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
  if (!shape.walls) return
  hatch(ctx, f, f.x0, shape.region[0], p.line)
  hatch(ctx, f, shape.region[1], f.x1, p.line)
  wall(ctx, f, shape.region[0], p.text)
  wall(ctx, f, shape.region[1], p.text)
}

export interface EnergyGraphProps {
  palette: Palette | null
  shape: Shape
  solution: Solution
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
}

export function EnergyGraph(props: EnergyGraphProps) {
  const { palette: p, shape, solution, stale, range, energy, level, pointer } = props
  const n = solution.bound
  const E = solution.energies
  const shown: number[] = []
  for (let i = 0; i < n; i++) if (E[i] >= energy[0] && E[i] <= energy[1]) shown.push(i)
  const sel = level < n ? E[level] : null

  const frameFor = (w: number, h: number) => makeFrame(w, h, range, energy, props.xAxis ? AXIS_BOTTOM : NO_AXIS_BOTTOM)

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (!p) return
    const f = frameFor(w, h)
    // Where the particle could not be, classically, at the selected energy.
    if (sel !== null && !stale) for (const [a, b] of forbidden(shape, range, sel)) band(ctx, f, a, b, p.muted, 0.07)
    walls(ctx, f, shape, p)
    axes(ctx, f, p, { y: 'Energy (eV)', x: props.xAxis ? props.xTitle : undefined, xNumbers: props.xAxis })
    const alpha = stale ? 0.3 : 1
    // Energy labels at the right, where there is room.
    ctx.font = `13px ${p.mono}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    let lastY = Infinity
    for (const i of shown) {
      const isSel = i === level
      hline(ctx, f, E[i], isSel ? { color: p.density, width: 2, glow: true, alpha } : { color: p.control, width: 1, alpha: 0.9 * alpha })
    }
    const labelled = [...shown].sort((a, b) => (a === level ? -1 : b === level ? 1 : a - b))
    const used: number[] = []
    for (const i of labelled) {
      const Y = f.py(E[i])
      if (used.some((u) => Math.abs(u - Y) < 15)) continue
      used.push(Y)
      const text = `${levelName(i)}  ${signed(E[i], 3)} eV`
      const tw = ctx.measureText(text).width
      // A dark backing, so the potential and other lines never run through the label.
      ctx.globalAlpha = 0.85
      ctx.fillStyle = p.bg
      ctx.fillRect(f.right - 10 - tw, Y - 18, tw + 8, 15)
      ctx.globalAlpha = alpha
      ctx.fillStyle = i === level ? p.density : p.muted
      ctx.fillText(text, f.right - 6, Y - 3)
      lastY = Math.min(lastY, Y)
    }
    ctx.globalAlpha = 1
    // The potential: a solid, neutral light line.
    const { xs, vs } = sampleShape(shape, range, Math.max(200, Math.round(w)))
    curve(ctx, f, xs, vs, { color: p.text, width: 1.75 }, true)
    if (pointer !== null) pointerLine(ctx, f, pointer, p.text)
  }

  const legend: LegendItem[] = [
    { label: 'Potential V(x)', color: '--text', width: 1.75 },
    { label: 'Energy levels', color: '--control', width: 1 },
    { label: 'Selected level', color: '--q1', width: 2, glow: true },
    { label: 'Classically forbidden', color: '--muted', area: true },
  ]
  if (shape.walls) legend.push({ label: 'Beyond the wall', color: '--line', hatched: true })

  const readout =
    pointer !== null && pointer >= shape.region[0] && pointer <= shape.region[1]
      ? `V = ${signed(shape.V(shape.radial ? Math.max(pointer, 1e-9) : pointer), 2)} eV`
      : null

  return (
    <section className="wf-graph wf-graph--energy" aria-label="Potential and energy levels">
      <header className="wf-graph__head">
        <h2 className="wf-graph__title">Potential and energy levels</h2>
        <Legend items={legend} label="Lines in the energy graph" />
      </header>
      <PlotCanvas
        label="Potential and energy levels"
        description={
          n > 0
            ? `${n} bound level${n === 1 ? '' : 's'}. Selected: ${levelName(level)} at ${signed(E[level] ?? 0, 3)} eV. Use the up and down arrow keys to choose a level.`
            : 'No bound states.'
        }
        draw={draw}
        focusable
        onKeyDown={props.onKeyDown}
        onPointer={(px, _py, w) => {
          if (px === null) return props.onPointer(null)
          const f = frameFor(w, 100)
          props.onPointer(px < f.left || px > f.right ? null : f.xAt(px))
        }}
        onPick={(_px, py, w, h) => {
          // A level is easy to hit: anywhere within 10 pixels of its line.
          const f = frameFor(w, h)
          let best = -1
          let dist = 10
          for (const i of shown) {
            const d = Math.abs(f.py(E[i]) - py)
            if (d < dist) {
              dist = d
              best = i
            }
          }
          if (best >= 0) props.onPickLevel(best)
        }}
      >
        {n === 0 && !stale && <p className="wf-graph__empty">No bound states</p>}
        {readout && <Readout x={pointer!} range={range} text={readout} />}
      </PlotCanvas>
    </section>
  )
}

function Readout({ x, range, text }: { x: number; range: [number, number]; text: string }) {
  // Placed beside the pointer line, on whichever side has more room.
  const share = (x - range[0]) / (range[1] - range[0])
  const style = share < 0.6 ? { left: `calc(76px + (100% - 92px) * ${share} + 10px)` } : { right: `calc(16px + (100% - 92px) * ${1 - share} + 10px)` }
  return (
    <p className="wf-readout reading" style={style}>
      {text}
    </p>
  )
}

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
}

export function WaveGraph(props: WaveGraphProps) {
  const { palette: p, mode, parts, shape, solution, stale, range, re, im, peak, pointer } = props
  const x = solution.x
  const N = solution.points
  const density = mode === 'density'
  const y: [number, number] = density ? [0, peak * peak * 1.12 || 1] : [-(peak * 1.12 || 1), peak * 1.12 || 1]
  const frameFor = (w: number, h: number) => makeFrame(w, h, range, y, props.xAxis ? AXIS_BOTTOM : NO_AXIS_BOTTOM)
  const title = density ? 'Probability density' : 'Wavefunction'
  const yTitle = density ? 'Probability density |Ψ|² (1/nm)' : 'Wavefunction Ψ (1/√nm)'

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (!p) return
    const f = frameFor(w, h)
    walls(ctx, f, shape, p)
    axes(ctx, f, p, { y: yTitle, x: props.xAxis ? props.xTitle : undefined, xNumbers: props.xAxis }, !density)
    const alpha = stale ? 0.3 : 1
    if (solution.bound === 0) return
    if (density) {
      const d = new Float64Array(N)
      for (let i = 0; i < N; i++) d[i] = re[i] * re[i] + im[i] * im[i]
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
      if (parts.abs || parts.phase) curve(ctx, f, x, mag, { color: p.abs, width: 2, style: 'dotted', glow: true, alpha })
      if (parts.im) curve(ctx, f, x, im, { color: p.im, width: 2, style: 'dashed', glow: true, alpha })
      if (parts.re) curve(ctx, f, x, re, { color: p.re, width: 2, glow: true, alpha })
    }
    if (pointer !== null) pointerLine(ctx, f, pointer, p.text)
  }

  const legend: LegendItem[] = density
    ? [{ label: 'Probability density |Ψ|²', color: '--q1', glow: true }]
    : [
        ...(parts.re ? [{ label: 'Real part Re Ψ', color: '--q2', glow: true } as LegendItem] : []),
        ...(parts.im ? [{ label: 'Imaginary part Im Ψ', color: '--q3', style: 'dashed', glow: true } as LegendItem] : []),
        ...(parts.abs || parts.phase ? [{ label: 'Magnitude |Ψ|', color: '--q5', style: 'dotted', glow: true } as LegendItem] : []),
      ]

  let readout: string | null = null
  if (pointer !== null && solution.bound > 0) {
    const i = Math.max(0, Math.min(N - 1, Math.round((pointer - x[0]) / solution.dx)))
    if (density) readout = `|Ψ|² = ${(re[i] * re[i] + im[i] * im[i]).toFixed(3)} /nm`
    else {
      const bits: string[] = []
      if (parts.re) bits.push(`Re ${signed(re[i], 3)}`)
      if (parts.im) bits.push(`Im ${signed(im[i], 3)}`)
      if (parts.abs || parts.phase) bits.push(`|Ψ| ${Math.hypot(re[i], im[i]).toFixed(3)}`)
      if (parts.phase) bits.push(`phase ${signed((Math.atan2(im[i], re[i]) * 180) / Math.PI, 0)}°`)
      readout = bits.join('  ')
    }
    if (props.xAxis) readout = `x = ${signed(pointer, 3)} nm   ${readout}`
  }

  return (
    <section className={`wf-graph wf-graph--${mode}`} aria-label={title}>
      <header className="wf-graph__head">
        <h2 className="wf-graph__title">{title}</h2>
        {props.head ?? <Legend items={legend} label={`Lines in the ${title.toLowerCase()} graph`} />}
        {!density && parts.phase && <PhaseKey />}
      </header>
      <PlotCanvas
        label={title}
        draw={draw}
        onPointer={(px, _py, w) => {
          if (px === null) return props.onPointer(null)
          const f = frameFor(w, 100)
          props.onPointer(px < f.left || px > f.right ? null : f.xAt(px))
        }}
      >
        {readout && <Readout x={pointer!} range={range} text={readout} />}
      </PlotCanvas>
    </section>
  )
}

/** The round color key for the phase. */
function PhaseKey() {
  // Built from the same four colors as phaseColor, as a conic gradient.
  return (
    <span className="wf-phase-key">
      <span className="wf-phase-key__wheel" aria-hidden="true" />
      <span>Phase: 0° · 90° · 180° · 270°</span>
    </span>
  )
}
