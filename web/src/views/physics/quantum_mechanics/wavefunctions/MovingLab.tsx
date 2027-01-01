/**
 * The Moving particle tab: one or two wave packets sent through open
 * surroundings (empty space, a barrier, a step, a well, two barriers, or a
 * drawing with no walls). Its surroundings and particle are its own; it
 * shares only the view, the wavefunction's part switches and the solver with
 * the other two tabs.
 *
 * Only the surroundings need Python: the packets' amounts of the levels are
 * worked out here from the last solve (moving.ts), so dragging the particle
 * answers at once.
 */
import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { activeLevels, HBAR } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import {
  beginStroke,
  COLUMNS,
  emptyDrawing,
  endStroke,
  extendStroke,
  type History,
  HIGH as DRAW_HIGH,
  LOW as DRAW_LOW,
  keyDraw,
  type KeyLine,
  record,
  redo,
  startHistory,
  type Stroke,
  toPoints,
  undo,
} from '@physics/quantum_mechanics/wavefunctions/src/drawing'
import { averageEnergy, histogram, measure, seeded, sharesOf } from '@physics/quantum_mechanics/wavefunctions/src/mix'
import {
  chances,
  fastest,
  fit,
  groupSpeed,
  headsToward,
  kinetic,
  type MovingLevels,
  movingEnergyAxis,
  onGraph,
  type Packet,
  packetAmounts,
  RunEnd,
  secondPacket,
  shownChances,
  sideOf,
  sides,
  startRange,
  widest,
  crossRate,
} from '@physics/quantum_mechanics/wavefunctions/src/moving'
import movingOpening from '@physics/quantum_mechanics/wavefunctions/src/moving-opening.json'
import {
  clampSettings,
  defaultSettings,
  HBAR2_2M,
  kindSpec,
  MASS,
  MOVING_KINDS,
  MOVING_VIEW,
  PARTICLE,
  type SettingSpec,
  type Settings,
  type Shape,
  shape as shapeOf,
} from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { LabHeader } from '../../../../common/LabHeader'
import { curve, type Frame, hline, readPalette, type Palette } from './draw'
import { Gallery, PotentialPicture } from './Gallery'
import { type Bars, EnergyGraph, type WaveParts, WaveGraph } from './graphs'
import { type Handle, handlesFor } from './handles'
import { useDelayed, useOnScreen } from './labHooks'
import {
  BINS,
  DIM_AFTER,
  DrawTools,
  HUMP_SHARE,
  LEAST_WATCH,
  MOST_TURNS,
  PartToggles,
  PlayButton,
  RestartButton,
  SolverStatus,
  SPEED_NAMES,
  SPEEDS,
  SPREADS_PER_SECOND,
  type Tab,
  Tabs,
  TimeDisplay,
  Values,
  type View,
  ViewSwitch,
} from './labParts'
import type { LegendItem } from './Legend'
import { type Clock, createClock, densityOf, type Source, useTime, waveAt } from './live'
import { passToNearer } from './touchArea'
import { NumberField } from './NumberField'
import {
  type FreeAnswer,
  fromFree,
  fromMoving,
  fromSavedMoving,
  type MovingAnswer,
  type MovingSolution,
  rateLabel,
  settingsKey,
  signed,
  type Solution,
} from './solution'
import { type Solver, type SolveWith, useSolver } from './useSolver'

const VIEW: [number, number] = [-MOVING_VIEW, MOVING_VIEW]
const SPEC = Object.fromEntries(PARTICLE.map((s) => [s.id, s])) as Record<'x' | 'width' | 'energy', SettingSpec>
const ENERGY_MAX = SPEC.energy.max
const WIDTH_MAX = SPEC.width.max
/** The least kinetic energy a packet starts with (eV), so it always moves. */
const LEAST_KINETIC = SPEC.energy.min
/** The arrow's length (nm) at the highest energy: its length follows the speed. */
const ARROW_MAX = 2.5
/** The density graph's top is this much above the highest point the run reaches, leaving room for the chances. */
const HEADROOM = 1.45
/** Times sampled to find that highest point. */
const PEAK_SAMPLES = 24
const SHARE: SettingSpec = { id: 'share', label: 'Share', unit: '%', min: 0, max: 100, default: 50, step: 0.1 }
const PHASE: SettingSpec = { id: 'phase', label: 'Phase', unit: '°', min: 0, max: 360, default: 0, step: 1, integer: true }

const OPENING_SETTINGS = clampSettings({ ...(movingOpening.settings as unknown as Settings) })
const OPENING_PACKET = movingOpening.packet as Packet
const OPENING = fromSavedMoving(movingOpening as never, shapeOf(OPENING_SETTINGS).V)

/** The mass written in a settings key. */
function massOfKey(key: string): number {
  const pairs = JSON.parse(key) as [string, unknown][]
  return Number(pairs.find(([k]) => k === 'mass')?.[1] ?? 1)
}

const MOVING_SOLVE: SolveWith<MovingSolution> = {
  fn: 'solve_moving',
  lane: 'moving',
  convert: (key, value, quality) => fromMoving(key, value as MovingAnswer, massOfKey(key), quality),
  // The saved opening has no box-state amounts, so the particle cannot be changed until it is solved.
  resolveOpening: true,
}

/** The energy axis: the surroundings and every energy a packet may have. */
const axisOf = (shape: Shape): [number, number] => (shape.kind === 'drawn' ? movingEnergyAxis(shape, ENERGY_MAX, DRAW_LOW, DRAW_HIGH) : movingEnergyAxis(shape, ENERGY_MAX))
const DRAWN_PICTURE: Settings = { kind: 'drawn', mass: 1, open: 1, points: toPoints(emptyDrawing()) }

/** A packet where it may start: on the graph, clear of the obstacle, with an energy it can move with. */
function settle(shape: Shape, p: Packet): Packet {
  let out = fit(shape, p, WIDTH_MAX)
  // On the high side of a step it cannot have: the other side.
  if (shape.V(out.x) + LEAST_KINETIC > ENERGY_MAX) out = fit(shape, out, WIDTH_MAX, (-sideOf(shape, out.x)) as -1 | 1)
  const energy = Math.min(ENERGY_MAX, Math.max(shape.V(out.x) + LEAST_KINETIC, SPEC.energy.min, p.energy))
  return { ...out, energy: Number(energy.toFixed(2)) }
}

const round = (spec: SettingSpec, v: number) => {
  const r = Math.round(v / spec.step) * spec.step
  return Number(r.toFixed(spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))))
}

