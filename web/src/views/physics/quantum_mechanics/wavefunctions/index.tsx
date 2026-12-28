import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import { activeLevels, superpose } from '@physics/quantum_mechanics/wavefunctions/src/animate'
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
import openingData from '@physics/quantum_mechanics/wavefunctions/src/opening.json'
import {
  clampSettings,
  defaultSettings,
  kindSpec,
  MASS,
  type SettingSpec,
  type Settings,
  shape as shapeOf,
} from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { LabHeader } from '../../../../common/LabHeader'
import '../../../../common/Lab.css'
import { readPalette, type Palette } from './draw'
import { Gallery, PotentialPicture } from './Gallery'
import { EnergyGraph, levelName, type WaveParts, WaveGraph } from './graphs'
import { type Handle, handlesFor } from './handles'
import { LineSample } from './Legend'
import {
  averagePosition,
  axisFor,
  blendAxis,
  displayRange,
  energyAxis,
  femtosecondsPerSecond,
  fromSaved,
  levelRow,
  MOST_LEVELS,
  rateLabel,
  regionProbability,
  settingsKey,
  signed,
  timeLabel,
  unlimited,
} from './solution'
import { type Solver, useSolver } from './useSolver'
import './Wavefunctions.css'

type View = 'density' | 'wave' | 'both'
const SPEEDS = [0.25, 0.5, 1, 2, 4]
const SPEED_NAMES = ['¼×', '½×', '1×', '2×', '4×']
/** Step moves time on by this share of one turn of the selected level. */
const STEP_SHARE = 1 / 16
/** A drawing first offers this many levels; "Show more" offers up to MOST_LEVELS. */
const DRAWN_FIRST = 10
/** Old results are dimmed only after this long (ms), so quick solves while dragging never flicker. */
const DIM_AFTER = 250
/** How long the axes take to settle after a drag (ms). */
const SETTLE = 300

const OPENING = fromSaved(openingData as never)
const OPENING_SETTINGS = clampSettings({ ...(openingData.settings as unknown as Settings) })
const PARTS: WaveParts = { re: true, im: true, abs: false, phase: false }

export default function WavefunctionsPage() {
  return <WavefunctionsLab />
}

