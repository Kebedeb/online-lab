/**
 * Canvas drawing for the lab's graphs. Colors come from tokens.css (read once
 * from the page), never written here.
 */
import { tickLabel, ticks } from './solution'

export interface Palette {
  bg: string
  panel: string
  line: string
  control: string
  text: string
  muted: string
  density: string // |Psi|^2, amber
  re: string // Re Psi, cyan
  im: string // Im Psi, coral
  region: string // a selected region, green
  abs: string // |Psi|, violet
  mono: string
  sans: string
}

export function readPalette(el: Element = document.documentElement): Palette {
  const css = getComputedStyle(el)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    bg: v('--bg'),
    panel: v('--panel'),
    line: v('--line'),
    control: v('--control'),
    text: v('--text'),
    muted: v('--muted'),
    density: v('--q1'),
    re: v('--q2'),
    im: v('--q3'),
    region: v('--q4'),
    abs: v('--q5'),
    mono: v('--font-mono'),
    sans: v('--font-sans'),
  }
}

/** Line styles, the same in the graphs and in their legends. */
export type LineStyle = 'solid' | 'dashed' | 'dotted'
export const DASH: Record<LineStyle, number[]> = { solid: [], dashed: [8, 6], dotted: [0.5, 6] }

/** Where the plot area sits in its canvas, and the mapping from data to pixels. */
export interface Frame {
  width: number
  height: number
  left: number
  right: number
  top: number
  bottom: number
  x0: number
  x1: number
  y0: number
  y1: number
  px: (x: number) => number
  py: (y: number) => number
  /** Pixel back to data. */
  xAt: (px: number) => number
  yAt: (py: number) => number
}

/**
 * The space for the y-axis numbers and title, and on the right: the same in
 * every graph of one screen, so their x axes line up. Narrow screens (phones)
 * get a smaller gutter on the left and room on the right for short level
 * names, so labels never cover the graph.
 */
export const NARROW = 560
export function pads(width: number): { left: number; right: number } {
  return width < NARROW ? { left: 50, right: 46 } : { left: 76, right: 16 }
}

export function makeFrame(width: number, height: number, x: [number, number], y: [number, number], padBottom: number, padTop = 8): Frame {
  const { left, right: padRight } = pads(width)
  const right = width - padRight
  const top = padTop
  const bottom = height - padBottom
  const [x0, x1] = x
  const [y0, y1] = y
  const sx = (right - left) / (x1 - x0)
  const sy = (bottom - top) / (y1 - y0)
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    x0,
    x1,
    y0,
    y1,
    px: (v) => left + (v - x0) * sx,
    py: (v) => bottom - (v - y0) * sy,
    xAt: (p) => x0 + (p - left) / sx,
    yAt: (p) => y0 + (bottom - p) / sy,
  }
}

/** Sizes the canvas for the screen's pixel density; returns a context in CSS pixels. */
export function prepare(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const ratio = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(canvas.clientWidth * ratio))
  const h = Math.max(1, Math.round(canvas.clientHeight * ratio))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)
  return ctx
}

/** Traces y(x) as a path within the frame, breaking at gaps (non-finite values). */
function trace(ctx: CanvasRenderingContext2D, f: Frame, xs: ArrayLike<number>, ys: ArrayLike<number>, clampY: boolean) {
  ctx.beginPath()
  let open = false
  const far = (f.y1 - f.y0) * 4
  for (let i = 0; i < xs.length; i++) {
    let y = ys[i]
    const x = xs[i]
    if (!Number.isFinite(y) || x < f.x0 - (f.x1 - f.x0) || x > f.x1 + (f.x1 - f.x0)) {
      if (clampY && y === -Infinity) y = f.y0 - far
      else if (clampY && y === Infinity) y = f.y1 + far
      else {
        open = false
        continue
      }
    }
    if (clampY) y = Math.max(f.y0 - far, Math.min(f.y1 + far, y))
    const X = f.px(x)
    const Y = f.py(y)
    if (open) ctx.lineTo(X, Y)
    else ctx.moveTo(X, Y)
    open = true
  }
}

export interface CurveStyle {
  color: string
  width?: number
  style?: LineStyle
  /** A soft glow under the line, as for the beams in the Stern–Gerlach lab. */
  glow?: boolean
  alpha?: number
}

