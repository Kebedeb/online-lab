import { useCallback, useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { type BenchReading, EXACT, type SternGerlachModel } from '@physics/quantum_mechanics/stern_gerlach/src'
import { type BeamKind, type Layout, pointAtX } from './layout'

/*
 * Fired particles. A particle leaves the oven as a glowing pulse and spreads
 * along every path open to it at once: a front sweeping left to right, lit
 * on every beam particles can reach. Paths that end early hold their glow at
 * the end. When the front has reached every end, the particle appears as one
 * flash at a single open or lost channel, drawn by the model from the exact
 * probabilities. It is never shown choosing a path earlier.
 *
 * At most MAX_TRAVELLING pulses are drawn moving at once; any more appear
 * only as their flash. With reduced motion there is no travel: only a gentle
 * flash. The loop stops as soon as nothing is moving.
 */

const MAX_TRAVELLING = 24
const FLASH = 0.7 // seconds
const GENTLE_FLASH = 1.2

interface Particle {
  /** Clock time (seconds) when it leaves the oven. */
  start: number
  /** Index into reading.ends. */
  end: number
  /** Decided when it leaves: false when too many are already moving. */
  travels: boolean | null
}

interface Options {
  canvasRef: RefObject<HTMLCanvasElement | null>
  layout: Layout
  /** Screen pixels per layout unit. */
  scale: number
  reading: BenchReading
  model: SternGerlachModel
  reducedMotion: boolean
}

function cssColor(name: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || '#ffffff'
}

/** A soft round glow, drawn once per color and stamped for each pulse. */
function glowSprite(color: string): HTMLCanvasElement {
  const size = 64
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  if (!g) return c
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, '#ffffff')
  grad.addColorStop(0.18, color)
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c
}

export function useParticles({ canvasRef, layout, scale, reading, model, reducedMotion }: Options) {
  const particles = useRef<Particle[]>([])
  const frame = useRef(0)
  const draw = useRef<(now: number) => void>(() => {})

  // The scene to draw: lit beams, where each end is, and how long a crossing takes.
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d') ?? null
    if (!canvas || !ctx) {
      draw.current = () => {}
      return
    }
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(layout.width * scale * dpr))
    canvas.height = Math.max(1, Math.round(layout.height * scale * dpr))

    const colors: Record<BeamKind | 'lost', string> = {
      plus: cssColor('--q1'),
      minus: cssColor('--q2'),
      source: cssColor('--text'),
      combined: cssColor('--text'),
      lost: cssColor('--muted'),
    }
    const sprites = Object.fromEntries(Object.entries(colors).map(([k, c]) => [k, glowSprite(c)])) as Record<
      BeamKind | 'lost',
      HTMLCanvasElement
    >
    const lit = layout.beams.filter((b) => (reading.share.get(b.id) ?? 0) > EXACT)
    const stubs = [...layout.lost.entries()].filter(([id]) => (reading.junctions.get(id)?.lostShare ?? 0) > EXACT)
    const endPoint = reading.ends.map((e): [number, number, BeamKind | 'lost'] => {
      if (e.kind === 'lost') {
        const l = layout.lost.get(e.part)!
        return [l.x1, l.y1, 'lost']
      }
      const n = layout.nodeById.get(`end:${e.channel}`)!
      const beam = layout.beams.find((b) => b.id === e.channel)!
      return [n.x, n.y, beam.kind]
    })
    const oven = layout.nodeById.get('oven')!
    const x0 = oven.x + oven.w / 2
    const xEnd = Math.max(
      x0 + 1,
      ...reading.ends.map((e, i) => (e.share > EXACT ? endPoint[i][0] : x0)),
    )
    const travel = Math.min(2.2, Math.max(0.9, (xEnd - x0) / 650))
    const R = 13 * layout.sizes.g

    const stamp = (kind: BeamKind | 'lost', x: number, y: number, r: number, alpha: number) => {
      ctx.globalAlpha = alpha
      ctx.drawImage(sprites[kind], x - r, y - r, 2 * r, 2 * r)
    }

    draw.current = (now: number) => {
      const t = now / 1000
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0)
      ctx.globalCompositeOperation = 'lighter'
      const keep: Particle[] = []
      let moving = particles.current.filter((p) => p.travels && t - p.start <= travel).length
      for (const p of particles.current) {
        const age = t - p.start
        if (age < 0) {
          keep.push(p)
          continue
        }
        if (p.travels === null) {
          p.travels = moving < MAX_TRAVELLING
          if (p.travels) moving++
        }
        if (reducedMotion || !p.travels) {
          const life = reducedMotion ? GENTLE_FLASH : FLASH
          if (age > life) continue
          keep.push(p)
          const [x, y, kind] = endPoint[p.end]
          const u = age / life
          const alpha = reducedMotion ? Math.sin(Math.PI * u) * 0.8 : 1 - u
          stamp(kind, x, y, R * (reducedMotion ? 1.3 : 1.2 + 1.4 * u), alpha)
          continue
        }
        if (age > travel + FLASH) continue
        keep.push(p)
        if (age <= travel) {
          const front = x0 + (xEnd - x0) * (age / travel)
          for (const b of lit) {
            const pts = b.points
            const last = pts[pts.length - 1]
            const at = front <= last[0] ? pointAtX(pts, front) : b.to.startsWith('end:') ? last : null
            if (at) stamp(b.kind, at[0], at[1], R, 0.85)
          }
          for (const [, l] of stubs) {
            const u = Math.min(1, (front - l.x0) / (l.x1 - l.x0))
            if (u >= 0) stamp('lost', l.x0 + (l.x1 - l.x0) * u, l.y0 + (l.y1 - l.y0) * u, R * 0.8, 0.6)
          }
        } else {
          const u = (age - travel) / FLASH
          const [x, y, kind] = endPoint[p.end]
          stamp(kind, x, y, R * (1.3 + 1.6 * u), 1 - u)
          stamp(kind, x, y, R * 0.7, 1 - u)
        }
      }
      ctx.globalAlpha = 1
      particles.current = keep
    }
    // Drawing is set up again only when the experiment or size changes; that
    // clears particles in flight.
    particles.current = []
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }, [canvasRef, layout, scale, reading, reducedMotion])

  // One frame: draw, and ask for another only while something is moving.
  const tick = useRef<FrameRequestCallback>(() => {})
  useEffect(() => {
    tick.current = (now) => {
      frame.current = 0
      draw.current(now)
      if (particles.current.length > 0) frame.current = requestAnimationFrame(tick.current)
    }
    return () => cancelAnimationFrame(frame.current)
  }, [])

  /** Fire `count` particles, spread evenly over `seconds`. */
  const fire = useCallback(
    (count: number, seconds: number) => {
      const now = performance.now() / 1000
      model.step(count).forEach((counter, i) => {
        const end = reading.ends.findIndex((e) => e.counters.includes(counter))
        particles.current.push({ start: now + (count > 1 ? (i * seconds) / count : 0), end, travels: null })
      })
      if (!frame.current) frame.current = requestAnimationFrame(tick.current)
    },
    [model, reading],
  )

  return { fire, active: () => particles.current.length > 0 }
}