/** A state after a measurement: a narrow hump in the levels of a wide region. */
interface Collapsed {
  levels: Solution
  cRe: Float64Array
  cIm: Float64Array
  pauseAt: number | null
  found: number
  width: number
}

type Ended = 'left' | 'return' | null

interface Before {
  free: Collapsed | null
  t: number
  ended: Ended
  run: RunEnd | null
}

export interface MovingProps {
  makeSolver: () => Solver
  onTab: (t: Tab) => void
  /** False while another tab is shown: no keys, no playing. */
  active: boolean
  view: View
  onView: (v: View) => void
  parts: WaveParts
  onParts: (p: WaveParts) => void
}

export function MovingLab({ makeSolver, onTab, active, view, onView, parts, onParts }: MovingProps) {
  // ---- The surroundings
  const [base, setBase] = useState<Settings>(OPENING_SETTINGS)
  const [drawing, setDrawing] = useState<History<Float64Array>>(() => startHistory(emptyDrawing()))
  const [stroke, setStroke] = useState<Stroke | null>(null)
  const [tool, setTool] = useState<'draw' | 'erase'>('draw')
  const [cursor, setCursor] = useState(COLUMNS / 2)
  const [drawnYet, setDrawnYet] = useState(false)
  const drawn = base.kind === 'drawn'
  const drawingValues = stroke?.values ?? drawing.present
  const settings = useMemo<Settings>(() => (drawn ? { ...base, open: 1, points: toPoints(drawingValues) } : base), [base, drawn, drawingValues])
  const key = settingsKey(settings)
  const shape = useMemo(() => shapeOf(settings), [settings])
  const mass = Number(settings.mass)

  // While a handle is dragged or a stroke drawn: quick solves. Final numbers only ever come from an accurate one.
  const [dragging, setDragging] = useState(false)
  const { status, downloaded, solution, error, retry, request } = useSolver<MovingSolution>(settings, dragging ? 'quick' : 'accurate', OPENING, makeSolver, null, MOVING_SOLVE)

  // Time, outside React.
  const [clock] = useState<Clock>(() => createClock())
  // A newer solve of the same surroundings (the opening solved again once
  // Python has loaded) is taken only at 0 fs, so a run never changes halfway.
  const [held, setHeld] = useState<MovingSolution>(solution)
  if (held !== solution && (solution.key !== held.key || clock.get() === 0)) setHeld(solution)
  const lv = held
  const stale = lv.key !== key
  const accurate = !stale && lv.quality === 'accurate'
  const dim = useDelayed(stale, DIM_AFTER)
  const canEdit = solution.vectors !== null

  // ---- The particle
  const [rawPackets, setPackets] = useState<Packet[]>([OPENING_PACKET])
  const packets = useMemo(() => rawPackets.map((p) => settle(shape, p)), [rawPackets, shape])
  const two = packets.length === 2

  // ---- The state: the packets, or a hump after a measurement.
  const [free, setFree] = useState<Collapsed | null>(null)
  const [before, setBefore] = useState<Before | null>(null)
  const [playing, setPlayingState] = useState(false)
  const [ended, setEnded] = useState<Ended>(null)
  const [found, setFound] = useState<Float64Array | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const made = useMemo(() => {
    if (lv.vectors) {
      const levels: MovingLevels = { ...lv, vectors: lv.vectors, nStates: lv.nStates, region: lv.region, mass: lv.mass }
      const a = packetAmounts(levels, shape, packets)
      if (a.total < 1e-9) return null
      return { source: { levels: lv as Solution, cRe: a.cRe, cIm: a.cIm, active: activeLevels(a.cRe, a.cIm) } as Source, held: a.held }
    }
    // The saved opening: its packet's amounts were saved with it.
    const same = packets.length === 1 && (['x', 'width', 'energy', 'direction'] as const).every((k) => packets[0][k] === OPENING_PACKET[k])
    if (lv.saved && same && !stale) return { source: { levels: lv as Solution, cRe: lv.saved.cRe, cIm: lv.saved.cIm, active: activeLevels(lv.saved.cRe, lv.saved.cIm) } as Source, held: 1 }
    return null
  }, [lv, shape, packets, stale])
  const freeSource = useMemo<Source | null>(() => (free ? { levels: free.levels, cRe: free.cRe, cIm: free.cIm, active: activeLevels(free.cRe, free.cIm) } : null), [free])
  const source = freeSource ?? made?.source ?? null
  const shares = useMemo(() => (source ? sharesOf(source.cRe, source.cIm) : new Float64Array(0)), [source])
  const meanEnergy = source ? averageEnergy(source.levels.energies, shares) : 0

  // ---- When the run must pause: one watcher per state, kept across Back to before.
  const vmax = free ? fastest([{ kinetic: 0, width: free.width }], mass) : fastest(packets.map((p) => ({ kinetic: kinetic(shape, p), width: p.width })), mass)
  const runs = useRef(new WeakMap<Source, RunEnd>())
  const runFor = useCallback(
    (src: Source): RunEnd => {
      let r = runs.current.get(src)
      if (!r) {
        r = new RunEnd(src.levels.region, VIEW, vmax)
        runs.current.set(src, r)
      }
      return r
    },
    [vmax],
  )

  // ---- View, region, pointer
  const [region, setRegion] = useState<[number, number] | null>(null)
  const [pointer, setPointer] = useState<number | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [howMany, setHowMany] = useState(1000)
  const showDensity = view !== 'wave'
  const showWave = view !== 'density'

  // ---- Time
  const [speedIndex, setSpeedIndex] = useState(2)
  const speed = SPEEDS[speedIndex]
  const turns = showWave && (parts.re || parts.im || parts.phase) ? MOST_TURNS : null
  const rate = useMemo(() => {
    let r: number
    if (free) {
      // A narrow hump spreads in about 2mσ²/ħ (as on the other tabs).
      const spreadTime = (free.width ** 2 * mass) / (HBAR2_2M / HBAR)
      r = SPREADS_PER_SECOND * spreadTime * speed
      if (free.pauseAt !== null) r = Math.min(r, (free.pauseAt / LEAST_WATCH) * speed)
    } else r = crossRate(packets.map((p) => kinetic(shape, p)), mass, speed)
    if (turns === null || !source) return r
    let top = 0
    for (const n of source.active) if (shares[n] > 1e-3) top = Math.max(top, Math.abs(source.levels.energies[n]))
    return top > 0 ? Math.min(r, (turns * 2 * Math.PI * HBAR) / top) : r
  }, [free, mass, speed, packets, shape, turns, source, shares])

  const graphsRef = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(graphsRef)
  const setPlaying = useCallback((p: boolean | ((was: boolean) => boolean)) => {
    setPlayingState(p)
    setFound(null)
  }, [])
  /** Back to 0 fs, ready to launch again. */
  const ready = useCallback(() => {
    clock.set(0)
    setEnded(null)
    setPlayingState(false)
    setFound(null)
  }, [clock])
  const live = useRef({ rate, source, runFor, free })
  useEffect(() => {
    live.current = { rate, source, runFor, free }
  })
  useEffect(() => {
    if (!playing || !onScreen || !active) return
    let frame = 0
    let last = performance.now()
    const stop = (why: Ended) => {
      setPlayingState(false)
      setEnded(why)
    }
    const tick = (now: number) => {
      // A frame's time can be a little before the moment Play was pressed: never step back.
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000))
      last = now
      const { rate: r, source: src, runFor: getRun, free: f } = live.current
      if (!src) return
      const run = getRun(src)
      const t = clock.get()
      const latest = Math.min(run.latest, f?.pauseAt ?? Infinity)
      let next = t + dt * r
      if (next >= latest) {
        // Before anything reflected from the hidden region's ends could be back on the graph.
        clock.set(Math.max(t, latest))
        return stop('return')
      }
      const d = densityOf(waveAt(src, next))
      const left = run.observe(next, onGraph(src.levels.x, d, VIEW), t)
      if (next > run.latest) next = Math.max(t, run.latest)
      clock.set(next)
      if (left) return stop('left')
      if (next >= run.latest) return stop('return')
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, onScreen, active, clock])
  const restart = () => {
    if (source) runs.current.delete(source)
    ready()
  }
  const step = () => {
    if (ended) return
    setPlaying(false)
    const src = source
    if (!src) return
    const run = runFor(src)
    const t = clock.get()
    const next = Math.min(t + 0.25 * (rate / speed), run.latest, free?.pauseAt ?? Infinity)
    const left = run.observe(next, onGraph(src.levels.x, densityOf(waveAt(src, next)), VIEW), t)
    clock.set(Math.min(next, run.latest))
    if (left) setEnded('left')
    else if (clock.get() >= Math.min(run.latest, free?.pauseAt ?? Infinity)) setEnded('return')
  }

  // ---- A fixed vertical scale: the highest point the run reaches, with room above for the chances.
  const [frozenPeak, setFrozenPeak] = useState<number | null>(null)
  const peak = useMemo(() => {
    if (frozenPeak !== null) return frozenPeak
    if (!source) return 1
    let m = 0
    const slowest = free ? groupSpeed(0.05, mass) : Math.min(...packets.map((p) => groupSpeed(kinetic(shape, p), mass)))
    // Over the graph only, and only as long as the slowest packet takes to cross it (the run is over by then).
    const T = free ? 0 : (2 * MOVING_VIEW) / Math.max(slowest, 1e-3)
    const samples = free ? 1 : PEAK_SAMPLES
    const x = source.levels.x
    const copy = { ...source }
    for (let k = 0; k < samples; k++) {
      const d = densityOf(waveAt(copy, (T * k) / samples))
      for (let i = 0; i < d.length; i++) if (x[i] >= VIEW[0] && x[i] <= VIEW[1]) m = Math.max(m, d[i])
    }
    return Math.sqrt(m * HEADROOM) || 1
  }, [frozenPeak, source, free, mass, packets, shape])

  // Colors, read once from tokens.css.
  const [palette, setPalette] = useState<Palette | null>(() => readPalette())
  useEffect(() => {
    void document.fonts?.ready.then(() => setPalette(readPalette()))
  }, [])

  const bars: Bars | null = useMemo(() => {
    if (!found) return null
    const h = histogram(found, VIEW[0], VIEW[1], BINS)
    return { heights: h.heights, lo: VIEW[0], width: h.width, count: found.length }
  }, [found])
  const seed = useRef(1)

  // ---- Changes: any change makes the run ready again.
  const afterChange = () => {
    ready()
    setFree(null)
    setBefore(null)
    setNote(null)
  }
  const changeSettings = (next: Settings) => {
    const clamped = clampSettings(next)
    if (settingsKey(clamped) === settingsKey(base)) return
    setBase(clamped)
    afterChange()
  }
  const chooseKind = (kind: string) => {
    setGalleryOpen(false)
    if (kind === base.kind) return
    setBase(kind === 'drawn' ? { kind: 'drawn', mass: base.mass, open: 1 } : defaultSettings(kind, Number(base.mass)))
    setRegion(null)
    afterChange()
  }
  const startDrag = () => setDragging(true)
  const endDrag = () => setDragging(false)
  const specFor = (id: string) => (id === 'mass' ? MASS : kindSpec(base.kind).settings.find((s) => s.id === id)!)
  const onHandle = (h: Handle, value: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') return startDrag()
    if (Number.isFinite(value)) changeSettings({ ...base, [h.id]: round(specFor(h.id), value) })
    if (phase === 'end') endDrag()
  }
  const onHandleStep = (id: string, steps: number) => {
    const spec = specFor(id)
    const now = Number(base[id])
    changeSettings({ ...base, [id]: steps === Infinity ? spec.max : steps === -Infinity ? spec.min : round(spec, now + steps * spec.step) })
  }
  const axis = useMemo(() => axisOf(shape), [shape])
  const handles = useMemo(() => (drawn ? [] : handlesFor(base, shape, axis)), [drawn, base, shape, axis])

  // Drawing
  const strokeRef = useRef<Stroke | null>(null)
  const keyLine = useRef<{ values: Float64Array; line: KeyLine } | null>(null)
  const onStroke = (x: number, v: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') {
      startDrag()
      strokeRef.current = extendStroke(beginStroke(drawing.present, tool), x, v)
    } else if (strokeRef.current) strokeRef.current = extendStroke(strokeRef.current, x, v)
    if (phase === 'end' && strokeRef.current) {
      const done = endStroke(strokeRef.current)
      strokeRef.current = null
      setStroke(null)
      setDrawing((h) => record(h, done))
      setDrawnYet(true)
      afterChange()
      endDrag()
    } else {
      setStroke(strokeRef.current)
      if (phase === 'move') afterChange()
    }
  }
  const drawChange = (f: (h: History<Float64Array>) => History<Float64Array>) => {
    setDrawing(f(drawing))
    afterChange()
  }
  const drawUndo = () => drawChange(undo)
  const drawRedo = () => drawChange(redo)
  const clearAll = () => {
    drawChange((h) => record(h, emptyDrawing()))
    setDrawnYet(false)
  }

  // ---- The particle's settings. Each change is kept where the packet may start.
  const setPacket = (i: number, change: Partial<Packet>) => {
    setPackets(packets.map((p, j) => (j === i ? settle(shape, { ...p, ...change }) : p)))
    afterChange()
  }
  /** Moves a packet, staying on its side of the obstacle: the drag stops at the edge of where it may start. */
  const movePacket = (i: number, x: number) => {
    const p = packets[i]
    const [lo, hi] = startRange(shape, p.width, sideOf(shape, p.x))
    setPacket(i, { x: round(SPEC.x, Math.min(hi, Math.max(lo, x))) })
  }
  const addSecond = () => {
    setPackets([packets[0], secondPacket(shape, packets[0], WIDTH_MAX, LEAST_KINETIC)])
    afterChange()
  }
  const removeSecond = () => {
    setPackets([packets[0]])
    afterChange()
  }
  /** While the particle is dragged the vertical scale stays still. */
  const particleDrag = (phase: 'start' | 'end') => setFrozenPeak(phase === 'start' ? peak : null)

  const reset = () => {
    setBase(OPENING_SETTINGS)
    setDrawing(startHistory(emptyDrawing()))
    setDrawnYet(false)
    setTool('draw')
    setPackets([OPENING_PACKET])
    setRegion(null)
    setSpeedIndex(2)
    onView('density')
    afterChange()
  }

  // ---- Measuring. It pauses time first, so every result belongs to the moment shown.
  const densityNow = () => (source ? densityOf(waveAt(source, clock.get())) : null)
  const measureMany = () => {
    const d = densityNow()
    if (!d || !source) return
    const more = measure(source.levels.x, d, howMany, seeded(seed.current++))
    setPlayingState(false)
    setFound((was) => {
      if (!was) return more
      const all = new Float64Array(was.length + more.length)
      all.set(was)
      all.set(more, was.length)
      return all
    })
    if (view === 'wave') onView('density')
  }
  const measureOne = () => {
    const d = densityNow()
    if (!d || !source || !request) return
    const at = measure(source.levels.x, d, 1, seeded(seed.current++))[0]
    const snapshot: Before = { free, t: clock.get(), ended, run: runFor(source).copy() }
    const width = HUMP_SHARE * (VIEW[1] - VIEW[0])
    const forKey = key
    setPlayingState(false)
    setFound(null)
    setBusy(true)
    setNote(null)
    request<FreeAnswer>('collapse_wide', [settings, VIEW, at], 'free').then(
      (r) => {
        setBusy(false)
        if (!r) return
        setBefore(snapshot)
        setFree({ levels: fromFree(forKey, r), cRe: r.c_re.data as Float64Array, cIm: r.c_im.data as Float64Array, pauseAt: r.pause_at, found: at, width })
        clock.set(0)
        setEnded(null)
      },
      () => {
        setBusy(false)
        setNote('The measurement could not be made')
      },
    )
  }
  const backToBefore = () => {
    const b = before
    if (!b) return
    setFree(b.free)
    setBefore(null)
    setFound(null)
    setPlayingState(false)
    setEnded(b.ended)
    // The state before: its run goes on from where it was.
    if (!b.free && made && b.run) runs.current.set(made.source, b.run)
    clock.set(b.t)
  }

  // Keys: Space plays and pauses unless typing; undo and redo while drawing. Only while this tab is shown.
  const keys = useRef({ active, drawn, undo: drawUndo, redo: drawRedo, toggle: () => setPlaying((p) => !p), ended })
  useEffect(() => {
    keys.current = { active, drawn, undo: drawUndo, redo: drawRedo, toggle: () => setPlaying((p) => !p), ended }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current
      if (!k.active) return
      const el = e.target instanceof HTMLElement ? e.target : null
      const typing = !!el && (el.closest('input, select, textarea, [contenteditable="true"]') !== null || el.isContentEditable)
      if (k.drawn && !typing && (e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        e.preventDefault()
        if (e.shiftKey || e.key.toLowerCase() === 'y') k.redo()
        else k.undo()
        return
      }
      if (e.key !== ' ' || e.repeat) return
      if (typing || el?.closest('button, [role="slider"], [role="tab"]')) return
      e.preventDefault()
      if (!k.ended) k.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onEnergyKey = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (!drawn) return
    const big = e.shiftKey ? 10 : 1
    if (e.key === 'ArrowLeft') setCursor((c) => Math.max(0, c - big))
    else if (e.key === 'ArrowRight') setCursor((c) => Math.min(COLUMNS - 1, c + big))
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // Joined to the last keyboard change, while the drawing is still the one it made.
      const r = keyDraw(drawing.present, cursor, (e.key === 'ArrowUp' ? 0.5 : -0.5) * big, keyLine.current?.values === drawing.present ? keyLine.current.line : null)
      drawChange((h) => record(h, r.values))
      keyLine.current = r
      setDrawnYet(true)
    } else return
    e.preventDefault()
  }

  // ---- The chances: names, and whether a one-packet run has ended.
  const split = useMemo(() => sides(shape), [shape])
  const endedToward = ended === 'left' && !free && !two && headsToward(shape, packets[0]) ? packets[0].direction : null
  const empty = source === null
  // Two packets that cancel completely: nothing to show, but the particle can still be changed.
  const cancelled = empty && !free && lv.vectors !== null && packets.length > 1
  const notes = [note, busy ? 'Measuring' : null, made && made.held < 0.999 && !free ? 'Part of the packet is too fast to show' : null].filter(Boolean) as string[]
  const kindName = drawn ? 'Draw your own' : kindSpec(base.kind).name

  const energyLegend: LegendItem[] = [
    { label: 'Potential V(x)', color: '--text', width: 1.75 },
    { label: 'Particle energy', color: '--q1', width: 1.5, style: 'dashed' },
  ]
  const drawEnergies = (ctx: CanvasRenderingContext2D, f: Frame) => {
    if (!palette || free) return
    for (const p of packets) hline(ctx, f, p.energy, { color: palette.density, width: 1.5, style: 'dashed', alpha: dim ? 0.3 : 0.95 })
  }

  return (
    <div className={`lab wf-lab wf-lab--${view}`} data-stale={stale} data-status={status} data-tab="moving" data-accurate={accurate} data-solve-ms={lv.ms.toFixed(0)} data-states={lv.nStates}>
      <LabHeader
        title="Wavefunctions"
        end={
          <div className="wf-header-actions">
            <button type="button" className="button wf-reset" onClick={reset}>
              Reset
            </button>
            <button type="button" className="button wf-help-button" aria-expanded={helpOpen} aria-controls="wf-moving-help" aria-label="Help" onClick={() => setHelpOpen((o) => !o)}>
              ?
            </button>
          </div>
        }
      />
      <Tabs tab="moving" onTab={onTab} />
      {helpOpen && <MovingHelp drawn={drawn} onClose={() => setHelpOpen(false)} />}
      {galleryOpen && (
        <Gallery
          current={base.kind}
          onChoose={chooseKind}
          onClose={() => setGalleryOpen(false)}
          kinds={MOVING_KINDS}
          label="Choose the surroundings"
          id="wf-moving-gallery"
          drawn={DRAWN_PICTURE}
          axis={axisOf}
        />
      )}

      <main className="wf-lab__work" id="wf-moving-panel" role="tabpanel" aria-label="Moving particle">
        <div className="wf-graphs lab-dots" ref={graphsRef}>
          <EnergyGraph
            palette={palette}
            shape={shape}
            solution={lv}
            count={0}
            stale={dim}
            range={VIEW}
            energy={axis}
            level={-1}
            pointer={pointer}
            onPointer={setPointer}
            onPickLevel={() => {}}
            onKeyDown={onEnergyKey}
            xAxis={false}
            xTitle="Position (nm)"
            handles={handles}
            specFor={specFor}
            valueOf={(id) => Number(base[id])}
            onHandle={onHandle}
            onHandleStep={onHandleStep}
            drawing={drawn ? { values: drawingValues, tool, cursor, empty: !drawnYet } : null}
            onStroke={onStroke}
            emptyText=""
            title="Potential and particle energy"
            legendItems={energyLegend}
            description={
              `Particle energy ${packets.map((p) => `${signed(p.energy, 2)} eV`).join(' and ')}. ` +
              (drawn ? 'Left and right arrows move along the drawing, up and down arrows raise and lower it there.' : 'Drag the handles to change the surroundings.')
            }
            extraDraw={drawEnergies}
            extraOverlay={(f) =>
              !free && canEdit ? (
                <EnergyHandles clock={clock} f={f} packets={packets} two={two} onEnergy={(i, e) => setPacket(i, { energy: round(SPEC.energy, e) })} onDrag={particleDrag} />
              ) : null
            }
          />
          <ViewSwitch view={view} onView={onView} />
          <MovingGraphs
            clock={clock}
            source={source}
            palette={palette}
            parts={parts}
            onParts={onParts}
            shape={shape}
            stale={dim}
            peak={peak}
            pointer={pointer}
            onPointer={setPointer}
            showWave={showWave}
            showDensity={showDensity}
            region={region}
            onRegion={setRegion}
            bars={bars}
            fallback={lv}
            cuts={split.cuts}
            names={split.names}
            endedToward={endedToward}
            message={cancelled ? 'These packets cancel each other out' : null}
            packets={!free && canEdit ? packets : null}
            two={two}
            onMove={movePacket}
            onAim={(i, direction, energy) => setPacket(i, { direction, energy: round(SPEC.energy, energy) })}
            onDrag={particleDrag}
          />
        </div>

        <aside className="wf-panel" aria-label="Settings and values">
          <section className="wf-section" aria-labelledby="wf-surroundings-title">
            <h2 className="wf-section__title" id="wf-surroundings-title">
              Surroundings
            </h2>
            <div className="wf-gallery-anchor">
              <button
                type="button"
                className="wf-gallery-button"
                aria-haspopup="dialog"
                aria-expanded={galleryOpen}
                aria-controls="wf-moving-gallery"
                onClick={() => setGalleryOpen((o) => !o)}
              >
                <PotentialPicture settings={settings} axis={axisOf} />
                <span className="wf-gallery-button__name">{kindName}</span>
                <span aria-hidden="true">▾</span>
              </button>
            </div>
            {drawn ? (
              <DrawTools tool={tool} onTool={setTool} canUndo={drawing.past.length > 0} canRedo={drawing.future.length > 0} onUndo={drawUndo} onRedo={drawRedo} onClear={clearAll} />
            ) : (
              kindSpec(base.kind).settings.map((s) => <NumberField key={`${base.kind}-${s.id}`} spec={s} value={Number(base[s.id])} onChange={(v) => changeSettings({ ...base, [s.id]: v })} />)
            )}
          </section>

          <section className="wf-section" aria-labelledby="wf-particle-title">
            <h2 className="wf-section__title" id="wf-particle-title">
              Particle
            </h2>
            {free ? (
              <div className="wf-measured">
                <p className="wf-measured__title">After measurement</p>
                <p className="wf-note">
                  Found at x = <span className="reading">{signed(free.found, 3)} nm</span>
                </p>
                {before && (
                  <button type="button" className="button wf-small-button wf-back" onClick={backToBefore}>
                    Back to before the measurement
                  </button>
                )}
              </div>
            ) : (
              <>
                {packets.map((p, i) => (
                  <PacketFields
                    key={i}
                    index={i}
                    two={two}
                    packet={p}
                    shape={shape}
                    disabled={!canEdit}
                    onChange={(change) => setPacket(i, change)}
                    onRemove={i === 1 ? removeSecond : undefined}
                  />
                ))}
                {!two && (
                  <button type="button" className="button wf-small-button" onClick={addSecond} disabled={!canEdit}>
                    Add second packet
                  </button>
                )}
              </>
            )}
            <NumberField spec={MASS} value={mass} onChange={(v) => changeSettings({ ...base, mass: v })} />
            {notes.map((text) => (
              <p key={text} className="wf-note wf-note--event" role="status">
                {text}
              </p>
            ))}
          </section>

          {!empty && (
            <section className="wf-section" aria-labelledby="wf-moving-values-title">
              <h2 className="wf-section__title" id="wf-moving-values-title">
                Values
              </h2>
              <Values clock={clock} source={source} live stale={dim} radial={false} energy={{ name: 'Average energy ⟨E⟩', value: meanEnergy }} staticPosition={null} region={region} />
              {showDensity && !region && <p className="wf-note">Drag across |Ψ|² to choose a region</p>}
              {region && (
                <button type="button" className="button wf-small-button" onClick={() => setRegion(null)}>
                  Clear region
                </button>
              )}
            </section>
          )}
          {status === 'ready' && !accurate && !error && <p className="wf-status wf-muted">Solving</p>}
          <SolverStatus status={status} error={error} onRetry={retry} downloaded={downloaded} />
        </aside>
      </main>

      <footer className="lab-bar wf-bar">
        <PlayButton clock={clock} playing={playing} pauseAt={null} onToggle={() => setPlaying((p) => !p)} disabled={ended !== null || !accurate || empty} />
        <button type="button" className="button" onClick={step} disabled={ended !== null || !accurate || empty}>
          Step
        </button>
        <RestartButton clock={clock} onRestart={restart} />
        <label className="wf-speed">
          <span>Speed</span>
          <select className="wf-select" value={speedIndex} onChange={(e) => setSpeedIndex(Number(e.target.value))}>
            {SPEEDS.map((s, i) => (
              <option key={s} value={i}>
                {SPEED_NAMES[i]}
              </option>
            ))}
          </select>
        </label>
        <span className="reading wf-rate">{rateLabel(rate)}</span>
        <div className="wf-measure" role="group" aria-label="Measure the position">
          <select className="wf-select" aria-label="How many measurements" value={howMany} onChange={(e) => setHowMany(Number(e.target.value))}>
            <option value={1}>1</option>
            <option value={1000}>1,000</option>
          </select>
          <button type="button" className="button wf-measure__button" aria-label="Measure many" onClick={measureMany} disabled={empty || busy}>
            Measure many
          </button>
          <button type="button" className="button wf-measure__button" aria-label="Measure this one" onClick={measureOne} disabled={empty || !request || busy}>
            <span className="wf-wide-only">Measure this one</span>
            <span className="wf-narrow-only" aria-hidden="true">
              Measure one
            </span>
          </button>
        </div>
        <TimeDisplay clock={clock} rate={rate} playing={playing} stationary={false} pauseAt={null} ended={ended === 'left' ? 'Left the graph' : ended === 'return' ? 'End of the run' : null} />
      </footer>
    </div>
  )
}

