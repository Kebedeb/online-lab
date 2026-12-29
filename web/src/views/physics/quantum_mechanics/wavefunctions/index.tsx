import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import { activeLevels } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import {
  beginStroke,
  COLUMNS,
  emptyDrawing,
  endStroke,
  extendStroke,
  type History,
  nudge,
  record,
  redo,
  startHistory,
  type Stroke,
  toPoints,
  undo,
} from '@physics/quantum_mechanics/wavefunctions/src/drawing'
import { reach as hydrogenReach } from '@physics/quantum_mechanics/wavefunctions/src/hydrogen'
import {
  addTerm,
  amounts,
  averageEnergy,
  averagePosition as meanPosition,
  dropMissing,
  equal,
  histogram,
  measure,
  MOST_TERMS,
  normalize,
  peakBound,
  playRate,
  removeTerm,
  seeded,
  setPhase,
  setShare,
  sharesOf,
  sloshingPacket,
  type Term,
} from '@physics/quantum_mechanics/wavefunctions/src/mix'
import openingData from '@physics/quantum_mechanics/wavefunctions/src/opening.json'
import {
  clampSettings,
  defaultSettings,
  HBAR2_2M,
  kindSpec,
  MASS,
  type SettingSpec,
  type Settings,
  shape as shapeOf,
} from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { splitPart, useHashRoute } from '../../../../common/hashRoute'
import { LabHeader } from '../../../../common/LabHeader'
import '../../../../common/Lab.css'
import { simulationPath } from '../../../../simulations/schema'
import type { SimulationViewProps } from '../../../../simulations/views'
import { HBAR } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import { readPalette, type Palette } from './draw'
import { Gallery, PotentialPicture } from './Gallery'
import { type Bars, EnergyGraph, levelName, type MixMarks, type WaveParts, WaveGraph } from './graphs'
import { type Handle, handlesFor } from './handles'
import { LineSample } from './Legend'
import { type Clock, createClock, densityOf, type Source, useTime, waveAt } from './live'
import { MixPanel, type PresetChoice, type PresetId } from './MixPanel'
import { NumberField } from './NumberField'
import {
  averagePosition,
  axisFor,
  blendAxis,
  displayRange,
  energyAxis,
  type FreeAnswer,
  fromFree,
  fromSaved,
  HYDROGEN_SETTINGS,
  hydrogenSolution,
  MOST_LEVELS,
  rateLabel,
  regionProbability,
  settingsKey,
  signed,
  type Solution,
  timeLabel,
  unlimited,
} from './solution'
import { type Solver, useSolver } from './useSolver'
import './Wavefunctions.css'

type View = 'density' | 'wave' | 'both'
type Tab = 'bound' | 'mix'
const SPEEDS = [0.25, 0.5, 1, 2, 4]
const SPEED_NAMES = ['¼×', '½×', '1×', '2×', '4×']
/** Step moves time on by this share of the 4-second cycle at normal speed. */
const STEP_SHARE = 1 / 16
/** A drawing first offers this many levels; "Show more" offers up to MOST_LEVELS. */
const DRAWN_FIRST = 10
/** Old results are dimmed only after this long (ms), so quick solves while dragging never flicker. */
const DIM_AFTER = 250
/** How long the axes take to settle after a drag (ms). */
const SETTLE = 300
/** With Re Ψ or Im Ψ shown, no level turns more often than this per second. */
const MOST_TURNS = 4
/** A narrow hump after a measurement: its width as a share of the visible graph (as in free.py). */
const HUMP_SHARE = 0.02
/** After a measurement, 1 s on screen at normal speed is this many spreading times of the hump. */
const SPREADS_PER_SECOND = 1.5
/** Bins for the measurement bars across the visible graph. */
const BINS = 60
/** "Keep Ψ": say so when more than this share could not be kept. */
const KEEP_NOTE = 0.01

const OPENING = fromSaved(openingData as never)
const OPENING_SETTINGS = clampSettings({ ...(openingData.settings as unknown as Settings) })
const PARTS: WaveParts = { re: true, im: true, abs: false, phase: false }

const PRESETS: { id: PresetId; name: string; levels?: number[] }[] = [
  { id: 'p12', name: 'ψ₁ + ψ₂', levels: [0, 1] },
  { id: 'p13', name: 'ψ₁ + ψ₃', levels: [0, 2] },
  { id: 'p23', name: 'ψ₂ + ψ₃', levels: [1, 2] },
  { id: 'p123', name: 'ψ₁ + ψ₂ + ψ₃', levels: [0, 1, 2] },
  { id: 'slosh', name: 'Sloshing packet' },
  { id: 'custom', name: 'Custom' },
]

/** A state that is not made of the bound levels alone: after a measurement, or a kept Ψ. */
interface Free {
  levels: Solution
  cRe: Float64Array
  cIm: Float64Array
  /** When to pause before anything could reflect from walls that are not drawn (null: never). */
  pauseAt: number | null
  origin: 'collapse' | 'keep'
  /** The position found (after a measurement). */
  found: number | null
  /** The hump's width (nm), for the playing speed. */
  width: number
}

type Quantum = { kind: 'mix'; terms: Term[]; preset: PresetId; basis: string | null } | { kind: 'free'; free: Free; terms: Term[]; preset: PresetId }

interface Snapshot {
  quantum: Quantum
  t: number
}

interface TabState {
  quantum: Quantum
  playing: boolean
  /** The state just before the last "Measure this one". */
  before: Snapshot | null
  /** Measurement results (positions, nm), shown as bars. */
  found: Float64Array | null
  note: string | null
  /** A measurement or a kept Ψ is being worked out. */
  busy: 'measure' | 'keep' | null
}

function single(level: number): Quantum {
  return { kind: 'mix', terms: [{ level, share: 1, phase: 0 }], preset: 'custom', basis: null }
}

function openingTabs(reduced: boolean): Record<Tab, TabState> {
  return {
    bound: { quantum: single(0), playing: false, before: null, found: null, note: null, busy: null },
    mix: { quantum: { kind: 'mix', terms: equal([0, 1]), preset: 'p12', basis: null }, playing: !reduced, before: null, found: null, note: null, busy: null },
  }
}

/** The level numbers in a list, in words: "Level 4", "Levels 4 and 5". */
function levelsGone(levels: number[]): string {
  const names = levels.map((l) => String(l + 1))
  if (names.length === 1) return `Level ${names[0]} no longer exists`
  return `Levels ${names.slice(0, -1).join(', ')} and ${names.at(-1)} no longer exist`
}

/** Terms for a packet's amounts (phase 0 or 180°). */
function termsOf(cRe: Float64Array): Term[] {
  const out: Term[] = []
  for (let n = 0; n < cRe.length; n++) if (cRe[n] * cRe[n] > 1e-6) out.push({ level: n, share: cRe[n] * cRe[n], phase: cRe[n] < 0 ? 180 : 0 })
  return normalize(out)
}

