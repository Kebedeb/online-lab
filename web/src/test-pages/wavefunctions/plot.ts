/** A very small line plot on a canvas, colored from the site's tokens. */

export interface Line {
  y: ArrayLike<number>
  color: string
  width?: number
  dash?: number[]
}

export interface PlotSpec {
  x: ArrayLike<number>
  lines: Line[]
  xRange: [number, number]
  yRange: [number, number]
  /** Horizontal lines across the plot, e.g. energy levels. */
  levels?: { y: number; color: string; width?: number; dash?: number[] }[]
  xLabel?: string
  yLabel?: string
}

export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export function drawPlot(canvas: HTMLCanvasElement, spec: PlotSpec) {
  const ratio = window.devicePixelRatio || 1
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (w === 0 || h === 0) return
  if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio)
  if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const pad = { l: 52, r: 12, t: 10, b: 28 }
  const [x0, x1] = spec.xRange
  const [y0, y1] = spec.yRange
  const px = (x: number) => pad.l + ((x - x0) / (x1 - x0)) * (w - pad.l - pad.r)
  const py = (y: number) => pad.t + (1 - (y - y0) / (y1 - y0)) * (h - pad.t - pad.b)

  ctx.strokeStyle = token('--line')
  ctx.lineWidth = 1
  ctx.strokeRect(pad.l, pad.t, w - pad.l - pad.r, h - pad.t - pad.b)
  ctx.fillStyle = token('--muted')
  ctx.font = `12px ${token('--font-mono')}`
  ctx.textBaseline = 'top'
  ctx.fillText(`${x0.toFixed(2)}`, pad.l, h - pad.b + 6)
  ctx.textAlign = 'right'
  ctx.fillText(`${x1.toFixed(2)} ${spec.xLabel ?? ''}`, w - pad.r, h - pad.b + 6)
  ctx.textBaseline = 'middle'
  ctx.fillText(y1.toFixed(2), pad.l - 6, pad.t + 6)
  ctx.fillText(y0.toFixed(2), pad.l - 6, h - pad.b - 6)
  if (spec.yLabel) {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(spec.yLabel, pad.l + 6, pad.t + 4)
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(pad.l, pad.t, w - pad.l - pad.r, h - pad.t - pad.b)
  ctx.clip()
  for (const lv of spec.levels ?? []) {
    ctx.strokeStyle = lv.color
    ctx.lineWidth = lv.width ?? 1
    ctx.setLineDash(lv.dash ?? [])
    ctx.beginPath()
    ctx.moveTo(pad.l, py(lv.y))
    ctx.lineTo(w - pad.r, py(lv.y))
    ctx.stroke()
  }
  for (const line of spec.lines) {
    ctx.strokeStyle = line.color
    ctx.lineWidth = line.width ?? 1.5
    ctx.setLineDash(line.dash ?? [])
    ctx.beginPath()
    let started = false
    for (let i = 0; i < spec.x.length; i++) {
      const y = line.y[i]
      if (!Number.isFinite(y)) {
        started = false
        continue
      }
      // Clamp far-off values so very steep walls still draw as walls.
      const yy = Math.max(y0 - (y1 - y0), Math.min(y1 + (y1 - y0), y))
      if (started) ctx.lineTo(px(spec.x[i]), py(yy))
      else ctx.moveTo(px(spec.x[i]), py(yy))
      started = true
    }
    ctx.stroke()
  }
  ctx.restore()
}