/** One packet's settings in the panel. */
function PacketFields(props: { index: number; two: boolean; packet: Packet; shape: Shape; disabled: boolean; onChange: (c: Partial<Packet>) => void; onRemove?: () => void }) {
  const { index, two, packet: p, shape, disabled, onChange } = props
  const name = two ? `Packet ${index + 1}` : null
  const [lo, hi] = startRange(shape, p.width, sideOf(shape, p.x))
  const position: SettingSpec = { ...SPEC.x, min: Number(lo.toFixed(2)), max: Number(hi.toFixed(2)) }
  const width: SettingSpec = { ...SPEC.width, max: Number(Math.min(WIDTH_MAX, widest(shape, WIDTH_MAX)).toFixed(2)) }
  const energy: SettingSpec = { ...SPEC.energy, min: Number(Math.max(SPEC.energy.min, shape.V(p.x) + LEAST_KINETIC).toFixed(2)) }
  const label = (s: SettingSpec) => (name ? `${s.label}, ${name.toLowerCase()}` : s.label)
  return (
    <fieldset className="wf-packet" disabled={disabled}>
      {name && (
        <legend className="wf-packet__name">
          {name}
          {props.onRemove && (
            <button type="button" className="button wf-small-button wf-packet__remove" onClick={props.onRemove}>
              Remove
            </button>
          )}
        </legend>
      )}
      <NumberField spec={position} value={p.x} onChange={(v) => onChange({ x: v })} name={label(SPEC.x)} />
      <NumberField spec={width} value={p.width} onChange={(v) => onChange({ width: v })} name={label(SPEC.width)} />
      <NumberField spec={energy} value={p.energy} onChange={(v) => onChange({ energy: v })} name={label(SPEC.energy)} />
      <div className="wf-field">
        <span className="wf-field__label" id={`wf-direction-${index}`}>
          Direction
        </span>
        <div className="wf-segmented" role="radiogroup" aria-labelledby={`wf-direction-${index}`}>
          {([-1, 1] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={p.direction === d} aria-label={name ? `${d < 0 ? 'Left' : 'Right'}, ${name.toLowerCase()}` : undefined} className="wf-segmented__option" onClick={() => onChange({ direction: d })}>
              {d < 0 ? 'Left' : 'Right'}
            </button>
          ))}
        </div>
      </div>
      {index === 1 && (
        <>
          <NumberField spec={SHARE} value={100 * (p.share ?? 0.5)} onChange={(v) => onChange({ share: v / 100 })} name="Share, packet 2" />
          <NumberField spec={PHASE} value={p.phase ?? 0} onChange={(v) => onChange({ phase: v })} name="Phase, packet 2" />
        </>
      )}
    </fieldset>
  )
}