/** The largest shares, at most MOST_TERMS of them (for Custom). */
function trimmed(terms: Term[]): Term[] {
  if (terms.length <= MOST_TERMS) return terms
  return normalize([...terms].sort((a, b) => b.share - a.share).slice(0, MOST_TERMS).sort((a, b) => a.level - b.level))
}

export default function WavefunctionsPage({ simulation }: SimulationViewProps) {
  return <WavefunctionsLab page={simulationPath(simulation)} />
}

/** The tab, from the address (so it can be linked to, and Back works), or kept here when there is no address (tests). */
function useTab(page?: string): [Tab, (t: Tab) => void] {
  const route = useHashRoute()
  const [local, setLocal] = useState<Tab>('bound')
  if (!page) return [local, setLocal]
  const part = route.kind === 'page' ? splitPart(route.path).part : null
  const tab: Tab = part === 'superposition' ? 'mix' : 'bound'
  return [tab, (t: Tab) => (location.hash = `#/${page}${t === 'mix' ? '/superposition' : ''}`)]
}

/** The lab. `makeSolver` is for tests, which pass a stand-in for Python. */
export function WavefunctionsLab({ makeSolver, page }: { makeSolver?: () => Solver; page?: string }) {
  const [tab, setTab] = useTab(page)
  const reduced = useMedia('(prefers-reduced-motion: reduce)')

  // ---- The potential
  const [base, setBase] = useState<Settings>(OPENING_SETTINGS)
  const [drawing, setDrawing] = useState<History<Float64Array>>(() => startHistory(emptyDrawing()))
  const [stroke, setStroke] = useState<Stroke | null>(null)
  const [tool, setTool] = useState<'draw' | 'erase'>('draw')
  const [cursor, setCursor] = useState(COLUMNS / 2)
  const [drawnYet, setDrawnYet] = useState(false)
  const drawn = base.kind === 'drawn'
  const isHydrogen = base.kind === 'hydrogen'
  const drawingValues = stroke?.values ?? drawing.present
  const settings = useMemo<Settings>(() => (drawn ? { ...base, points: toPoints(drawingValues) } : base), [base, drawn, drawingValues])

  // While a handle is dragged or a stroke drawn: quick solves, and still axes.
  const [dragging, setDragging] = useState(false)
  const solverState = useSolver(settings, dragging ? 'quick' : 'accurate', OPENING, makeSolver, isHydrogen ? hydrogenSolution() : null)
  const { status, solution, error, retry, request } = solverState
  const key = settingsKey(settings)
  const stale = solution.key !== key
  const dim = useDelayed(stale, DIM_AFTER)
  const shape = useMemo(() => shapeOf(settings), [settings])

  // ---- Levels on offer: at most MOST_LEVELS for potentials with no end of
  // levels; a drawing starts with the lowest DRAWN_FIRST ("Show more" for the rest).
  const [moreDrawn, setMoreDrawn] = useState(false)
  const most = drawn && !moreDrawn ? DRAWN_FIRST : MOST_LEVELS
  const offered = unlimited(shape) ? Math.min(solution.bound, most) : solution.bound
  // The potential has changed and cannot be solved (the solver did not load,
  // or these settings failed): the old levels belong to another potential,
  // so they are hidden rather than dimmed.
  const orphan = stale && (status === 'failed' || error !== null)
  const n = orphan ? 0 : offered

  // ---- The two tabs' states. Both share the potential, settings and view.
  const [tabs, setTabs] = useState(() => openingTabs(reduced))
  const patch = useCallback((which: Tab, f: (s: TabState) => TabState) => setTabs((ts) => ({ ...ts, [which]: f(ts[which]) })), [])
  const cur = tabs[tab]
  const q = cur.quantum

  // Time, outside React: each tab keeps its own.
  const [clock] = useState<Clock>(() => createClock())
  const times = useRef<Record<Tab, number>>({ bound: 0, mix: 0 })
  const shownTab = useRef<Tab>(tab)
  useLayoutEffect(() => {
    if (shownTab.current === tab) return
    times.current[shownTab.current] = clock.get()
    shownTab.current = tab
    clock.set(times.current[tab])
  }, [tab, clock])
  const setTime = useCallback((t: number) => clock.set(t), [clock])
  const zeroTimes = useCallback(() => {
    times.current = { bound: 0, mix: 0 }
    clock.set(0)
  }, [clock])

  // Bound states: one level. If the selected level disappears, the highest
  // remaining one is selected (and stays selected when more levels come back).
  const boundLevel = tabs.bound.quantum.terms[0]?.level ?? 0
  const lvl = Math.min(boundLevel, Math.max(0, n - 1))
  if (!stale && tabs.bound.quantum.kind === 'mix' && boundLevel > 0 && boundLevel >= n) patch('bound', (s) => ({ ...s, quantum: single(Math.max(0, n - 1)) }))

  // Superposition: levels that no longer exist leave the mix, with a note.
  const mixQ = tabs.mix.quantum
  if (!stale && n > 0 && mixQ.kind === 'mix' && mixQ.preset !== 'slosh' && mixQ.terms.some((t) => t.level >= n)) {
    const { terms, dropped } = dropMissing(mixQ.terms, n)
    patch('mix', (s) => ({
      ...s,
      quantum: { kind: 'mix', terms: terms.length ? terms : [{ level: n - 1, share: 1, phase: 0 }], preset: 'custom', basis: null },
      note: levelsGone(dropped),
    }))
  }

  // The sloshing packet, from this potential's levels.
  const slosh = useMemo(() => {
    if (shape.radial || n < 2) return null
    const p = sloshingPacket(solution, solution.x, n)
    return { terms: termsOf(p.cRe), captured: p.captured }
  }, [shape.radial, solution, n])
  const sloshOK = slosh !== null && slosh.captured >= 0.95
  // A new potential: the packet is made again from its levels (or, if it no longer can be, it becomes Custom).
  if (!stale && n > 0 && mixQ.kind === 'mix' && mixQ.preset === 'slosh' && mixQ.basis !== solution.key) {
    patch('mix', (s) => ({
      ...s,
      quantum: sloshOK ? { kind: 'mix', terms: slosh!.terms, preset: 'slosh', basis: solution.key } : { kind: 'mix', terms: trimmed(dropMissing(mixQ.terms, n).terms), preset: 'custom', basis: null },
    }))
  }

  // ---- What is drawn: the levels and the state's amounts in them.
  const source: Source | null = useMemo(() => {
    if (q.kind === 'free') return { levels: q.free.levels, cRe: q.free.cRe, cIm: q.free.cIm, active: activeLevels(q.free.cRe, q.free.cIm) }
    if (n === 0) return null
    const terms = tab === 'bound' ? [{ level: lvl, share: 1, phase: 0 }] : q.terms.filter((t) => t.level < n)
    if (terms.length === 0) return null
    const { cRe, cIm } = amounts(normalize(terms), n)
    return { levels: solution, cRe, cIm, active: activeLevels(cRe, cIm) }
  }, [q, n, tab, lvl, solution])
  const shares = useMemo(() => (source ? sharesOf(source.cRe, source.cIm) : new Float64Array(0)), [source])
  const meanEnergy = source ? averageEnergy(source.levels.energies, shares) : 0
  const stationary = source !== null && source.active.length === 1
  // A fixed vertical scale while playing, large enough for the highest point ever reached.
  const peak = useMemo(() => {
    if (!source) return 1
    if (q.kind === 'free') {
      // A hump: highest at the moment it was made.
      let m = 0
      for (const v of densityOf(waveAt(source, 0))) m = Math.max(m, v)
      return Math.sqrt(m) * 1.05 || 1
    }
    return peakBound(source.levels, source.cRe, source.cIm)
  }, [source, q.kind])
  // On the energy graph: the levels in a mix by share, and the average energy.
  const marks: MixMarks | null = useMemo(() => {
    if (!source || (tab === 'bound' && q.kind === 'mix')) return null
    if (q.kind === 'free') return { shares: new Float64Array(n), mean: meanEnergy }
    return { shares: shares.subarray(0, n), mean: meanEnergy }
  }, [source, tab, q.kind, n, shares, meanEnergy])

  // ---- View, region, pointer
  const [view, setView] = useState<View>('density')
  const [parts, setParts] = useState<WaveParts>(PARTS)
  const [region, setRegion] = useState<[number, number] | null>(null)
  const [pointer, setPointer] = useState<number | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [keepPsi, setKeepPsi] = useState(false)
  const [howMany, setHowMany] = useState(1000)
  const showDensity = view !== 'wave'
  const showWave = view !== 'density'

  // ---- Time
  const playing = cur.playing
  const [speedIndex, setSpeedIndex] = useState(2)
  const speed = SPEEDS[speedIndex]
  // Re Ψ and Im Ψ turn much faster than |Ψ|² moves: when they are shown, no level turns more than MOST_TURNS times a second.
  const turns = showWave && (parts.re || parts.im || parts.phase) ? MOST_TURNS : null
  const rate = useMemo(() => {
    if (!source) return playRate([1], [1], speed, turns)
    if (q.kind === 'free' && q.free.origin === 'collapse') {
      // A narrow hump spreads in about its spreading time 2mσ²/ħ: slow enough to watch.
      const spreadTime = (q.free.width ** 2 * Number(settings.mass)) / (HBAR2_2M / HBAR)
      const r = SPREADS_PER_SECOND * spreadTime * speed
      if (turns === null) return r
      let top = 0
      for (const n of source.active) if (shares[n] > 1e-3) top = Math.max(top, Math.abs(source.levels.energies[n]))
      return top > 0 ? Math.min(r, (turns * 2 * Math.PI * HBAR) / top) : r
    }
    return playRate(source.levels.energies, shares, speed, turns)
  }, [source, q, shares, speed, turns, settings.mass])
  const pauseAt = q.kind === 'free' ? q.free.pauseAt : null
  const live = useRef({ rate, pauseAt, tab })
  useEffect(() => {
    live.current = { rate, pauseAt, tab }
  })
  const graphsRef = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(graphsRef)
  const setPlaying = useCallback((p: boolean | ((was: boolean) => boolean)) => patch(tab, (s) => ({ ...s, playing: typeof p === 'function' ? p(s.playing) : p, found: null })), [patch, tab])
  useEffect(() => {
    // Stops when paused, off screen, or hidden (browsers do not run frames in hidden tabs).
    if (!playing || !onScreen) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const { rate: r, pauseAt: stop, tab: which } = live.current
      const next = clock.get() + dt * r
      if (stop !== null && next >= stop) {
        // Before anything could come back from walls that are not drawn.
        clock.set(stop)
        patch(which, (s) => ({ ...s, playing: false }))
        return
      }
      clock.set(next)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, onScreen, clock, patch])
  const restart = () => {
    setTime(0)
    patch(tab, (s) => ({ ...s, found: null }))
  }
  const step = () => {
    setPlaying(false)
    // One 4-second cycle at normal speed: a step is the same at every speed.
    const next = clock.get() + STEP_SHARE * 4 * (rate / speed)
    setTime(pauseAt !== null ? Math.min(pauseAt, next) : next)
  }

  // ---- Axes: set by the potential, still while dragging, settling smoothly after.
  const hydrogenRange = useMemo<[number, number] | null>(() => {
    if (!isHydrogen || !source) return null
    // Fits the highest level shown, or the highest in the mix.
    let top = 0
    for (const j of source.active) {
      const row = source.levels.psi.subarray(j * source.levels.points, (j + 1) * source.levels.points)
      top = Math.max(top, hydrogenReach(source.levels.x, Float64Array.from(row, (v) => v * v)))
    }
    return [0, 1.12 * top]
  }, [isHydrogen, source])
  const targetRange = useMemo(() => hydrogenRange ?? displayRange(shape), [hydrogenRange, shape])
  const targetEnergy = useMemo(() => energyAxis(shape, settings, displayRange(shape)), [shape, settings])
  const [frozen, setFrozen] = useState<{ range: [number, number]; energy: [number, number] } | null>(null)
  const range = useSettle(frozen?.range ?? targetRange, base.kind, frozen !== null || reduced)
  const axis = useSettle(frozen?.energy ?? targetEnergy, base.kind, frozen !== null || reduced)
  // Taller only when the selected level (or the mix's highest level, or its average) would be off the graph.
  const highest = source && !stale ? Math.max(...Array.from(source.active, (j) => (q.kind === 'free' ? -Infinity : source.levels.energies[j])), q.kind === 'free' ? meanEnergy : -Infinity) : null
  const energyShown = axisFor(axis, highest)

  const regionOK = !!region && source !== null

  // Colors, read once from tokens.css.
  const [palette, setPalette] = useState<Palette | null>(() => readPalette())
  useEffect(() => {
    // Draw again once the fonts have arrived, so the axis numbers use them.
    void document.fonts?.ready.then(() => setPalette(readPalette()))
  }, [])

  // ---- Measurement bars, binned over the visible graph.
  const bars: Bars | null = useMemo(() => {
    if (!cur.found) return null
    const h = histogram(cur.found, range[0], range[1], BINS)
    return { heights: h.heights, lo: range[0], width: h.width, count: cur.found.length }
  }, [cur.found, range])
  const seed = useRef(1)

  // ---- "Keep Ψ": the Ψ at the moment of a change, kept until the new potential's levels take it.
  const keepActive = tab === 'mix' && keepPsi && !isHydrogen
  const kept = useRef<{ x: Float64Array; re: Float64Array; im: Float64Array } | null>(null)
  const psiNow = () => {
    if (!source) return null
    const w = waveAt(source, clock.get())
    return { x: source.levels.x, re: w.re.slice(), im: w.im.slice() }
  }
  const keepFor = (next: Settings) => {
    const samples = kept.current
    kept.current = null
    if (!samples) return
    const nextShape = shapeOf(next)
    const visible = displayRange(nextShape)
    const nextKey = settingsKey(next)
    if (!request) {
      patch('mix', (s) => ({ ...s, note: 'Ψ could not be kept: the solver is not ready' }))
      return
    }
    patch('mix', (s) => ({ ...s, busy: 'keep', playing: false }))
    request<FreeAnswer>('keep_psi', [next, visible, samples.x, samples.re, samples.im], 'free').then(
      (r) => {
        if (!r) return
        const lost = r.unrepresented
        patch('mix', (s) => ({
          ...s,
          busy: null,
          quantum: {
            kind: 'free',
            free: { levels: fromFree(nextKey, r), cRe: r.c_re.data as Float64Array, cIm: r.c_im.data as Float64Array, pauseAt: r.pause_at, origin: 'keep', found: null, width: HUMP_SHARE * (visible[1] - visible[0]) },
            terms: s.quantum.terms,
            preset: s.quantum.preset,
          },
          before: null,
          note: lost > KEEP_NOTE ? `${(100 * lost).toFixed(lost < 0.1 ? 1 : 0)}% of Ψ could not be kept` : null,
        }))
        if (shownTab.current === 'mix') setTime(0)
        times.current.mix = 0
      },
      () => patch('mix', (s) => ({ ...s, busy: null, note: 'Ψ could not be kept for these settings' })),
    )
  }

  // ---- Changes. A new potential starts time again at 0 fs and clears measurements.
  /** After the potential changes: measured states go back to what they were made from, unless Ψ is kept. */
  const afterPotentialChange = (keeping: boolean) => {
    zeroTimes()
    setTabs((ts) => {
      const fix = (s: TabState, which: Tab): TabState => {
        const back: Quantum | null = s.quantum.kind === 'free' ? (s.before?.quantum.kind === 'mix' ? s.before.quantum : { kind: 'mix', terms: s.quantum.terms, preset: s.quantum.preset, basis: null }) : null
        if (which === 'mix' && keeping) return { ...s, found: null, before: null }
        return { ...s, found: null, before: null, note: null, quantum: back ?? s.quantum }
      }
      return { bound: fix(ts.bound, 'bound'), mix: fix(ts.mix, 'mix') }
    })
  }
  const changeSettings = (next: Settings, typed = true) => {
    const clamped = clampSettings(next)
    // The same settings again (a typed number confirmed with Enter): nothing changes.
    if (settingsKey(clamped) === settingsKey(base)) return
    if (keepActive && typed) {
      kept.current ??= psiNow()
      keepFor(clamped)
    }
    setBase(clamped)
    afterPotentialChange(keepActive)
  }
  const chooseLevel = (next: number) => {
    if (n === 0) return
    const level = Math.max(0, Math.min(n - 1, next))
    setTime(0)
    if (tab === 'bound') patch('bound', (s) => ({ ...s, quantum: single(level), found: null, before: null }))
    else patch('mix', (s) => ({ ...s, quantum: single(level), found: null, before: null, note: null }))
  }
  /** On the Superposition tab, a level clicked on the graph joins the mix or leaves it. */
  const toggleLevel = (level: number) => {
    if (q.kind === 'free') return chooseLevel(level)
    const inMix = q.terms.some((t) => t.level === level)
    const terms = inMix ? removeTerm(q.terms, level) : addTerm(trimmed(q.terms), level)
    patch('mix', (s) => ({ ...s, quantum: { kind: 'mix', terms, preset: 'custom', basis: null }, found: null, note: null }))
  }
  const editMix = (terms: Term[]) => patch('mix', (s) => ({ ...s, quantum: { kind: 'mix', terms, preset: 'custom', basis: null }, found: null, note: null, before: null }))
  const mixTerms = q.kind === 'mix' ? q.terms : (tabs.mix.before?.quantum.terms ?? q.terms)
  const choosePreset = (id: PresetId) => {
    setTime(0)
    if (id === 'custom') return editMix(trimmed(mixTerms))
    if (id === 'slosh') {
      if (!sloshOK) return
      return patch('mix', (s) => ({ ...s, quantum: { kind: 'mix', terms: slosh!.terms, preset: 'slosh', basis: solution.key }, found: null, note: null, before: null }))
    }
    const p = PRESETS.find((x) => x.id === id)!
    patch('mix', (s) => ({ ...s, quantum: { kind: 'mix', terms: equal(p.levels!), preset: id, basis: null }, found: null, note: null, before: null }))
  }
  const choices: PresetChoice[] = PRESETS.map((p) => {
    if (p.id === 'custom') return { id: p.id, name: p.name, reason: null }
    if (p.id === 'slosh') return { id: p.id, name: p.name, reason: shape.radial ? 'not for hydrogen' : sloshOK ? null : 'needs more levels' }
    const need = Math.max(...p.levels!) + 1
    return { id: p.id, name: p.name, reason: n >= need ? null : `needs ${need} levels` }
  })

  const chooseKind = (kind: string) => {
    setGalleryOpen(false)
    if (kind === base.kind) return
    setBase(kind === 'drawn' ? { kind: 'drawn', mass: base.mass } : kind === 'hydrogen' ? HYDROGEN_SETTINGS : defaultSettings(kind, isHydrogen ? MASS.default : Number(base.mass)))
    setMoreDrawn(false)
    kept.current = null
    // A different kind of potential: Ψ is never kept across it.
    afterPotentialChange(false)
    patch('bound', (s) => ({ ...s, quantum: single(0) }))
    setRegion(null)
  }
  const startDrag = () => {
    setFrozen({ range, energy: axis })
    setDragging(true)
    if (keepActive) kept.current ??= psiNow()
  }
  const endDrag = (final?: Settings) => {
    setFrozen(null)
    setDragging(false)
    if (keepActive && final) keepFor(final)
  }

  const specFor = (id: string) => (id === 'mass' ? MASS : kindSpec(base.kind).settings.find((s) => s.id === id)!)
  const roundTo = (spec: SettingSpec, v: number) => {
    const r = Math.round(v / spec.step) * spec.step
    return Number(r.toFixed(spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))))
  }
  const dragged = useRef<Settings | null>(null)
  const onHandle = (h: Handle, value: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') {
      dragged.current = null
      return startDrag()
    }
    if (Number.isFinite(value)) {
      const next = clampSettings({ ...base, [h.id]: roundTo(specFor(h.id), value) })
      dragged.current = next
      changeSettings(next, false)
    }
    if (phase === 'end') endDrag(dragged.current ?? undefined)
  }
  const onHandleStep = (id: string, steps: number) => {
    const spec = specFor(id)
    const now = Number(base[id])
    const next = steps === Infinity ? spec.max : steps === -Infinity ? spec.min : roundTo(spec, now + steps * spec.step)
    changeSettings({ ...base, [id]: next })
  }
  const handles = useMemo(() => (drawn ? [] : handlesFor(base, shape, targetEnergy)), [drawn, base, shape, targetEnergy])

  // Drawing
  const strokeRef = useRef<Stroke | null>(null)
  const onStroke = (x: number, v: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') {
      startDrag()
      strokeRef.current = extendStroke(beginStroke(drawing.present, tool), x, v)
    } else if (strokeRef.current) {
      strokeRef.current = extendStroke(strokeRef.current, x, v)
    }
    if (phase === 'end' && strokeRef.current) {
      const done = endStroke(strokeRef.current)
      strokeRef.current = null
      setStroke(null)
      setDrawing((h) => record(h, done))
      setDrawnYet(true)
      afterPotentialChange(keepActive)
      endDrag({ ...base, points: toPoints(done) })
    } else setStroke(strokeRef.current)
  }
  const drawChange = (f: (h: History<Float64Array>) => History<Float64Array>) => {
    if (keepActive) kept.current ??= psiNow()
    const h = f(drawing)
    setDrawing(h)
    afterPotentialChange(keepActive)
    if (keepActive) keepFor({ ...base, points: toPoints(h.present) })
  }
  const drawUndo = () => drawChange(undo)
  const drawRedo = () => drawChange(redo)
  const clearAll = () => {
    drawChange((h) => record(h, emptyDrawing()))
    setDrawnYet(false)
  }

  const reset = () => {
    setBase(OPENING_SETTINGS)
    setMoreDrawn(false)
    setDrawing(startHistory(emptyDrawing()))
    setDrawnYet(false)
    setTool('draw')
    setTabs(openingTabs(reduced))
    setView('density')
    setParts(PARTS)
    setRegion(null)
    setKeepPsi(false)
    kept.current = null
    zeroTimes()
    setSpeedIndex(2)
  }

  // ---- Measuring. It always pauses time first, so every result belongs to the moment shown.
  const densityNow = () => (source ? densityOf(waveAt(source, clock.get())) : null)
  const measureMany = () => {
    const d = densityNow()
    if (!d || !source) return
    const found = measure(source.levels.x, d, howMany, seeded(seed.current++))
    patch(tab, (s) => {
      const all = s.found ? new Float64Array(s.found.length + found.length) : found
      if (s.found) {
        all.set(s.found)
        all.set(found, s.found.length)
      }
      return { ...s, playing: false, found: all }
    })
    if (view === 'wave') setView('density')
  }
  const canMeasureOne = !isHydrogen
  const measureOne = () => {
    const d = densityNow()
    if (!d || !source || !request) return
    const at = measure(source.levels.x, d, 1, seeded(seed.current++))[0]
    const t = clock.get()
    const before: Snapshot = { quantum: q, t }
    const which = tab
    const visible = displayRange(shape)
    const width = HUMP_SHARE * (visible[1] - visible[0])
    const forKey = key
    patch(which, (s) => ({ ...s, playing: false, found: null, busy: 'measure', note: null }))
    request<FreeAnswer>('collapse_wide', [settings, visible, at], 'free').then(
      (r) => {
        if (!r) return
        patch(which, (s) => ({
          ...s,
          busy: null,
          before,
          quantum: {
            kind: 'free',
            free: { levels: fromFree(forKey, r), cRe: r.c_re.data as Float64Array, cIm: r.c_im.data as Float64Array, pauseAt: r.pause_at, origin: 'collapse', found: at, width },
            terms: q.terms,
            preset: q.preset,
          },
        }))
        if (shownTab.current === which) setTime(0)
        times.current[which] = 0
      },
      () => patch(which, (s) => ({ ...s, busy: null, note: 'The measurement could not be made' })),
    )
  }
  const backToBefore = () => {
    const b = cur.before
    if (!b) return
    patch(tab, (s) => ({ ...s, quantum: b.quantum, before: null, found: null, playing: false }))
    setTime(b.t)
  }

  // Keys: Space plays and pauses unless typing; undo and redo while drawing.
  const drawingKeys = useRef({ drawn, undo: drawUndo, redo: drawRedo, toggle: () => setPlaying((p) => !p) })
  useEffect(() => {
    drawingKeys.current = { drawn, undo: drawUndo, redo: drawRedo, toggle: () => setPlaying((p) => !p) }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Keys sent to the page itself have no element.
      const el = e.target instanceof HTMLElement ? e.target : null
      const typing = !!el && (el.closest('input, select, textarea, [contenteditable="true"]') !== null || el.isContentEditable)
      if (drawingKeys.current.drawn && !typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) drawingKeys.current.redo()
        else drawingKeys.current.undo()
        return
      }
      if (drawingKeys.current.drawn && !typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        drawingKeys.current.redo()
        return
      }
      if (e.key !== ' ' || e.repeat) return
      if (typing || el?.closest('button, [role="slider"], [role="tab"]')) return
      e.preventDefault()
      drawingKeys.current.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onEnergyKey = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (drawn) {
      const big = e.shiftKey ? 10 : 1
      if (e.key === 'ArrowLeft') setCursor((c) => Math.max(0, c - big))
      else if (e.key === 'ArrowRight') setCursor((c) => Math.min(COLUMNS - 1, c + big))
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const step = (e.key === 'ArrowUp' ? 0.5 : -0.5) * big
        drawChange((h) => record(h, nudge(h.present, cursor, step)))
        setDrawnYet(true)
      } else if (tab === 'bound' && e.key === 'PageUp') chooseLevel(lvl + 1)
      else if (tab === 'bound' && e.key === 'PageDown') chooseLevel(lvl - 1)
      else return
      e.preventDefault()
      return
    }
    if (tab !== 'bound') return
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'PageUp') chooseLevel(lvl + 1)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'PageDown') chooseLevel(lvl - 1)
    else if (e.key === 'Home') chooseLevel(0)
    else if (e.key === 'End') chooseLevel(n - 1)
    else return
    e.preventDefault()
  }

  const xTitle = shape.radial ? 'Distance from the nucleus (nm)' : 'Position (nm)'
  const free = q.kind === 'free' ? q.free : null
  const empty = source === null
  const notes = [cur.note, cur.busy === 'measure' ? 'Measuring' : null, cur.busy === 'keep' ? 'Keeping Ψ' : null].filter(Boolean) as string[]

  return (
    <div className={`lab wf-lab wf-lab--${view}`} data-stale={stale} data-status={status} data-tab={tab}>
      <LabHeader
        title="Wavefunctions"
        end={
          <div className="wf-header-actions">
            <button type="button" className="button wf-reset" onClick={reset}>
              Reset
            </button>
            <button
              type="button"
              className="button wf-help-button"
              aria-expanded={helpOpen}
              aria-controls="wf-help"
              aria-label="Help"
              onClick={() => setHelpOpen((o) => !o)}
            >
              ?
            </button>
          </div>
        }
      />
      <Tabs tab={tab} onTab={setTab} />
      {helpOpen && <HelpCard drawn={drawn} tab={tab} onClose={() => setHelpOpen(false)} />}
      {galleryOpen && <Gallery current={base.kind} onChoose={chooseKind} onClose={() => setGalleryOpen(false)} />}

      <main className="wf-lab__work" id="wf-tab-panel" role="tabpanel" aria-label={tab === 'bound' ? 'Bound states' : 'Superposition'}>
        <div className="wf-graphs lab-dots" ref={graphsRef}>
          <EnergyGraph
            palette={palette}
            shape={shape}
            solution={solution}
            count={n}
            stale={dim || orphan}
            range={range}
            energy={energyShown}
            level={tab === 'bound' && !free ? lvl : -1}
            mix={marks}
            pointer={pointer}
            onPointer={setPointer}
            onPickLevel={tab === 'bound' ? chooseLevel : toggleLevel}
            onKeyDown={onEnergyKey}
            xAxis={false}
            xTitle={xTitle}
            handles={handles}
            specFor={specFor}
            valueOf={(id) => Number(base[id])}
            onHandle={onHandle}
            onHandleStep={onHandleStep}
            drawing={drawn ? { values: drawingValues, tool, cursor, empty: !drawnYet } : null}
            onStroke={onStroke}
          />
          <ViewSwitch view={view} onView={setView} />
          <LiveGraphs
            clock={clock}
            source={source}
            palette={palette}
            parts={parts}
            onParts={setParts}
            shape={shape}
            stale={dim || orphan}
            range={range}
            peak={peak}
            pointer={pointer}
            onPointer={setPointer}
            xTitle={xTitle}
            showWave={showWave}
            showDensity={showDensity}
            region={region}
            onRegion={setRegion}
            bars={bars}
            fallback={solution}
          />
        </div>

        <aside className="wf-panel" aria-label="Settings and values">
          <section className="wf-section" aria-labelledby="wf-potential-title">
            <h2 className="wf-section__title" id="wf-potential-title">
              Potential
            </h2>
            <div className="wf-gallery-anchor">
              <button
                type="button"
                className="wf-gallery-button"
                aria-haspopup="dialog"
                aria-expanded={galleryOpen}
                aria-controls="wf-gallery"
                onClick={() => setGalleryOpen((o) => !o)}
              >
                <PotentialPicture settings={settings} />
                <span className="wf-gallery-button__name">{drawn ? 'Draw your own' : kindSpec(base.kind).name}</span>
                <span aria-hidden="true">▾</span>
              </button>
            </div>
            {drawn ? (
              <DrawTools
                tool={tool}
                onTool={setTool}
                canUndo={drawing.past.length > 0}
                canRedo={drawing.future.length > 0}
                onUndo={drawUndo}
                onRedo={drawRedo}
                onClear={clearAll}
              />
            ) : (
              // Hydrogen has no settings: its levels come from their formulas.
              !isHydrogen &&
              kindSpec(base.kind).settings.map((s) => (
                <NumberField key={`${base.kind}-${s.id}`} spec={s} value={Number(base[s.id])} onChange={(v) => changeSettings({ ...base, [s.id]: v })} />
              ))
            )}
            {!isHydrogen && <NumberField spec={MASS} value={Number(base.mass)} onChange={(v) => changeSettings({ ...base, mass: v })} />}
          </section>

          <section className="wf-section" aria-labelledby="wf-state-title">
            <h2 className="wf-section__title" id="wf-state-title">
              State
            </h2>
            {free && free.origin === 'collapse' ? (
              <div className="wf-measured">
                <p className="wf-measured__title">After measurement</p>
                <p className="wf-note">
                  Found at {shape.radial ? 'r' : 'x'} = <span className="reading">{signed(free.found ?? 0, 3)} nm</span>
                </p>
                {cur.before && (
                  <button type="button" className="button wf-small-button wf-back" onClick={backToBefore}>
                    Back to before the measurement
                  </button>
                )}
              </div>
            ) : n === 0 ? (
              orphan ? <p className="wf-muted">No levels for these settings yet</p> : <p className="wf-muted">No bound states</p>
            ) : tab === 'bound' ? (
              <div className="wf-stepper" role="group" aria-label="Level">
                <span className="wf-field__label">Level</span>
                <button type="button" className="button wf-stepper__arrow" aria-label="Lower level" disabled={lvl === 0} onClick={() => chooseLevel(lvl - 1)}>
                  ‹
                </button>
                <output className="reading wf-stepper__value" aria-live="polite">
                  {lvl + 1} of {n}
                </output>
                <button type="button" className="button wf-stepper__arrow" aria-label="Higher level" disabled={lvl >= n - 1} onClick={() => chooseLevel(lvl + 1)}>
                  ›
                </button>
              </div>
            ) : free ? (
              <p className="wf-note">Ψ as it was before the change</p>
            ) : (
              <MixPanel
                preset={q.preset}
                choices={choices}
                terms={q.terms.filter((t) => t.level < n)}
                energies={solution.energies}
                count={n}
                onPreset={choosePreset}
                onShare={(i, v) => editMix(setShare(q.terms.filter((t) => t.level < n), i, v))}
                onPhase={(i, v) => editMix(setPhase(q.terms.filter((t) => t.level < n), i, v))}
                onAdd={(level) => editMix(addTerm(trimmed(q.terms), level))}
                onRemove={(level) => editMix(removeTerm(q.terms, level))}
              />
            )}
            {notes.map((text) => (
              <p key={text} className="wf-note wf-note--event" role="status">
                {text}
              </p>
            ))}
            {tab === 'bound' && n > 0 && !free && unlimited(shape) && solution.bound > n && <p className="wf-note">The lowest {n} levels</p>}
            {tab === 'bound' && n > 0 && !free && drawn && solution.bound > DRAWN_FIRST && (
              <button type="button" className="button wf-small-button wf-more" aria-expanded={moreDrawn} onClick={() => setMoreDrawn((m) => !m)}>
                {moreDrawn ? 'Show fewer' : 'Show more'}
              </button>
            )}
            {n > 0 && !solution.complete && <p className="wf-note">Some levels close to the rim are not shown</p>}
            {tab === 'mix' && !isHydrogen && (
              <label className="wf-check">
                <input type="checkbox" checked={keepPsi} onChange={(e) => setKeepPsi(e.target.checked)} />
                <span>Keep Ψ when the potential changes</span>
              </label>
            )}
          </section>

          {!empty && (
            <section className="wf-section" aria-labelledby="wf-values-title">
              <h2 className="wf-section__title" id="wf-values-title">
                Values
              </h2>
              <Values
                clock={clock}
                source={source}
                live={!stationary}
                stale={dim}
                radial={shape.radial}
                energy={tab === 'bound' && !free ? { name: `Energy ${levelName(lvl)}`, value: solution.energies[lvl] } : { name: 'Average energy ⟨E⟩', value: meanEnergy }}
                staticPosition={stationary && !free ? averagePosition(source.levels, source.active[0]) : null}
                region={regionOK ? region : null}
              />
              {showDensity && !region && <p className="wf-note">Drag across {shape.radial ? '|u|²' : '|Ψ|²'} to choose a region</p>}
              {region && (
                <button type="button" className="button wf-small-button" onClick={() => setRegion(null)}>
                  Clear region
                </button>
              )}
            </section>
          )}
          <SolverStatus status={isHydrogen ? 'ready' : status} error={error} onRetry={retry} />
        </aside>
      </main>

      <footer className="lab-bar wf-bar">
        <PlayButton clock={clock} playing={playing} pauseAt={pauseAt} onToggle={() => setPlaying((p) => !p)} />
        <button type="button" className="button" onClick={step}>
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
          <button type="button" className="button" onClick={measureMany} disabled={empty || cur.busy !== null}>
            Measure many
          </button>
          {canMeasureOne && (
            <button type="button" className="button" onClick={measureOne} disabled={empty || !request || cur.busy !== null}>
              Measure this one
            </button>
          )}
        </div>
        <TimeDisplay clock={clock} rate={rate} playing={playing} stationary={stationary} pauseAt={pauseAt} />
      </footer>
    </div>
  )
}

