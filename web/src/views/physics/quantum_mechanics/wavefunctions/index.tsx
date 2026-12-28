import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { activeLevels, superpose } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import openingData from '@physics/quantum_mechanics/wavefunctions/src/opening.json'
import {
  clampSettings,
  defaultSettings,
  KINDS,
  kindSpec,
  MASS,
  type SettingSpec,
  type Settings,
  shape as shapeOf,
} from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { LabHeader } from '../../../../common/LabHeader'
import '../../../../common/Lab.css'
import { readPalette, type Palette } from './draw'
import { EnergyGraph, levelName, type WaveParts, WaveGraph } from './graphs'
import { LineSample } from './Legend'
import {
  averagePosition,
  displayRange,
  energyRange,
  femtosecondsPerSecond,
  fromSaved,
  levelRow,
  rateLabel,
  settingsKey,
  signed,
  timeLabel,
} from './solution'
import { useSolver } from './useSolver'
import './Wavefunctions.css'

type View = 'density' | 'wave' | 'both'
const SPEEDS = [0.25, 0.5, 1, 2, 4]
const SPEED_NAMES = ['¼×', '½×', '1×', '2×', '4×']
/** Step moves time on by this share of one turn of the selected level. */
const STEP_SHARE = 1 / 16

const OPENING = fromSaved(openingData as never)
const OPENING_SETTINGS = clampSettings({ ...(openingData.settings as unknown as Settings) })

export default function WavefunctionsLab() {
  const [settings, setSettings] = useState<Settings>(OPENING_SETTINGS)
  const { status, solution, error, retry } = useSolver(settings, 'accurate', OPENING)
  const key = settingsKey(settings)
  const stale = solution.key !== key
  const shape = useMemo(() => shapeOf(settings), [settings])
  const range = useMemo(() => displayRange(shape), [shape])

  const [level, setLevel] = useState(0)
  const n = solution.bound
  const lvl = Math.min(level, Math.max(0, n - 1))
  // If the selected level disappears, the highest remaining one is selected
  // (and stays selected when more levels come back).
  if (!stale && level > 0 && level >= n) setLevel(Math.max(0, n - 1))

  const [view, setView] = useState<View>('density')
  const [parts, setParts] = useState<WaveParts>({ re: true, im: true, abs: false, phase: false })

  // Time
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
  useEffect(() => {
    if (!playing) return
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
  }, [playing])
  const restart = useCallback(() => setT(0), [])
  const step = useCallback(() => {
    setPlaying(false)
    // One turn takes 4 s at normal speed, so a step is the same at every speed.
    setT((v) => v + STEP_SHARE * 4 * (rateRef.current / SPEEDS[speedIndexRef.current]))
  }, [])

  // The state: one level now; superpositions (step 3) fill more amounts.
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

  // Old levels stay in view (dimmed) until the new ones arrive.
  const energies = useMemo(() => energyRange(shape, solution.energies, range, Math.max(6, lvl + 4)), [shape, solution, range, lvl])

  // Colors, read once from tokens.css.
  const [palette, setPalette] = useState<Palette | null>(() => readPalette())
  useEffect(() => {
    // Draw again once the fonts have arrived, so the axis numbers use them.
    void document.fonts?.ready.then(() => setPalette(readPalette()))
  }, [])

  const [pointer, setPointer] = useState<number | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)

  // Space plays and pauses, unless typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return
      const el = e.target as HTMLElement | null
      if (el && (el.closest('input, select, textarea, button, [contenteditable="true"]') || el.isContentEditable)) return
      e.preventDefault()
      setPlaying((p) => !p)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const chooseLevel = (next: number) => {
    if (n === 0) return
    setLevel(Math.max(0, Math.min(n - 1, next)))
  }
  const onEnergyKey = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') chooseLevel(lvl + 1)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') chooseLevel(lvl - 1)
    else if (e.key === 'Home') chooseLevel(0)
    else if (e.key === 'End') chooseLevel(n - 1)
    else return
    e.preventDefault()
  }

  const changeSettings = (next: Settings) => setSettings(clampSettings(next))
  const xTitle = shape.radial ? 'Distance from the nucleus (nm)' : 'Position (nm)'
  const showDensity = view !== 'wave'
  const showWave = view !== 'density'

  return (
    <div className={`lab wf-lab wf-lab--${view}`}>
      <LabHeader
        title="Wavefunctions"
        end={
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
        }
      />
      {helpOpen && <HelpCard onClose={() => setHelpOpen(false)} />}

      <main className="wf-lab__work">
        <div className="wf-graphs lab-dots">
          <EnergyGraph
            palette={palette}
            shape={shape}
            solution={solution}
            stale={stale}
            range={range}
            energy={energies}
            level={lvl}
            pointer={pointer}
            onPointer={setPointer}
            onPickLevel={chooseLevel}
            onKeyDown={onEnergyKey}
            xAxis={false}
            xTitle={xTitle}
          />
          <ViewSwitch view={view} onView={setView} />
          {showWave && (
            <WaveGraph
              head={<PartToggles parts={parts} onParts={setParts} />}
              palette={palette}
              mode="wave"
              parts={parts}
              shape={shape}
              solution={solution}
              stale={stale}
              range={range}
              re={wave.re}
              im={wave.im}
              peak={peak}
              pointer={pointer}
              onPointer={setPointer}
              xAxis={!showDensity}
              xTitle={xTitle}
            />
          )}
          {showDensity && (
            <WaveGraph
              palette={palette}
              mode="density"
              parts={parts}
              shape={shape}
              solution={solution}
              stale={stale}
              range={range}
              re={wave.re}
              im={wave.im}
              peak={peak}
              pointer={pointer}
              onPointer={setPointer}
              xAxis
              xTitle={xTitle}
            />
          )}
        </div>

        <aside className="wf-panel" aria-label="Settings and values">
          <PotentialSection settings={settings} onChange={changeSettings} />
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
            ) : (
              <p className="wf-muted">No bound states</p>
            )}
          </section>
          <section className="wf-section" aria-labelledby="wf-values-title">
            <h2 className="wf-section__title" id="wf-values-title">
              Values
            </h2>
            {n > 0 && (
              <dl className={`wf-values ${stale ? 'wf-values--stale' : ''}`}>
                <div>
                  <dt>Energy {levelName(lvl)}</dt>
                  <dd className="reading">{signed(solution.energies[lvl], 3)} eV</dd>
                </div>
                <div>
                  <dt>{shape.radial ? 'Average distance ⟨r⟩' : 'Average position ⟨x⟩'}</dt>
                  <dd className="reading">{signed(averagePosition(solution, lvl), 3)} nm</dd>
                </div>
              </dl>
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
          Time <span className="reading">{timeLabel(t, rate)}</span>
        </span>
      </footer>
    </div>
  )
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
            <LineSample item={{ label, color, style, glow: true }} />
          )}
          <span>{label}</span>
        </label>
      ))}
    </div>
  )
}

