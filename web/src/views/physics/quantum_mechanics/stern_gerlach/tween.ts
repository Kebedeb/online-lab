import { useEffect, useState } from 'react'
import type { Layout, LayoutBeam } from './layout'

/*
 * When parts are added or removed, the picture rearranges itself with a short
 * smooth transition: parts glide to their new places and beams bend with
 * them. Parts and beams that are new simply appear (CSS fades them in).
 */

const DURATION = 200 // ms, as docs/design.md asks for interface changes
const SAMPLES = 48

function resample(points: [number, number][], from: number, to: number): [number, number][] {
  const out: [number, number][] = []
  let j = 0
  for (let i = 0; i < SAMPLES; i++) {
    const x = from + ((to - from) * i) / (SAMPLES - 1)
    while (j < points.length - 2 && points[j + 1][0] < x) j++
    const [xa, ya] = points[j]
    const [xb, yb] = points[Math.min(j + 1, points.length - 1)]
    const t = xb === xa ? 0 : Math.min(1, Math.max(0, (x - xa) / (xb - xa)))
    out.push([x, ya + (yb - ya) * t])
  }
  return out
}

function lerpBeam(a: LayoutBeam, b: LayoutBeam, u: number): LayoutBeam {
  const pa = resample(a.points, a.points[0][0], a.points[a.points.length - 1][0])
  const pb = resample(b.points, b.points[0][0], b.points[b.points.length - 1][0])
  return { ...b, points: pb.map(([x, y], i) => [pa[i][0] + (x - pa[i][0]) * u, pa[i][1] + (y - pa[i][1]) * u]) }
}

export function interpolateLayout(a: Layout, b: Layout, u: number): Layout {
  const e = u * u * (3 - 2 * u)
  const lerp = (p: number, q: number) => p + (q - p) * e
  const nodes = b.nodes.map((n) => {
    const old = a.nodeById.get(n.id)
    return old ? { ...n, x: lerp(old.x, n.x), y: lerp(old.y, n.y) } : n
  })
  const oldBeams = new Map(a.beams.map((x) => [x.id, x]))
  const beams = b.beams.map((x) => {
    const old = oldBeams.get(x.id)
    return old ? lerpBeam(old, x, e) : x
  })
  const lost = new Map(
    [...b.lost].map(([id, l]) => {
      const o = a.lost.get(id)
      return [id, o ? { x0: lerp(o.x0, l.x0), y0: lerp(o.y0, l.y0), x1: lerp(o.x1, l.x1), y1: lerp(o.y1, l.y1) } : l]
    }),
  )
  return {
    ...b,
    width: lerp(a.width, b.width),
    height: lerp(a.height, b.height),
    nodes,
    nodeById: new Map(nodes.map((n) => [n.id, n])),
    beams,
    lost,
  }
}

/**
 * The layout to draw. When `structure` changes, glide from the old picture to
 * the new one; any other change (a resize, a refit) is shown at once.
 */
export function useTweenedLayout(layout: Layout, structure: string, animate: boolean): Layout {
  const [anim, setAnim] = useState<{ from: Layout | null; to: Layout; structure: string }>({
    from: null,
    to: layout,
    structure,
  })
  const [u, setU] = useState(1)
  if (anim.to !== layout) {
    // Adjusting state while rendering (React's documented pattern), so the
    // new bench is never drawn with the old picture, not even for one frame.
    const go = animate && anim.structure !== structure
    const current = anim.from && u < 1 ? interpolateLayout(anim.from, anim.to, u) : anim.to
    setAnim({ from: go ? current : null, to: layout, structure })
    setU(go ? 0 : 1)
  }
  useEffect(() => {
    if (!anim.from) return
    let frame = 0
    let t0: number | null = null
    const step = (now: number) => {
      t0 ??= now
      const v = Math.min(1, (now - t0) / DURATION)
      setU(v)
      if (v < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [anim])
  return anim.from && u < 1 && anim.to === layout ? interpolateLayout(anim.from, layout, u) : layout
}