/** The moving curves: drawn again every frame while playing, and nothing else is. */
function LiveGraphs(props: {
  clock: Clock
  source: Source | null
  palette: Palette | null
  parts: WaveParts
  onParts: (p: WaveParts) => void
  shape: ReturnType<typeof shapeOf>
  stale: boolean
  range: [number, number]
  peak: number
  pointer: number | null
  onPointer: (x: number | null) => void
  xTitle: string
  showWave: boolean
  showDensity: boolean
  region: [number, number] | null
  onRegion: (r: [number, number] | null) => void
  bars: Bars | null
  /** Levels to lay the empty graphs out on when there is no state. */
  fallback: Solution
}) {
  const t = useTime(props.clock)
  const { source, parts, onParts } = props
  // Made once per change of the parts, so the switches are not rebuilt every frame.
  const head = useMemo(() => <PartToggles parts={parts} onParts={onParts} />, [parts, onParts])
  const levels = source?.levels ?? props.fallback
  const wave = useMemo(() => (source ? waveAt(source, t) : { re: new Float64Array(levels.points), im: new Float64Array(levels.points) }), [source, t, levels.points])
  const common = {
    palette: props.palette,
    parts: props.parts,
    shape: props.shape,
    solution: levels,
    count: source ? 1 : 0,
    stale: props.stale,
    range: props.range,
    re: wave.re,
    im: wave.im,
    peak: props.peak,
    pointer: props.pointer,
    onPointer: props.onPointer,
    xTitle: props.xTitle,
  }
  return (
    <>
      {props.showWave && <WaveGraph {...common} mode="wave" head={head} xAxis={!props.showDensity} />}
      {props.showDensity && <WaveGraph {...common} mode="density" xAxis region={props.region} onRegion={(r) => props.onRegion(r)} bars={props.bars} />}
    </>
  )
}

