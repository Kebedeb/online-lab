/**
 * Controls shared by the lab's tabs: the tab list, play and time, the view
 * switch and the wavefunction's part switches, drawing tools, values and the
 * solver's status.
 */
import { useMemo, useRef, useSyncExternalStore } from 'react'
import { LineSample } from './Legend'
import type { WaveParts } from './graphs'
import { type Clock, densityOf, type Source, useTime, waveAt } from './live'
import { averagePosition as meanPosition } from '@physics/quantum_mechanics/wavefunctions/src/mix'
import { regionProbability, signed, timeLabel } from './solution'

export type View = 'density' | 'wave' | 'both'
export type Tab = 'bound' | 'mix' | 'moving'
export const SPEEDS = [0.25, 0.5, 1, 2, 4]
export const SPEED_NAMES = ['¼×', '½×', '1×', '2×', '4×']
/** Step moves time on by this share of the 4-second cycle at normal speed. */
export const STEP_SHARE = 1 / 16
/** Old results are dimmed only after this long (ms), so quick solves while dragging never flicker. */
export const DIM_AFTER = 250
/** With Re Ψ or Im Ψ shown, no level turns more often than this per second. */
export const MOST_TURNS = 4
/** A narrow hump after a measurement: its width as a share of the visible graph (as in free.py). */
export const HUMP_SHARE = 0.02
/** After a measurement, 1 s on screen at normal speed is this many spreading times of the hump
 * (slow enough to watch it spread: its width doubles after about 2.3 s, triples after about 3.8 s). */
export const SPREADS_PER_SECOND = 0.75
/** ...and "Left the graph" never comes sooner than this many seconds at normal speed. */
export const LEAST_WATCH = 6
/** Bins for the measurement bars across the visible graph. */
export const BINS = 60

/** Average position, energy and region: those that change are updated as time passes. */
export function Values(props: {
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

export function PlayButton({ clock, playing, pauseAt, onToggle, disabled = false }: { clock: Clock; playing: boolean; pauseAt: number | null; onToggle: () => void; disabled?: boolean }) {
  // Only re-drawn when the pause point is reached, not every frame.
  const atEnd = useSyncExternalStore(clock.subscribe, () => pauseAt !== null && clock.get() >= pauseAt)
  return (
    <button type="button" className="button button--primary wf-play" onClick={onToggle} disabled={(atEnd || disabled) && !playing}>
      <span aria-hidden="true" className="wf-play__icon">
        {playing ? '❚❚' : '▶'}
      </span>
      {playing ? 'Pause' : 'Play'}
    </button>
  )
}

export function RestartButton({ clock, onRestart }: { clock: Clock; onRestart: () => void }) {
  const atStart = useSyncExternalStore(clock.subscribe, () => clock.get() === 0)
  return (
    <button type="button" className="button" onClick={onRestart} disabled={atStart}>
      Restart
    </button>
  )
}

export function TimeDisplay({
  clock,
  rate,
  playing,
  stationary,
  pauseAt,
  ended = null,
}: {
  clock: Clock
  rate: number
  playing: boolean
  stationary: boolean
  pauseAt: number | null
  /** Said once the run has ended (in place of "Left the graph" at pauseAt). */
  ended?: string | null
}) {
  const t = useTime(clock)
  const left = ended ?? (pauseAt !== null && t >= pauseAt ? 'Left the graph' : null)
  return (
    <span className="wf-time">
      {/* One level only changes its phase: |Ψ|² stays still, on purpose. */}
      {playing && stationary && <span className="wf-stationary">Stationary state</span>}
      {left && <span className="wf-stationary wf-left">{left}</span>}
      Time <span className="reading">{timeLabel(t, rate)}</span>
    </span>
  )
}

export function Tabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const list: [Tab, string][] = [
    ['bound', 'Bound states'],
    ['mix', 'Superposition'],
    ['moving', 'Moving particle'],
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
          aria-controls={t === 'moving' ? 'wf-moving-panel' : 'wf-tab-panel'}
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

export function ViewSwitch({ view, onView }: { view: View; onView: (v: View) => void }) {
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
export function PartToggles({ parts, onParts }: { parts: WaveParts; onParts: (p: WaveParts) => void }) {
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

export function DrawTools(props: {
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

/**
 * Silent while loading except for one small line (with the amount downloaded
 * while downloading, e.g. "4.1 of 16.4 MB"); speaks only on failure, in plain words.
 */
export function SolverStatus({ status, error, onRetry, downloaded = '' }: { status: string; error: string | null; onRetry: () => void; downloaded?: string }) {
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
        Loading the solver{downloaded ? `: ${downloaded}` : ''}
      </p>
    )
  return null
}