/** The lab. `makeSolver` is for tests, which pass a stand-in for Python. */
export function WavefunctionsLab({ makeSolver }: { makeSolver?: () => Solver }) {
  // ---- The potential
  const [base, setBase] = useState<Settings>(OPENING_SETTINGS)
  const [drawing, setDrawing] = useState<History<Float64Array>>(() => startHistory(emptyDrawing()))
  const [stroke, setStroke] = useState<Stroke | null>(null)
  const [tool, setTool] = useState<'draw' | 'erase'>('draw')
  const [cursor, setCursor] = useState(COLUMNS / 2)
  const [drawnYet, setDrawnYet] = useState(false)
  const drawn = base.kind === 'drawn'
  const drawingValues = stroke?.values ?? drawing.present
  const settings = useMemo<Settings>(() => (drawn ? { ...base, points: toPoints(drawingValues) } : base), [base, drawn, drawingValues])

  // While a handle is dragged or a stroke drawn: quick solves, and still axes.
  const [dragging, setDragging] = useState(false)
  const { status, solution, error, retry } = useSolver(settings, dragging ? 'quick' : 'accurate', OPENING, makeSolver)
  const key = settingsKey(settings)
  const stale = solution.key !== key
  const dim = useDelayed(stale, DIM_AFTER)
  const shape = useMemo(() => shapeOf(settings), [settings])

  // ---- Levels
  const [level, setLevel] = useState(0)
  // The levels on offer: at most MOST_LEVELS for potentials with no end of
  // levels; a drawing starts with the lowest DRAWN_FIRST ("Show more" for the rest).
  const [moreDrawn, setMoreDrawn] = useState(false)
  const most = drawn && !moreDrawn ? DRAWN_FIRST : MOST_LEVELS
  const offered = unlimited(shape) ? Math.min(solution.bound, most) : solution.bound
  // The potential has changed and cannot be solved (the solver did not load,
  // or these settings failed): the old levels belong to another potential,
  // so they are hidden rather than dimmed.
  const orphan = stale && (status === 'failed' || error !== null)
  const n = orphan ? 0 : offered
  const lvl = Math.min(level, Math.max(0, n - 1))
  // If the selected level disappears, the highest remaining one is selected
  // (and stays selected when more levels come back).
  if (!stale && level > 0 && level >= n) setLevel(Math.max(0, n - 1))

  // ---- Time
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [speedIndex, setSpeedIndex] = useState(2)
  const energy = n > 0 ? solution.energies[lvl] : 1
  const rate = femtosecondsPerSecond(energy, SPEEDS[speedIndex])
  const rateRef = useRef(rate)
  const speedIndexRef = useRef(speedIndex)
  useEffect(() => {
    rateRef.current = rate
    speedIndexRef.current = speedIndex
  })
  const graphsRef = useRef<HTMLDivElement>(null)
  const onScreen = useOnScreen(graphsRef)
  useEffect(() => {
    // Stops when paused, off screen, or hidden (browsers do not run frames in hidden tabs).
    if (!playing || !onScreen) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      setT((v) => v + dt * rateRef.current)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, onScreen])
  const restart = useCallback(() => setT(0), [])
  const step = useCallback(() => {
    setPlaying(false)
    // One turn takes 4 s at normal speed, so a step is the same at every speed.
    setT((v) => v + STEP_SHARE * 4 * (rateRef.current / SPEEDS[speedIndexRef.current]))
  }, [])

  // ---- The state: one level now; superpositions (step 3) fill more amounts.
  const amounts = useMemo(() => {
    const cRe = new Float64Array(solution.bound)
    const cIm = new Float64Array(solution.bound)
    if (n > 0) cRe[lvl] = 1
    return { cRe, cIm, active: activeLevels(cRe, cIm) }
  }, [solution, lvl, n])
  const wave = useMemo(() => {
    const re = new Float64Array(solution.points)
    const im = new Float64Array(solution.points)
    superpose(solution, amounts.cRe, amounts.cIm, t, re, im, amounts.active)
    return { re, im }
  }, [solution, amounts, t])
  // A fixed vertical scale while playing: the largest |Psi| at any time.
  const peak = useMemo(() => {
    const sum = new Float64Array(solution.points)
    for (const j of amounts.active) {
      const row = levelRow(solution, j)
      const a = Math.hypot(amounts.cRe[j], amounts.cIm[j])
      for (let i = 0; i < solution.points; i++) sum[i] += a * Math.abs(row[i])
    }
    let m = 0
    for (let i = 0; i < sum.length; i++) m = Math.max(m, sum[i])
    return m || 1
  }, [solution, amounts])

  // ---- Axes: set by the potential, still while dragging, settling smoothly after.
  const targetRange = useMemo(() => displayRange(shape), [shape])
  const targetEnergy = useMemo(() => energyAxis(shape, settings, targetRange), [shape, settings, targetRange])
  const [frozen, setFrozen] = useState<{ range: [number, number]; energy: [number, number] } | null>(null)
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const range = useSettle(frozen?.range ?? targetRange, base.kind, frozen !== null || reduced)
  const axis = useSettle(frozen?.energy ?? targetEnergy, base.kind, frozen !== null || reduced)
  // Taller only when the selected level would be off the graph.
  const energyShown = axisFor(axis, n > 0 && !stale ? solution.energies[lvl] : null)

  // ---- View, region, pointer
  const [view, setView] = useState<View>('density')
  const [parts, setParts] = useState<WaveParts>(PARTS)
  const [region, setRegion] = useState<[number, number] | null>(null)
  const [pointer, setPointer] = useState<number | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const showDensity = view !== 'wave'
  const showWave = view !== 'density'
  const regionShare = useMemo(() => {
    if (!region || n === 0) return null
    const d = new Float64Array(solution.points)
    for (let i = 0; i < d.length; i++) d[i] = wave.re[i] ** 2 + wave.im[i] ** 2
    return regionProbability(solution.x, d, region[0], region[1])
  }, [region, n, solution, wave])

  // Colors, read once from tokens.css.
  const [palette, setPalette] = useState<Palette | null>(() => readPalette())
  useEffect(() => {
    // Draw again once the fonts have arrived, so the axis numbers use them.
    void document.fonts?.ready.then(() => setPalette(readPalette()))
  }, [])

  // ---- Changes. A new potential or level starts time again at 0 fs.
  const changeSettings = useCallback((next: Settings) => {
    setBase(clampSettings(next))
    setT(0)
  }, [])
  const chooseLevel = (next: number) => {
    if (n === 0) return
    setLevel(Math.max(0, Math.min(n - 1, next)))
    setT(0)
  }
  const chooseKind = (kind: string) => {
    setGalleryOpen(false)
    if (kind === base.kind) return
    setBase(kind === 'drawn' ? { kind: 'drawn', mass: base.mass } : defaultSettings(kind, Number(base.mass)))
    setMoreDrawn(false)
    setLevel(0)
    setRegion(null)
    setT(0)
  }
  const startDrag = () => {
    setFrozen({ range, energy: axis })
    setDragging(true)
  }
  const endDrag = () => {
    setFrozen(null)
    setDragging(false)
  }

  const specFor = (id: string) => (id === 'mass' ? MASS : kindSpec(base.kind).settings.find((s) => s.id === id)!)
  const roundTo = (spec: SettingSpec, v: number) => {
    const r = Math.round(v / spec.step) * spec.step
    return Number(r.toFixed(spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))))
  }
  const onHandle = (h: Handle, value: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') return startDrag()
    if (Number.isFinite(value)) changeSettings({ ...base, [h.id]: roundTo(specFor(h.id), value) })
    if (phase === 'end') endDrag()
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
      setT(0)
      endDrag()
    } else setStroke(strokeRef.current)
  }
  const drawUndo = () => setDrawing((h) => undo(h))
  const drawRedo = () => setDrawing((h) => redo(h))
  const clearAll = () => {
    setDrawing((h) => record(h, emptyDrawing()))
    setDrawnYet(false)
  }

  const reset = () => {
    setBase(OPENING_SETTINGS)
    setMoreDrawn(false)
    setDrawing(startHistory(emptyDrawing()))
    setDrawnYet(false)
    setTool('draw')
    setLevel(0)
    setView('density')
    setParts(PARTS)
    setRegion(null)
    setPlaying(false)
    setT(0)
    setSpeedIndex(2)
  }

  // Keys: Space plays and pauses unless typing; undo and redo while drawing.
  const drawingKeys = useRef({ drawn, undo: drawUndo, redo: drawRedo })
  useEffect(() => {
    drawingKeys.current = { drawn, undo: drawUndo, redo: drawRedo }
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
      if (typing || el?.closest('button, [role="slider"]')) return
      e.preventDefault()
      setPlaying((p) => !p)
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
        setDrawing((h) => record(h, nudge(h.present, cursor, (e.key === 'ArrowUp' ? 0.5 : -0.5) * big)))
        setDrawnYet(true)
        setT(0)
      } else if (e.key === 'PageUp') chooseLevel(lvl + 1)
      else if (e.key === 'PageDown') chooseLevel(lvl - 1)
      else return
      e.preventDefault()
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'PageUp') chooseLevel(lvl + 1)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'PageDown') chooseLevel(lvl - 1)
    else if (e.key === 'Home') chooseLevel(0)
    else if (e.key === 'End') chooseLevel(n - 1)
    else return
    e.preventDefault()
  }

  const xTitle = shape.radial ? 'Distance from the nucleus (nm)' : 'Position (nm)'
  const waveProps = {
    palette,
    parts,
    shape,
    solution,
    count: n,
    stale: dim || orphan,
    range,
    re: wave.re,
    im: wave.im,
    peak,
    pointer,
    onPointer: setPointer,
    xTitle,
  }

  return (
    <div className={`lab wf-lab wf-lab--${view}`} data-stale={stale} data-status={status}>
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
      {helpOpen && <HelpCard drawn={drawn} onClose={() => setHelpOpen(false)} />}
      {galleryOpen && <Gallery current={base.kind} onChoose={chooseKind} onClose={() => setGalleryOpen(false)} />}

      <main className="wf-lab__work">
        <div className="wf-graphs lab-dots" ref={graphsRef}>
          <EnergyGraph
            palette={palette}
            shape={shape}
            solution={solution}
            count={n}
            stale={dim || orphan}
            range={range}
            energy={energyShown}
            level={lvl}
            pointer={pointer}
            onPointer={setPointer}
            onPickLevel={chooseLevel}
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
          {showWave && <WaveGraph {...waveProps} mode="wave" head={<PartToggles parts={parts} onParts={setParts} />} xAxis={!showDensity} />}
          {showDensity && (
            <WaveGraph
              {...waveProps}
              mode="density"
              xAxis
              region={region}
              onRegion={(r) => setRegion(r)}
            />
          )}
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
              kindSpec(base.kind).settings.map((s) => (
                <NumberField key={`${base.kind}-${s.id}`} spec={s} value={Number(base[s.id])} onChange={(v) => changeSettings({ ...base, [s.id]: v })} />
              ))
            )}
            <NumberField spec={MASS} value={Number(base.mass)} onChange={(v) => changeSettings({ ...base, mass: v })} />
          </section>

          <section className="wf-section" aria-labelledby="wf-state-title">
            <h2 className="wf-section__title" id="wf-state-title">
              State
            </h2>
            {n > 0 ? (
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
            ) : orphan ? (
              <p className="wf-muted">No levels for these settings yet</p>
            ) : (
              <p className="wf-muted">No bound states</p>
            )}
            {n > 0 && unlimited(shape) && solution.bound > n && <p className="wf-note">The lowest {n} levels</p>}
            {n > 0 && drawn && solution.bound > DRAWN_FIRST && (
              <button type="button" className="button wf-small-button wf-more" aria-expanded={moreDrawn} onClick={() => setMoreDrawn((m) => !m)}>
                {moreDrawn ? 'Show fewer' : 'Show more'}
              </button>
            )}
            {n > 0 && !solution.complete && <p className="wf-note">Some levels close to the rim are not shown</p>}
          </section>

          <section className="wf-section" aria-labelledby="wf-values-title">
            <h2 className="wf-section__title" id="wf-values-title">
              Values
            </h2>
            {n > 0 && (
              <dl className={`wf-values ${dim ? 'wf-values--stale' : ''}`}>
                <div>
                  <dt>Energy {levelName(lvl)}</dt>
                  <dd className="reading">{signed(solution.energies[lvl], 3)} eV</dd>
                </div>
                <div>
                  <dt>{shape.radial ? 'Average distance ⟨r⟩' : 'Average position ⟨x⟩'}</dt>
                  <dd className="reading">{signed(averagePosition(solution, lvl), 3)} nm</dd>
                </div>
                {region && regionShare !== null && (
                  <>
                    <div>
                      <dt>Region</dt>
                      <dd className="reading">
                        {signed(region[0], 2)} to {signed(region[1], 2)} nm
                      </dd>
                    </div>
                    <div>
                      <dt>Probability in region</dt>
                      <dd className="reading wf-values__share">{(100 * regionShare).toFixed(1)}%</dd>
                    </div>
                  </>
                )}
              </dl>
            )}
            {n > 0 && showDensity && !region && <p className="wf-note">Drag across |Ψ|² to choose a region</p>}
            {region && (
              <button type="button" className="button wf-small-button" onClick={() => setRegion(null)}>
                Clear region
              </button>
            )}
          </section>
          <SolverStatus status={status} error={error} onRetry={retry} />
        </aside>
      </main>

      <footer className="lab-bar wf-bar">
        <button type="button" className="button button--primary wf-play" onClick={() => setPlaying((p) => !p)}>
          <span aria-hidden="true" className="wf-play__icon">
            {playing ? '❚❚' : '▶'}
          </span>
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="button" onClick={step}>
          Step
        </button>
        <button type="button" className="button" onClick={restart} disabled={t === 0}>
          Restart
        </button>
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
        <span className="wf-time">
          {/* One level only changes its phase: |Ψ|² stays still, on purpose. */}
          {playing && amounts.active.length === 1 && <span className="wf-stationary">Stationary state</span>}
          Time <span className="reading">{timeLabel(t, rate)}</span>
        </span>
      </footer>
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