/** Average position, energy and region: those that change are updated as time passes. */
function Values(props: {
  clock: Clock
  source: Source | null
  live: boolean
  stale: boolean
  radial: boolean
  energy: { name: string; value: number }
  staticPosition: number | null
  region: [number, number] | null
}) {
  const { clock, source, live, region } = props
  const t = useSyncExternalStore(live || region ? clock.subscribe : noSubscribe, clock.get)
  const d = useMemo(() => (source && (live || region) ? densityOf(waveAt(source, t)) : null), [source, t, live, region])
  const position = props.staticPosition ?? (d && source ? meanPosition(source.levels.x, d) : 0)
  const share = region && d && source ? regionProbability(source.levels.x, d, region[0], region[1]) : null
  return (
    <dl className={`wf-values ${props.stale ? 'wf-values--stale' : ''}`}>
      <div>
        <dt>{props.energy.name}</dt>
        <dd className="reading">{signed(props.energy.value, 3)} eV</dd>
      </div>
      <div>
        <dt>{props.radial ? 'Average distance ⟨r⟩' : 'Average position ⟨x⟩'}</dt>
        <dd className="reading">{signed(position, 3)} nm</dd>
      </div>
      {region && share !== null && (
        <>
          <div>
            <dt>Region</dt>
            <dd className="reading">
              {signed(region[0], 2)} to {signed(region[1], 2)} nm
            </dd>
          </div>
          <div>
            <dt>Probability in region</dt>
            <dd className="reading wf-values__share">{(100 * share).toFixed(1)}%</dd>
          </div>
        </>
      )}
    </dl>
  )
}