/** The moving curves, the chances, and (at 0 fs) the particle's handles. */
function MovingGraphs(props: {
  clock: Clock
  source: Source | null
  palette: Palette | null
  parts: WaveParts
  onParts: (p: WaveParts) => void
  shape: Shape
  stale: boolean
  peak: number
  pointer: number | null
  onPointer: (x: number | null) => void
  showWave: boolean
  showDensity: boolean
  region: [number, number] | null
  onRegion: (r: [number, number] | null) => void
  bars: Bars | null
  fallback: Solution
  cuts: number[]
  names: string[]
  endedToward: 1 | -1 | null
  /** The packets, when they can be moved (null after a measurement or before the first solve). */
  /** Said on the graph in place of a state, e.g. when the packets cancel. */
  message: string | null
  packets: Packet[] | null
  two: boolean
  onMove: (i: number, x: number) => void
  onAim: (i: number, direction: 1 | -1, energy: number) => void
  onDrag: (phase: 'start' | 'end') => void
}) {
  const t = useTime(props.clock)
  const { source, parts, onParts, shape } = props
  const head = useMemo(() => <PartToggles parts={parts} onParts={onParts} />, [parts, onParts])
  const levels = source?.levels ?? props.fallback
  const wave = useMemo(() => (source ? waveAt(source, t) : { re: new Float64Array(levels.points), im: new Float64Array(levels.points) }), [source, t, levels.points])
  const density = useMemo(() => densityOf(wave), [wave])
  const shown = useMemo(() => (source && props.cuts.length ? shownChances(chances(levels.x, density, props.cuts), props.names, props.endedToward) : []), [source, levels.x, density, props.cuts, props.names, props.endedToward])
  const chanceText = shown.length ? `Chances: ${shown.map((c) => `${c.name} ${c.percent.toFixed(1)}%`).join(', ')}.` : undefined
  const atStart = t === 0 && props.packets !== null
  const common = {
    palette: props.palette,
    parts,
    shape,
    solution: levels,
    count: source ? 1 : 0,
    stale: props.stale,
    range: VIEW,
    re: wave.re,
    im: wave.im,
    peak: props.peak,
    pointer: props.pointer,
    onPointer: props.onPointer,
    xTitle: 'Position (nm)',
  }
  // The chances go on the density graph, or on the wavefunction graph when it is shown alone.
  const overlay = (f: Frame, onDensity: boolean): ReactNode => (
    <>
      {props.message && (
        <p className="wf-graph__empty" role="status">
          {props.message}
        </p>
      )}
      {shown.length > 0 && <Chances f={f} shown={shown} cuts={props.cuts} />}
      {atStart && props.packets && (
        <ParticleHandles f={f} packets={props.packets} two={props.two} shape={shape} x={levels.x} density={density} onDensity={onDensity} onMove={props.onMove} onAim={props.onAim} onDrag={props.onDrag} />
      )}
    </>
  )
  const arrows = (ctx: CanvasRenderingContext2D, f: Frame, onDensity: boolean) => {
    if (!atStart || !props.packets || !props.palette) return
    for (const p of props.packets) {
      const y = arrowHeight(f, levels.x, density, p, onDensity)
      const tip = p.x + p.direction * arrowLength(shape, p)
      const head = 7 * p.direction
      const X1 = f.px(tip)
      curve(ctx, f, [p.x, tip], [f.yAt(y), f.yAt(y)], { color: props.palette.text, width: 1.5 })
      ctx.save()
      ctx.strokeStyle = props.palette.text
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(X1 - head, y - 5)
      ctx.lineTo(X1, y)
      ctx.lineTo(X1 - head, y + 5)
      ctx.stroke()
      ctx.restore()
    }
  }
  return (
    <>
      {props.showWave && (
        <WaveGraph
          {...common}
          mode="wave"
          head={head}
          xAxis={!props.showDensity}
          extraDraw={props.showDensity ? undefined : (ctx, f) => arrows(ctx, f, false)}
          extraOverlay={props.showDensity ? undefined : (f) => overlay(f, false)}
          extraDescription={props.showDensity ? undefined : chanceText}
        />
      )}
      {props.showDensity && (
        <WaveGraph
          {...common}
          mode="density"
          xAxis
          region={props.region}
          onRegion={(r) => props.onRegion(r)}
          bars={props.bars}
          extraDraw={(ctx, f) => arrows(ctx, f, true)}
          extraOverlay={(f) => overlay(f, true)}
          extraDescription={chanceText}
        />
      )}
    </>
  )
}

