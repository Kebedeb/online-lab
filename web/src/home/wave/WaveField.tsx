import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FixedStepClock } from './clock'
import { WaveModel, maxStableSpeed } from './model'
import { readWavePalette } from './palette'
import type { WaveRenderer } from './renderer'
import { createCanvasRenderer } from './renderer-canvas'
import { createWebGLRenderer } from './renderer-webgl'
import './WaveField.css'

/*
 * Home-page wave settings. The field's long side is 4 m and holds
 * GRID_LONG nodes; the short side follows the screen's shape.
 */
export const FIELD_SPAN = 4 // m
export const GRID_LONG = 192
const GRID_SHORT_MIN = 48
export const SIM_DT = 1 / 240 // s, fixed, independent of the screen
const MAX_STEPS_PER_FRAME = 12 // at most 50 ms of catch-up
export const GRID_H = FIELD_SPAN / (GRID_LONG - 1)
/** Fastest stable wave speed on this grid. The c slider stays below it. */
export const MAX_SPEED = maxStableSpeed(GRID_H, SIM_DT)

const AMPLITUDE = 0.32 // height drawn at full color
const BUMP_RADIUS = 0.055 // m, about 2.6 grid cells
const TAP_HEIGHT = 0.6
const MOVE_GAIN = 0.9 // height per metre of pointer travel
const MOVE_MAX = 0.12
const IDLE_AFTER = 3 // s without interaction before drops begin

export interface WaveStats {
  renderer: 'webgl2' | 'canvas2d'
  nx: number
  ny: number
  /** Calculation time per frame, averaged over the last second. */
  stepMs: number
  /** Worst calculation time per frame in the last second. */
  stepMsMax: number
  stepsPerFrame: number
}

interface Props {
  c: number
  gamma: number
  paused: boolean
  /** Force the Canvas 2D fallback, for testing it. */
  forceCanvas?: boolean
  onStats?: (stats: WaveStats) => void
  /** Receives the canvas, for debug tools. */
  canvasRef?: (canvas: HTMLCanvasElement | null) => void
}

function gridFor(width: number, height: number): { nx: number; ny: number } {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  if (w >= h) return { nx: GRID_LONG, ny: Math.max(GRID_SHORT_MIN, Math.round((GRID_LONG * h) / w)) }
  return { nx: Math.max(GRID_SHORT_MIN, Math.round((GRID_LONG * w) / h)), ny: GRID_LONG }
}

/** Should a pointer event over this element disturb the wave? */
function reachesWave(target: EventTarget | null): boolean {
  return !(target instanceof Element && target.closest('[data-no-wave]'))
}

/**
 * The home page's live wave. It fills its parent, and pointer movement and
 * taps anywhere in the parent (outside elements marked data-no-wave) disturb
 * it. The model and drawing code live in separate files; this component only
 * wires them to the page.
 */