const noSubscribe = () => () => {}

function PlayButton({ clock, playing, pauseAt, onToggle }: { clock: Clock; playing: boolean; pauseAt: number | null; onToggle: () => void }) {
  // Only re-drawn when the pause point is reached, not every frame.
  const atEnd = useSyncExternalStore(clock.subscribe, () => pauseAt !== null && clock.get() >= pauseAt)
  return (
    <button type="button" className="button button--primary wf-play" onClick={onToggle} disabled={atEnd && !playing}>
      <span aria-hidden="true" className="wf-play__icon">
        {playing ? '❚❚' : '▶'}
      </span>
      {playing ? 'Pause' : 'Play'}
    </button>
  )
}

function RestartButton({ clock, onRestart }: { clock: Clock; onRestart: () => void }) {
  const atStart = useSyncExternalStore(clock.subscribe, () => clock.get() === 0)
  return (
    <button type="button" className="button" onClick={onRestart} disabled={atStart}>
      Restart
    </button>
  )
}

function TimeDisplay({ clock, rate, playing, stationary, pauseAt }: { clock: Clock; rate: number; playing: boolean; stationary: boolean; pauseAt: number | null }) {
  const t = useTime(clock)
  const left = pauseAt !== null && t >= pauseAt
  return (
    <span className="wf-time">
      {/* One level only changes its phase: |Ψ|² stays still, on purpose. */}
      {playing && stationary && <span className="wf-stationary">Stationary state</span>}
      {left && <span className="wf-stationary wf-left">Left the graph</span>}
      Time <span className="reading">{timeLabel(t, rate)}</span>
    </span>
  )
}

function Tabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const list: [Tab, string][] = [
    ['bound', 'Bound states'],
    ['mix', 'Superposition'],
  ]
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  return (
    <div className="wf-tabs" role="tablist" aria-label="Lab">
      {list.map(([t, label], i) => (
        <button
          key={t}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="tab"
          id={`wf-tab-${t}`}
          aria-selected={tab === t}
          aria-controls="wf-tab-panel"
          tabIndex={tab === t ? 0 : -1}
          className="wf-tab"
          onClick={() => onTab(t)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
            e.preventDefault()
            const j = (i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length
            onTab(list[j][0])
            refs.current[j]?.focus()
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** A value that turns true only after it has been true for `ms` (and false at once). */
function useDelayed(value: boolean, ms: number): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!value) return
    const id = setTimeout(() => setLate(true), ms)
    return () => {
      clearTimeout(id)
      setLate(false)
    }
  }, [value, ms])
  return value && late
}

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const on = () => setMatches(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return matches
}

/** Whether the element is on screen (the animation stops when it is scrolled away). */
function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setOn(entry.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return on
}

/**
 * An axis range that moves smoothly to its target over SETTLE ms. It jumps
 * when `still` is set (during a drag the target is already frozen; with
 * reduced motion there is no movement) or when the kind of potential changes.
 */
function useSettle(target: [number, number], kind: string, still: boolean): [number, number] {
  const [shown, setShown] = useState(target)
  const [shownKind, setShownKind] = useState(kind)
  // A new kind of potential: jump straight to its axes.
  if (shownKind !== kind) {
    setShownKind(kind)
    setShown(target)
  }
  const from = useRef(target)
  const t0 = target[0]
  const t1 = target[1]
  useEffect(() => {
    from.current = [t0, t1]
    // Only when the kind changes: the axes then jump instead of settling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])
  useEffect(() => {
    const goal: [number, number] = [t0, t1]
    let frame = 0
    if (still) {
      // Keep up with the target while still, so the settling starts from here.
      from.current = goal
      frame = requestAnimationFrame(() => setShown(goal))
      return () => cancelAnimationFrame(frame)
    }
    const start = from.current
    const began = performance.now()
    const tick = (now: number) => {
      const u = Math.min(1, (now - began) / SETTLE)
      const next = blendAxis(start, goal, 1 - (1 - u) ** 3)
      from.current = next
      setShown(next)
      if (u < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [t0, t1, still])
  return still || shownKind !== kind ? target : shown
}

function ViewSwitch({ view, onView }: { view: View; onView: (v: View) => void }) {
  const options: [View, string][] = [
    ['density', 'Probability density'],
    ['wave', 'Wavefunction'],
    ['both', 'Both'],
  ]
  return (
    <div className="wf-switch">
      <div className="wf-segmented" role="radiogroup" aria-label="Lower graph shows">
        {options.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={view === v} className="wf-segmented__option" onClick={() => onView(v)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The wavefunction graph's legend: each part with a sample of its line, turned on or off. */
function PartToggles({ parts, onParts }: { parts: WaveParts; onParts: (p: WaveParts) => void }) {
  const toggles: [keyof WaveParts, string, string, 'solid' | 'dashed' | 'dotted' | 'phase'][] = [
    ['re', 'Real part Re Ψ', '--q2', 'solid'],
    ['im', 'Imaginary part Im Ψ', '--q3', 'dashed'],
    ['abs', 'Magnitude |Ψ|', '--q5', 'dotted'],
    ['phase', 'Phase', '', 'phase'],
  ]
  return (
    <div className="wf-parts" role="group" aria-label="Parts of the wavefunction shown">
      {toggles.map(([k, label, color, style]) => (
        <label key={k} className="wf-part">
          <input type="checkbox" checked={parts[k]} onChange={(e) => onParts({ ...parts, [k]: e.target.checked })} />
          {style === 'phase' ? (
            <span className="wf-phase-key__wheel" aria-hidden="true" />
          ) : (
            <LineSample item={{ label, color, style, glow: true, width: style === 'dotted' ? 2.5 : 2 }} />
          )}
          <span>{label}</span>
        </label>
      ))}
    </div>
  )
}

function DrawTools(props: {
  tool: 'draw' | 'erase'
  onTool: (t: 'draw' | 'erase') => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onClear: () => void
}) {
  return (
    <div className="wf-draw-tools">
      <div className="wf-segmented" role="radiogroup" aria-label="Drawing tool">
        {(['draw', 'erase'] as const).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={props.tool === t} className="wf-segmented__option" onClick={() => props.onTool(t)}>
            {t === 'draw' ? 'Draw' : 'Erase'}
          </button>
        ))}
      </div>
      <div className="wf-draw-tools__row">
        <button type="button" className="button wf-small-button" onClick={props.onUndo} disabled={!props.canUndo}>
          Undo
        </button>
        <button type="button" className="button wf-small-button" onClick={props.onRedo} disabled={!props.canRedo}>
          Redo
        </button>
        <button type="button" className="button wf-small-button" onClick={props.onClear}>
          Clear all
        </button>
      </div>
    </div>
  )
}

/** Silent while loading except for one small line; speaks only on failure, in plain words. */
function SolverStatus({ status, error, onRetry }: { status: string; error: string | null; onRetry: () => void }) {
  if (status === 'failed')
    return (
      <div className="wf-status wf-status--failed" role="alert">
        <p>The solver could not be loaded, so levels for new settings cannot be found. Check the connection and try again.</p>
        <button type="button" className="button wf-small-button" onClick={onRetry}>
          Retry
        </button>
      </div>
    )
  if (error)
    return (
      <div className="wf-status wf-status--failed" role="alert">
        <p>These settings could not be solved. Try different values.</p>
      </div>
    )
  if (status === 'loading')
    return (
      <p className="wf-status wf-muted" aria-live="polite">
        Loading the solver
      </p>
    )
  return null
}

function HelpCard({ drawn, tab, onClose }: { drawn: boolean; tab: Tab; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="wf-help" id="wf-help" role="dialog" aria-label="Help" tabIndex={-1} ref={ref}>
      <ul>
        {drawn ? (
          <li>Drag on the upper graph to draw the potential. Undo, Redo and Clear all are on the right.</li>
        ) : (
          <li>Pick a potential on the right, then drag its handles on the graph or type numbers.</li>
        )}
        {tab === 'bound' ? (
          <li>Click a level, or use the arrow keys, to show its state.</li>
        ) : (
          <li>Choose a mix on the right, or click levels on the graph to add or remove them.</li>
        )}
        <li>Switch the lower graph between |Ψ|², Ψ, or both. Drag across |Ψ|² to choose a region.</li>
        <li>Measure many shows where the particle is found; Measure this one collapses Ψ.</li>
        <li>Play to watch time pass. Restart returns to 0 fs; Reset starts over.</li>
        <li>Space plays and pauses.</li>
      </ul>
      <button type="button" className="button wf-small-button" onClick={onClose}>
        Close
      </button>
    </div>
  )
}