/** A curve: an optional soft glow, then a crisp line on top. Clipped to the plot area. */
export function curve(ctx: CanvasRenderingContext2D, f: Frame, xs: ArrayLike<number>, ys: ArrayLike<number>, s: CurveStyle, clampY = false) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(f.left, f.top - 1, f.right - f.left, f.bottom - f.top + 2)
  ctx.clip()
  ctx.lineJoin = 'round'
  ctx.lineCap = s.style === 'dotted' ? 'round' : 'butt'
  trace(ctx, f, xs, ys, clampY)
  const style = s.style ?? 'solid'
  const width = s.width ?? 2
  const alpha = s.alpha ?? 1
  // The glow follows the dashes and dots, so the line styles stay easy to tell apart.
  ctx.setLineDash(DASH[style])
  if (s.glow) {
    ctx.strokeStyle = s.color
    if (style === 'solid') {
      ctx.globalAlpha = 0.16 * alpha
      ctx.lineWidth = width + 7
      ctx.stroke()
    }
    ctx.globalAlpha = (style === 'solid' ? 0.22 : 0.3) * alpha
    ctx.lineWidth = width + (style === 'dotted' ? 2.5 : 3.5)
    ctx.stroke()
  }
  ctx.globalAlpha = alpha
  ctx.strokeStyle = s.color
  ctx.lineWidth = width
  ctx.stroke()
  ctx.restore()
}

/** A horizontal line across the plot (energy levels). */
export function hline(ctx: CanvasRenderingContext2D, f: Frame, y: number, s: CurveStyle, from = f.x0, to = f.x1) {
  curve(ctx, f, [from, to], [y, y], s)
}

/** Fills between x ranges from the bottom to the top of the plot, e.g. where the particle cannot be. */
export function band(ctx: CanvasRenderingContext2D, f: Frame, from: number, to: number, color: string, alpha: number) {
  const a = Math.max(f.px(from), f.left)
  const b = Math.min(f.px(to), f.right)
  if (b <= a) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.fillRect(a, f.top, b - a, f.bottom - f.top)
  ctx.restore()
}

/** Diagonal hatching over an x range: a hard wall's far side, which the particle can never reach. */
export function hatch(ctx: CanvasRenderingContext2D, f: Frame, from: number, to: number, color: string) {
  const a = Math.max(f.px(from), f.left)
  const b = Math.min(f.px(to), f.right)
  if (b <= a) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(a, f.top, b - a, f.bottom - f.top)
  ctx.clip()
  ctx.globalAlpha = 0.5
  ctx.fillStyle = color
  ctx.fillRect(a, f.top, b - a, f.bottom - f.top)
  ctx.globalAlpha = 1
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  const h = f.bottom - f.top
  for (let x = a - h; x < b + h; x += 9) {
    ctx.moveTo(x, f.bottom)
    ctx.lineTo(x + h, f.top)
  }
  ctx.stroke()
  ctx.restore()
}

/** A vertical wall from the bottom of the plot to its top. */
export function wall(ctx: CanvasRenderingContext2D, f: Frame, x: number, color: string, alpha = 1) {
  const X = Math.round(f.px(x)) + 0.5
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(X, f.bottom)
  ctx.lineTo(X, f.top)
  ctx.stroke()
  ctx.restore()
}

export interface AxisText {
  /** The y-axis title, written upright along the left edge. */
  y: string
  /** A shorter y title (symbol and unit) for graphs too short for `y`, even on two lines. */
  yShort?: string
  /** The x-axis title; omitted for a graph whose x axis is shown by the one below it. */
  x?: string
  /** Draw x numbers under this graph. */
  xNumbers: boolean
}