/** A typed number with its unit. Values outside the range are brought back to it when the field is left. */
function NumberField({ spec, value, onChange }: { spec: SettingSpec; value: number; onChange: (v: number) => void }) {
  const decimals = spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? value.toFixed(decimals)
  const commit = (text: string) => {
    const v = Number(text.replace('−', '-'))
    if (text.trim() !== '' && Number.isFinite(v)) onChange(Math.min(spec.max, Math.max(spec.min, spec.integer ? Math.round(v) : v)))
    setDraft(null)
  }
  return (
    <label className="wf-field">
      <span className="wf-field__label">{spec.label}</span>
      <span className="wf-number">
        <input
          className="reading wf-number__input"
          type="text"
          inputMode="decimal"
          value={shown}
          onChange={(e) => {
            setDraft(e.target.value)
            const v = Number(e.target.value.replace('−', '-'))
            if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= spec.min && v <= spec.max && (!spec.integer || Number.isInteger(v))) onChange(v)
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(e.currentTarget.value)
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const next = Math.min(spec.max, Math.max(spec.min, value + (e.key === 'ArrowUp' ? 1 : -1) * spec.step * (e.shiftKey ? 10 : 1)))
              setDraft(null)
              onChange(Number(next.toFixed(decimals)))
            }
          }}
        />
        {spec.unit && <span className="wf-number__unit">{spec.unit}</span>}
      </span>
      <span className="visually-hidden">
        From {spec.min} to {spec.max} {spec.unit}
      </span>
    </label>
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

function HelpCard({ drawn, onClose }: { drawn: boolean; onClose: () => void }) {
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
        <li>Click a level, or use the arrow keys, to show its state.</li>
        <li>Switch the lower graph between |Ψ|², Ψ, or both.</li>
        <li>Drag across |Ψ|² to see the chance of finding the particle there.</li>
        <li>Play to watch time pass. Restart returns to 0 fs; Reset starts over.</li>
        <li>Space plays and pauses.</li>
      </ul>
      <button type="button" className="button wf-small-button" onClick={onClose}>
        Close
      </button>
    </div>
  )
}