function PotentialSection({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const spec = kindSpec(settings.kind)
  return (
    <section className="wf-section" aria-labelledby="wf-potential-title">
      <h2 className="wf-section__title" id="wf-potential-title">
        Potential
      </h2>
      <label className="wf-field">
        <span className="wf-field__label">Shape</span>
        <select className="wf-select" value={settings.kind} onChange={(e) => onChange(defaultSettings(e.target.value, Number(settings.mass)))}>
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      {spec.settings.map((s) => (
        <NumberField key={`${settings.kind}-${s.id}`} spec={s} value={Number(settings[s.id])} onChange={(v) => onChange({ ...settings, [s.id]: v })} />
      ))}
      <NumberField spec={MASS} value={Number(settings.mass)} onChange={(v) => onChange({ ...settings, mass: v })} />
    </section>
  )
}

/** A typed number with its unit. Values outside the range are brought back to it when the field is left. */
function NumberField({ spec, value, onChange }: { spec: SettingSpec; value: number; onChange: (v: number) => void }) {
  const decimals = spec.integer ? 0 : Math.max(0, -Math.floor(Math.log10(spec.step)))
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? value.toFixed(decimals)
  const commit = (text: string) => {
    const v = Number(text.replace('−', '-'))
    if (text.trim() !== '' && Number.isFinite(v)) onChange(Math.min(spec.max, Math.max(spec.min, v)))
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
          aria-describedby={undefined}
          onChange={(e) => {
            setDraft(e.target.value)
            const v = Number(e.target.value)
            if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= spec.min && v <= spec.max) onChange(v)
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

/** Silent while loading except for one small line; speaks only on failure. */
function SolverStatus({ status, error, onRetry }: { status: string; error: string | null; onRetry: () => void }) {
  if (status === 'failed')
    return (
      <div className="wf-status wf-status--failed" role="alert">
        <p>The solver could not start, so levels for new settings cannot be found.</p>
        <button type="button" className="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    )
  if (error)
    return (
      <div className="wf-status wf-status--failed" role="alert">
        <p>These settings could not be solved: {error}</p>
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

function HelpCard({ onClose }: { onClose: () => void }) {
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
        <li>Choose a potential and its settings on the right.</li>
        <li>Click a level in the energy graph, or use the arrows, to pick a state.</li>
        <li>Switch the lower graph between |Ψ|², Ψ, or both.</li>
        <li>Play to watch the state change in time; Restart returns to 0 fs.</li>
        <li>Point at a graph to read the values at that position.</li>
        <li>Space plays and pauses.</li>
      </ul>
      <button type="button" className="button" onClick={onClose}>
        Close
      </button>
    </div>
  )
}