/** Large, quiet axes: a frame, round numbers and full titles. */
export function axes(ctx: CanvasRenderingContext2D, f: Frame, p: Palette, text: AxisText, zeroLine = false) {
  ctx.save()
  ctx.strokeStyle = p.line
  ctx.lineWidth = 1
  ctx.strokeRect(f.left + 0.5, f.top + 0.5, f.right - f.left - 1, f.bottom - f.top - 1)
  const narrow = f.width < NARROW
  ctx.font = `${narrow ? 12 : 13}px ${p.mono}`
  ctx.fillStyle = p.muted
  // y numbers
  const yt = ticks(f.y0, f.y1, Math.max(2, Math.round((f.bottom - f.top) / 55)))
  const ystep = yt.length > 1 ? yt[1] - yt[0] : 1
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (const v of yt) {
    const Y = Math.round(f.py(v)) + 0.5
    if (Y < f.top + 6 || Y > f.bottom + 0.5) continue
    ctx.fillText(tickLabel(v, ystep), f.left - 8, Y)
    ctx.beginPath()
    ctx.moveTo(f.left, Y)
    ctx.lineTo(f.left + 5, Y)
    ctx.stroke()
  }
  if (zeroLine && f.y0 < 0 && f.y1 > 0) {
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    const Y = Math.round(f.py(0)) + 0.5
    ctx.moveTo(f.left, Y)
    ctx.lineTo(f.right, Y)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  // x numbers
  if (text.xNumbers) {
    const xt = ticks(f.x0, f.x1, Math.max(2, Math.round((f.right - f.left) / 90)))
    const xstep = xt.length > 1 ? xt[1] - xt[0] : 1
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const v of xt) {
      const X = Math.round(f.px(v)) + 0.5
      if (X < f.left + 10 || X > f.right - 10) continue
      ctx.fillText(tickLabel(v, xstep), X, f.bottom + 6)
      ctx.beginPath()
      ctx.moveTo(X, f.bottom)
      ctx.lineTo(X, f.bottom - 5)
      ctx.stroke()
    }
  }
  // titles
  ctx.font = `${narrow ? 13 : 14}px ${p.sans}`
  ctx.fillStyle = p.muted
  if (text.x) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillText(text.x, (f.left + f.right) / 2, f.height - 2)
  }
  // The y title runs up the left edge. When it does not fit, it wraps onto a
  // second line rather than being squeezed.
  const room = f.bottom - f.top
  const fit = (t: string) => (ctx.measureText(t).width <= room ? [t] : wrap(t))
  const fits = (ls: string[]) => ls.every((l) => ctx.measureText(l).width <= room)
  let lines = fit(text.y)
  if (!fits(lines) && text.yShort) lines = fit(text.yShort)
  ctx.translate(narrow ? 11 : 13, (f.top + f.bottom) / 2)
  ctx.rotate(-Math.PI / 2)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * 15, room))
  ctx.restore()
}

/** Splits an axis title into two lines: before its unit in brackets, or at the middle space. */
function wrap(title: string): string[] {
  const bracket = title.lastIndexOf(' (')
  if (bracket > 0) return [title.slice(0, bracket), title.slice(bracket + 1)]
  const spaces = [...title.matchAll(/ /g)].map((m) => m.index)
  if (spaces.length === 0) return [title]
  const mid = spaces.reduce((a, b) => (Math.abs(b - title.length / 2) < Math.abs(a - title.length / 2) ? b : a))
  return [title.slice(0, mid), title.slice(mid + 1)]
}

/** The pointer line through a graph. */
export function pointerLine(ctx: CanvasRenderingContext2D, f: Frame, x: number, color: string) {
  if (x < f.x0 || x > f.x1) return
  const X = Math.round(f.px(x)) + 0.5
  ctx.save()
  ctx.strokeStyle = color
  ctx.globalAlpha = 0.7
  ctx.setLineDash([3, 4])
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(X, f.top)
  ctx.lineTo(X, f.bottom)
  ctx.stroke()
  ctx.restore()
}

/** One point of a cyclic color scale for the phase, through the lab's own quantity colors. */
export function phaseColor(p: Palette, phase: number): string {
  // cyan (0) -> amber (pi/2) -> coral (pi) -> violet (3pi/2) -> cyan
  const stops = [p.re, p.density, p.im, p.abs]
  const t = (((phase / (2 * Math.PI)) % 1) + 1) % 1
  const i = Math.floor(t * 4)
  const u = t * 4 - i
  return mix(stops[i % 4], stops[(i + 1) % 4], u)
}

function hexToRgb(c: string): [number, number, number] {
  const h = c.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, (d) => d + d) : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mix(a: string, b: string, u: number): string {
  const A = hexToRgb(a)
  const B = hexToRgb(b)
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * u))
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}