export function WaveField({ c, gamma, paused, forceCanvas = false, onStats, canvasRef }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // A failed WebGL context cannot become a 2D one; a new canvas is needed.
  const [fallback, setFallback] = useState(forceCanvas)
  // Latest props for the animation loop, which outlives individual renders.
  // Layout effects run before the effects below, so these are always current.
  const params = useRef({ c, gamma, paused })
  const statsCallback = useRef(onStats)
  useLayoutEffect(() => {
    params.current = { c, gamma, paused }
    statsCallback.current = onStats
  })

  // Start and stop the loop when paused changes.
  const loop = useRef<{ start: () => void; stop: () => void } | null>(null)
  useEffect(() => {
    if (paused) loop.current?.stop()
    else loop.current?.start()
  }, [paused])

  // Wave speed and damping changes go straight to the running model.
  const modelRef = useRef<WaveModel | null>(null)
  useEffect(() => {
    const model = modelRef.current
    if (!model) return
    model.setParams(Math.min(c, model.maxSpeed), gamma)
  }, [c, gamma])

  useEffect(() => {
    const el = canvas.current
    const host = el?.parentElement
    if (!el || !host) return
    canvasRef?.(el)

    const palette = readWavePalette()
    const rendererOptions = { palette, amplitude: AMPLITUDE }
    let renderer: WaveRenderer | null = fallback
      ? null
      : createWebGLRenderer(el, rendererOptions, () => setFallback(true))
    renderer ??= createCanvasRenderer(el, rendererOptions)
    if (!renderer) return
    const draw = renderer

    let model = makeModel()
    function makeModel(): WaveModel {
      const { nx, ny } = gridFor(host!.clientWidth, host!.clientHeight)
      const m = new WaveModel({
        nx,
        ny,
        h: GRID_H,
        dt: SIM_DT,
        c: Math.min(params.current.c, MAX_SPEED),
        gamma: params.current.gamma,
        edges: 'absorbing',
      })
      modelRef.current = m
      return m
    }

    const clock = new FixedStepClock(SIM_DT, MAX_STEPS_PER_FRAME)
    let frame = 0
    let lastTime = 0
    let visible = true
    let lastInteraction = -Infinity
    // Two drops soon after load, then gentle ones every 1.5–3 s while idle,
    // so the page is never still.
    let nextDrop = 0.4
    let dropsAtStart = 2
    let samples: number[] = []
    let samplesStart = performance.now()
    let stepsLastFrame = 0

    const toModel = (clientX: number, clientY: number) => {
      const r = host.getBoundingClientRect()
      return {
        x: ((clientX - r.left) / r.width) * model.width,
        y: ((clientY - r.top) / r.height) * model.height,
      }
    }

    // Pointer input is queued and applied between steps.
    const pending: { x: number; y: number; amp: number }[] = []
    let lastPointer: { x: number; y: number } | null = null
    const onMove = (e: PointerEvent) => {
      if (params.current.paused || !reachesWave(e.target)) {
        lastPointer = null
        return
      }
      const p = toModel(e.clientX, e.clientY)
      if (lastPointer) {
        const d = Math.hypot(p.x - lastPointer.x, p.y - lastPointer.y)
        const amp = Math.min(MOVE_MAX, d * MOVE_GAIN)
        if (amp > 0.002) pending.push({ ...p, amp: -amp })
      }
      lastPointer = p
      lastInteraction = performance.now() / 1000
    }
    const onDown = (e: PointerEvent) => {
      if (params.current.paused || !reachesWave(e.target)) return
      const p = toModel(e.clientX, e.clientY)
      pending.push({ ...p, amp: TAP_HEIGHT })
      lastPointer = p
      lastInteraction = performance.now() / 1000
    }
    const onLeave = () => {
      lastPointer = null
    }
    host.addEventListener('pointermove', onMove)
    host.addEventListener('pointerdown', onDown)
    host.addEventListener('pointerleave', onLeave)

    const resize = () => {
      const w = host.clientWidth
      const h = host.clientHeight
      draw.resize(w, h, Math.min(window.devicePixelRatio || 1, 2))
      // Rebuild the grid only if the screen's shape changed a lot (e.g. a
      // phone turned sideways), not when a mobile toolbar slides away.
      const want = gridFor(w, h)
      const ratio = want.nx / want.ny / (model.nx / model.ny)
      if (ratio > 1.15 || ratio < 1 / 1.15) model = makeModel()
      draw.draw(model.field, model.nx, model.ny)
    }
    const resizer = new ResizeObserver(resize)
    resizer.observe(host)
    resize()

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const elapsed = lastTime ? (now - lastTime) / 1000 : 0
      lastTime = now

      const t = now / 1000
      if (t - lastInteraction > IDLE_AFTER && t >= nextDrop) {
        pending.push({
          x: model.width * (0.15 + 0.7 * Math.random()),
          y: model.height * (0.15 + 0.7 * Math.random()),
          amp: (Math.random() < 0.5 ? -1 : 1) * (0.25 + 0.2 * Math.random()),
        })
        nextDrop = dropsAtStart-- > 1 ? t + 0.5 : t + 1.5 + 1.5 * Math.random()
      }
      for (const d of pending) model.disturb(d.x, d.y, d.amp, BUMP_RADIUS)
      pending.length = 0

      const steps = clock.advance(elapsed)
      const t0 = performance.now()
      model.step(steps)
      samples.push(performance.now() - t0)
      stepsLastFrame = steps
      draw.draw(model.field, model.nx, model.ny)

      if (now - samplesStart > 1000 && statsCallback.current) {
        statsCallback.current({
          renderer: draw.kind,
          nx: model.nx,
          ny: model.ny,
          stepMs: samples.reduce((s, v) => s + v, 0) / samples.length,
          stepMsMax: Math.max(...samples),
          stepsPerFrame: stepsLastFrame,
        })
        samples = []
        samplesStart = now
      }
    }

    // Run only while on screen, while the tab is visible, and while not paused.
    const start = () => {
      if (frame || !visible || document.hidden || params.current.paused) return
      lastTime = 0
      clock.reset()
      frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) start()
      else stop()
    })
    observer.observe(host)
    const onVisibility = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', onVisibility)
    loop.current = { start, stop }
    start()

    return () => {
      stop()
      loop.current = null
      observer.disconnect()
      resizer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerdown', onDown)
      host.removeEventListener('pointerleave', onLeave)
      draw.dispose()
      modelRef.current = null
      canvasRef?.(null)
    }
    // The model and renderer are rebuilt only when the renderer type changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallback])

  // key: a fresh canvas element when falling back from WebGL.
  return <canvas key={fallback ? '2d' : 'gl'} ref={canvas} className="wave-field" aria-hidden="true" />
}