/** The arrow's length (nm): it follows the speed, longest at the highest energy. */
function arrowLength(shape: Shape, p: Packet): number {
  return ARROW_MAX * Math.sqrt(Math.min(1, kinetic(shape, p) / ENERGY_MAX))
}

/** The packet's highest point at 0 fs (px), on the density or the wavefunction graph. */
function humpTop(f: Frame, x: Float64Array, density: Float64Array, p: Packet, onDensity: boolean): number {
  let m = 0
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - p.x) < 2 * p.width) m = Math.max(m, density[i])
  return Math.max(f.top + 14, f.py(onDensity ? m : Math.sqrt(m)))
}

/** The arrow sits at half the hump's height. */
function arrowHeight(f: Frame, x: Float64Array, density: Float64Array, p: Packet, onDensity: boolean): number {
  return (humpTop(f, x, density, p, onDensity) + f.py(0)) / 2
}

/** The chances: large numbers at the top of the graph, over each side, never over the curve (the graph keeps room for them). */
function Chances({ f, shown, cuts }: { f: Frame; shown: { name: string; percent: number; side: number }[]; cuts: number[] }) {
  const last = cuts.length
  const centre = (side: number) => {
    if (side === 0) return (Math.max(f.x0, VIEW[0]) + Math.min(cuts[0], f.x1)) / 2
    if (side === last) return (Math.max(cuts[last - 1], f.x0) + Math.min(f.x1, VIEW[1])) / 2
    return (cuts[0] + cuts[last - 1]) / 2
  }
  return (
    <div className="wf-chances" aria-hidden="true">
      {shown.map((c) => (
        <p key={c.side} className="wf-chance" data-lit={c.percent >= 50 || undefined} style={{ left: Math.min(f.right - 52, Math.max(f.left + 52, f.px(centre(c.side)))), top: f.top + 4 }}>
          <span className="wf-chance__name">{c.name}</span>
          <span className="wf-chance__value reading">{c.percent.toFixed(1)}%</span>
        </p>
      ))}
    </div>
  )
}

/** Data position of a pointer over the overlay. */
const pointerX = (f: Frame, e: ReactPointerEvent<HTMLElement>) => f.xAt(e.clientX - (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().left)
const pointerY = (f: Frame, e: ReactPointerEvent<HTMLElement>) => f.yAt(e.clientY - (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().top)

/** A button that can be dragged: reports the pointer's data position while dragged. */
function DragButton(props: {
  className: string
  style: CSSProperties
  label: string
  valueText: string
  now: number
  min: number
  max: number
  orientation: 'horizontal' | 'vertical'
  onDrag: (e: ReactPointerEvent<HTMLButtonElement>) => void
  onPhase: (phase: 'start' | 'end') => void
  onKey: (key: string, big: boolean) => boolean
  name: string
}) {
  const dragging = useRef(false)
  const end = () => {
    if (!dragging.current) return
    dragging.current = false
    props.onPhase('end')
  }
  return (
    <button
      type="button"
      className={props.className}
      style={props.style}
      role="slider"
      aria-label={props.label}
      aria-valuemin={props.min}
      aria-valuemax={props.max}
      aria-valuenow={props.now}
      aria-valuetext={props.valueText}
      aria-orientation={props.orientation}
      onPointerDown={(e) => {
        if (e.button !== 0 || passToNearer(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        e.currentTarget.focus({ preventScroll: true })
        dragging.current = true
        props.onPhase('start')
      }}
      onPointerMove={(e) => {
        if (dragging.current) props.onDrag(e)
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={(e) => {
        if (props.onKey(e.key, e.shiftKey)) e.preventDefault()
      }}
    >
      <span className="wf-handle__mark" aria-hidden="true" />
      <span className="wf-handle__name" aria-hidden="true">
        {props.name}
      </span>
    </button>
  )
}

/** At 0 fs: drag the hump to move the packet, and the arrow's tip to set its speed and direction. */
function ParticleHandles(props: {
  f: Frame
  packets: Packet[]
  two: boolean
  shape: Shape
  x: Float64Array
  density: Float64Array
  onDensity: boolean
  onMove: (i: number, x: number) => void
  onAim: (i: number, direction: 1 | -1, energy: number) => void
  onDrag: (phase: 'start' | 'end') => void
}) {
  const { f, packets, two, shape } = props
  return (
    <>
      {packets.map((p, i) => {
        const which = two ? `, packet ${i + 1}` : ''
        const [lo, hi] = startRange(shape, p.width, sideOf(shape, p.x))
        const top = humpTop(f, props.x, props.density, p, props.onDensity)
        const y = arrowHeight(f, props.x, props.density, p, props.onDensity)
        const length = arrowLength(shape, p)
        const ground = shape.V(p.x)
        const signedSpeed = p.direction * length
        /** A tip at signed distance d from the center: its direction and energy. */
        const aimAt = (d: number) => {
          const direction = (Math.abs(d) < 1e-6 ? p.direction : Math.sign(d)) as 1 | -1
          const kin = ENERGY_MAX * Math.min(1, (Math.abs(d) / ARROW_MAX) ** 2)
          props.onAim(i, direction, Math.min(ENERGY_MAX, Math.max(ground + LEAST_KINETIC, SPEC.energy.min, ground + kin)))
        }
        return (
          <span key={i}>
            <DragButton
              className="wf-handle wf-handle--x wf-hump"
              style={{ left: f.px(p.x), top }}
              label={`Particle position${which}`}
              name={two ? `Position ${i + 1}` : 'Position'}
              valueText={`${signed(p.x, 2)} nm`}
              now={Number(p.x.toFixed(2))}
              min={Number(lo.toFixed(2))}
              max={Number(hi.toFixed(2))}
              orientation="horizontal"
              onDrag={(e) => props.onMove(i, pointerX(f, e))}
              onPhase={props.onDrag}
              onKey={(key, big) => {
                const step = big ? 1 : 0.1
                if (key === 'ArrowRight' || key === 'ArrowUp') props.onMove(i, p.x + step)
                else if (key === 'ArrowLeft' || key === 'ArrowDown') props.onMove(i, p.x - step)
                else if (key === 'Home') props.onMove(i, lo)
                else if (key === 'End') props.onMove(i, hi)
                else return false
                return true
              }}
            />
            <DragButton
              className="wf-handle wf-handle--x wf-arrow-tip"
              style={{ left: f.px(p.x + signedSpeed), top: y }}
              label={`Speed and direction${which}`}
              name={two ? `Speed ${i + 1}` : 'Speed'}
              valueText={`${p.direction > 0 ? 'right' : 'left'}, ${signed(p.energy, 2)} eV`}
              now={Number(signedSpeed.toFixed(2))}
              min={-ARROW_MAX}
              max={ARROW_MAX}
              orientation="horizontal"
              onDrag={(e) => aimAt(pointerX(f, e) - p.x)}
              onPhase={props.onDrag}
              onKey={(key, big) => {
                // The tip moves right or left; through the middle it turns round.
                const by = (big ? 0.5 : 0.05) * (key === 'ArrowRight' || key === 'ArrowUp' ? 1 : key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 0)
                if (by === 0) return false
                const least = ARROW_MAX * Math.sqrt(Math.max(LEAST_KINETIC, SPEC.energy.min - ground) / ENERGY_MAX)
                let d = signedSpeed + by
                if (Math.abs(d) < least) d = -Math.sign(signedSpeed) * least
                aimAt(d)
                return true
              }}
            />
          </span>
        )
      })}
    </>
  )
}

/** At 0 fs: each packet's energy, on its "Particle energy" line. */
function EnergyHandles(props: { clock: Clock; f: Frame; packets: Packet[]; two: boolean; onEnergy: (i: number, e: number) => void; onDrag: (phase: 'start' | 'end') => void }) {
  const t = useTime(props.clock)
  if (t !== 0) return null
  const { f, packets, two } = props
  return (
    <>
      {packets.map((p, i) => (
        <DragButton
          key={i}
          className="wf-handle wf-handle--y wf-energy-handle"
          style={{ left: f.px(p.x), top: Math.min(f.bottom, Math.max(f.top, f.py(p.energy))) }}
          label={`Particle energy${two ? `, packet ${i + 1}` : ''}`}
          name={two ? `Particle energy ${i + 1}` : 'Particle energy'}
          valueText={`${signed(p.energy, 2)} eV`}
          now={Number(p.energy.toFixed(2))}
          min={SPEC.energy.min}
          max={SPEC.energy.max}
          orientation="vertical"
          onDrag={(e) => props.onEnergy(i, pointerY(f, e))}
          onPhase={props.onDrag}
          onKey={(key, big) => {
            const step = big ? 1 : 0.1
            if (key === 'ArrowUp' || key === 'ArrowRight') props.onEnergy(i, p.energy + step)
            else if (key === 'ArrowDown' || key === 'ArrowLeft') props.onEnergy(i, p.energy - step)
            else if (key === 'Home') props.onEnergy(i, SPEC.energy.min)
            else if (key === 'End') props.onEnergy(i, SPEC.energy.max)
            else return false
            return true
          }}
        />
      ))}
    </>
  )
}

function MovingHelp({ drawn, onClose }: { drawn: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="wf-help" id="wf-moving-help" role="dialog" aria-label="Help" tabIndex={-1} ref={ref}>
      <ul>
        {drawn ? <li>Drag on the upper graph to draw the surroundings. Beyond the drawing they go on at its end heights.</li> : <li>Pick the surroundings on the right, then drag their handles or type numbers.</li>}
        <li>Before playing, drag the hump to move the particle, the arrow to aim it, and the dashed line to set its energy.</li>
        <li>Play to send it. The large numbers are the chances of finding it on each side.</li>
        <li>Add a second packet to see two meet.</li>
        <li>Measure many shows where the particle is found; Measure this one collapses Ψ.</li>
        <li>Restart returns to 0 fs; Reset starts over. Space plays and pauses.</li>
      </ul>
      <button type="button" className="button wf-small-button" onClick={onClose}>
        Close
      </button>
    </div>
  )
}
