import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { activeLevels, density, type Levels, superpose } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import { type LoadTimings, type NDArray, type Progress, PythonRunner, pythonFiles } from '../../runners/python'
import { drawPlot, token } from './plot'
import { KINDS, MASS } from './settings'
import './page.css'

/*
 * A plain test page for step 1 of docs/quantum-lab-plan.md: Python in the
 * browser, and the solver. Not linked from anywhere; step 2 replaces it.
 */

const files = import.meta.glob('@physics/quantum_mechanics/wavefunctions/src/*.py', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

interface Solved {
  id: number
  kind: string
  n_states: number
  x: NDArray
  V: NDArray
  energies: NDArray
  psi: NDArray
  bound: number
  region: number[]
  view: number[]
  limit: number | null
  walls: boolean
  ms: number
}

interface StateOut {
  c_re: NDArray
  c_im: NDArray
  unrepresented: number
  unresolved: number
}

interface Speed {
  downloadBytes?: number
  networkBytes?: number
  fromCache?: boolean
  downloadMs?: number
  startMs?: number
  totalMs?: number
  quick?: { python: number; trip: number }
  accurate?: { python: number; trip: number }
  benchQuick?: { python: number; trip: number }
  benchAccurate?: { python: number; trip: number }
  dragMs?: number
  dragCount?: number
  frameMs?: number
  benchFrameMs?: number
  benchLevels?: number
  /** Solves of the barrier packet case (24 nm region) with 200, 300 and 400 box states. */
  benchSizes?: { n: number; python: number; trip: number }[]
}

const median = (a: number[]) => {
  const s = [...a].sort((p, q) => p - q)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}

const MAX_SHOWN = 20
const DRAW_WIDTH = 10 // nm
const DRAW_SAMPLES = 201
const DRAW_RANGE: [number, number] = [-20, 20] // eV

let sharedRunner: PythonRunner | null = null
function getRunner() {
  sharedRunner ??= new PythonRunner({ program: { files: pythonFiles(files), module: 'api' }, packages: ['numpy'] })
  return sharedRunner
}

function defaults(kind: string) {
  return Object.fromEntries((KINDS.find((k) => k.kind === kind)?.settings ?? []).map((s) => [s.name, s.value]))
}

export default function WavefunctionsTestPage() {
  const runner = getRunner()
  const [progress, setProgress] = useState<Progress | null>(runner.progress)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [kind, setKind] = useState('finite')
  const [values, setValues] = useState<Record<string, number>>(() => defaults('finite'))
  const [mass, setMass] = useState(1)
  const [drawing, setDrawing] = useState<Float64Array>(() => new Float64Array(DRAW_SAMPLES))
  const [solved, setSolved] = useState<Solved | null>(null)
  const [solveError, setSolveError] = useState<string | null>(null)
  const [level, setLevel] = useState(0)
  const [mix, setMix] = useState<StateOut | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>({})
  const drags = useRef<number[]>([])
  const frames = useRef<number[]>([])

  const upper = useRef<HTMLCanvasElement>(null)
  const lower = useRef<HTMLCanvasElement>(null)
  const drawCanvas = useRef<HTMLCanvasElement>(null)

  // Expose the numbers for automated checks (this is a test page).
  useEffect(() => {
    ;(window as unknown as { __speed: Speed }).__speed = speed
  }, [speed])

  const start = useCallback(() => {
    setLoadError(null)
    runner
      .load()
      .then((t: LoadTimings) => {
        setSpeed((s) => ({
          ...s,
          downloadBytes: t.downloadBytes,
          networkBytes: t.networkBytes,
          fromCache: t.networkBytes !== undefined && t.networkBytes < 0.01 * t.downloadBytes,
          downloadMs: t.downloadMs,
          startMs: t.startMs,
          totalMs: t.totalMs,
        }))
        setReady(true)
      })
      .catch((e: Error) => setLoadError(e.message))
  }, [runner])

  useEffect(() => {
    const off = runner.onProgress(setProgress)
    // Starting Python is the outside system this effect syncs with.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    start()
    return () => {
      off()
    }
  }, [runner, start])

  const settings = useCallback(
    (quality: 'quick' | 'accurate') => {
      const base: Record<string, unknown> = { kind, mass, quality, ...values }
      if (kind === 'drawn') {
        base.points = Array.from(drawing, (v, i) => [(i * DRAW_WIDTH) / (DRAW_SAMPLES - 1), v])
      }
      return base
    },
    [kind, mass, values, drawing],
  )

  const solve = useCallback(
    (quality: 'quick' | 'accurate', eventTime?: number) => {
      runner
        .call<Solved>('solve', [settings(quality) as never], 'solve')
        .then((r) => {
          if (r.status !== 'done') return
          setSolveError(null)
          setSolved(r.value)
          setSpeed((s) => ({ ...s, [quality]: { python: r.value.ms, trip: r.totalMs } }))
          if (eventTime !== undefined) {
            // The delay from the input to the result on screen: after the next paint.
            requestAnimationFrame(() => {
              drags.current = [...drags.current.slice(-19), performance.now() - eventTime]
              setSpeed((s) => ({ ...s, dragMs: median(drags.current), dragCount: drags.current.length }))
            })
          }
        })
        .catch((e: Error) => setSolveError(e.message))
    },
    [runner, settings],
  )

  // Solve accurately whenever the settings settle (and once Python is ready).
  const settled = useRef(solve)
  useEffect(() => {
    settled.current = solve
  })
  const [commit, setCommit] = useState(0)
  useEffect(() => {
    if (ready) settled.current('accurate')
  }, [ready, kind, mass, commit])

  // The mix of the first two levels, for play.
  useEffect(() => {
    if (!solved) return
    const n = Math.min(2, Math.max(1, solved.bound))
    runner
      .call<StateOut>('mix', [solved.id, n === 2 ? [1, 2] : [1], n === 2 ? [1, 1] : [1]], 'state')
      .then((r) => r.status === 'done' && setMix(r.value))
      .catch(() => setMix(null))
  }, [runner, solved])

  const levels: Levels | null = useMemo(
    () =>
      solved
        ? { energies: solved.energies.data as Float64Array, psi: solved.psi.data as Float64Array, points: solved.x.shape[0] }
        : null,
    [solved],
  )

  // Upper plot: the potential and its levels.
  useEffect(() => {
    const canvas = upper.current
    if (!canvas || !solved) return
    const x = solved.x.data
    const V = solved.V.data
    const [va, vb] = solved.view
    const E = solved.energies.data
    const bound = solved.bound
    let vmin = Infinity
    let vmax = -Infinity
    for (let i = 0; i < x.length; i++) {
      if (x[i] >= va && x[i] <= vb && Number.isFinite(V[i])) {
        vmin = Math.min(vmin, V[i])
        vmax = Math.max(vmax, V[i])
      }
    }
    // Between hard walls every level is bound: draw those below the top of
    // the visible potential (at least 3), and never more than MAX_SHOWN.
    let shown = bound > 0 ? Array.from(E.slice(0, bound)) : Array.from(E.slice(0, 5))
    if (solved.walls) shown = shown.filter((e, i) => i < 3 || e <= vmax)
    shown = shown.slice(0, MAX_SHOWN)
    const lo = Math.max(Math.min(vmin, shown[0]), shown[0] - 2 * Math.abs(shown[0]) - 1)
    const top = Math.max(solved.limit ?? -Infinity, shown.at(-1) ?? 0)
    const span = Math.max(top - lo, 1)
    drawPlot(canvas, {
      x,
      xRange: [va, vb],
      yRange: [lo - 0.08 * span, top + 0.15 * span],
      lines: [{ y: V, color: token('--text'), width: 1.5 }],
      levels: shown.map((e, i) => ({
        y: e,
        color: i === level ? token('--q1') : token('--control'),
        width: i === level ? 2 : 1,
        dash: bound > 0 ? [] : [4, 4],
      })),
      xLabel: 'nm',
      yLabel: 'Energy (eV)',
    })
  }, [solved, level])

  // Lower plot: the selected level, or the playing mix.
  const t = useRef(0)
  const drawLower = useCallback(() => {
    const canvas = lower.current
    if (!canvas || !solved || !levels) return
    const P = levels.points
    const x = solved.x.data
    const [va, vb] = solved.view
    if (playing && mix) {
      const re = new Float64Array(P)
      const im = new Float64Array(P)
      const d = new Float64Array(P)
      const cRe = mix.c_re.data as Float64Array
      const cIm = mix.c_im.data as Float64Array
      const t0 = performance.now()
      superpose(levels, cRe, cIm, t.current, re, im, activeLevels(cRe, cIm))
      density(re, im, d)
      frames.current = [...frames.current.slice(-59), performance.now() - t0]
      let peak = 0
      for (let i = 0; i < P; i++) peak = Math.max(peak, d[i], Math.abs(re[i]), Math.abs(im[i]))
      drawPlot(canvas, {
        x,
        xRange: [va, vb],
        yRange: [-peak * 1.05, peak * 1.05],
        lines: [
          { y: re, color: token('--q2'), width: 1.25 },
          { y: im, color: token('--q3'), width: 1.25 },
          { y: d, color: token('--q1'), width: 2 },
        ],
        xLabel: 'nm',
        yLabel: `ψ₁ + ψ₂ at ${t.current.toFixed(1)} fs   |Ψ|² amber, Re Ψ cyan, Im Ψ coral`,
      })
    } else {
      const n = Math.min(level, solved.n_states - 1)
      const row = levels.psi.subarray(n * P, (n + 1) * P)
      let peak = 0
      for (let i = 0; i < P; i++) peak = Math.max(peak, Math.abs(row[i]))
      drawPlot(canvas, {
        x,
        xRange: [va, vb],
        yRange: [-peak * 1.05, peak * 1.05],
        lines: [{ y: row, color: token('--q1'), width: 2 }],
        levels: [{ y: 0, color: token('--line') }],
        xLabel: 'nm',
        yLabel: `Level ${n + 1}, ψ (real), E = ${levels.energies[n].toFixed(4)} eV`,
      })
    }
  }, [solved, levels, playing, mix, level])

  useEffect(() => {
    drawLower()
  }, [drawLower])

  useEffect(() => {
    if (!playing || !mix || !levels) return
    const E = levels.energies
    // About 3 seconds per sloshing period.
    const period = solved && solved.bound >= 2 ? (2 * Math.PI * 0.6582119569) / (E[1] - E[0]) : 1
    const fsPerMs = period / 3000
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      t.current += (now - last) * fsPerMs
      last = now
      drawLower()
      if (frames.current.length >= 10) setSpeed((s) => ({ ...s, frameMs: frames.current.reduce((a, b) => a + b, 0) / frames.current.length }))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, mix, levels, solved, drawLower])

  // The drawing area.
  useEffect(() => {
    const canvas = drawCanvas.current
    if (!canvas || kind !== 'drawn') return
    const x = Float64Array.from({ length: DRAW_SAMPLES }, (_, i) => (i * DRAW_WIDTH) / (DRAW_SAMPLES - 1))
    drawPlot(canvas, {
      x,
      xRange: [0, DRAW_WIDTH],
      yRange: DRAW_RANGE,
      lines: [{ y: drawing, color: token('--text'), width: 2 }],
      levels: [{ y: 0, color: token('--line') }],
      xLabel: 'nm',
      yLabel: 'Draw V (eV)',
    })
  }, [drawing, kind])

  const lastDraw = useRef<number | null>(null)
  const onDraw = (e: React.PointerEvent<HTMLCanvasElement>, kindOfEvent: 'down' | 'move') => {
    if (kindOfEvent === 'move' && e.buttons === 0) return
    const canvas = e.currentTarget
    const r = canvas.getBoundingClientRect()
    const pad = { l: 52, r: 12, t: 10, b: 28 }
    const fx = (e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r)
    const fy = (e.clientY - r.top - pad.t) / (r.height - pad.t - pad.b)
    const i = Math.round(Math.max(0, Math.min(1, fx)) * (DRAW_SAMPLES - 1))
    const v = DRAW_RANGE[1] - Math.max(0, Math.min(1, fy)) * (DRAW_RANGE[1] - DRAW_RANGE[0])
    const next = drawing.slice()
    const from = lastDraw.current ?? i
    const [a, b] = from <= i ? [from, i] : [i, from]
    for (let k = a; k <= b; k++) next[k] = v // each position has one energy
    lastDraw.current = i
    setDrawing(next)
    const settingsNow = { kind: 'drawn', mass, quality: 'quick', points: Array.from(next, (q, k) => [(k * DRAW_WIDTH) / (DRAW_SAMPLES - 1), q]) }
    const eventTime = e.timeStamp
    runner
      .call<Solved>('solve', [settingsNow as never], 'solve')
      .then((res) => {
        if (res.status !== 'done') return
        setSolved(res.value)
        setSpeed((s) => ({ ...s, quick: { python: res.value.ms, trip: res.totalMs } }))
        requestAnimationFrame(() => {
          drags.current = [...drags.current.slice(-19), performance.now() - eventTime]
          setSpeed((s) => ({ ...s, dragMs: median(drags.current), dragCount: drags.current.length }))
        })
      })
      .catch((err: Error) => setSolveError(err.message))
  }

  const benchmark = async () => {
    const run = async (quality: 'quick' | 'accurate') => {
      const py: number[] = []
      const trip: number[] = []
      for (let k = 0; k < 10; k++) {
        const r = await runner.call<Solved>('solve', [settings(quality) as never], 'bench')
        if (r.status === 'done') {
          py.push(r.value.ms)
          trip.push(r.totalMs)
        }
      }
      return { python: median(py), trip: median(trip) }
    }
    const benchQuick = await run('quick')
    const benchAccurate = await run('accurate')
    // Animation with every level of the accurate solve in use.
    const r = await runner.call<Solved>('solve', [settings('accurate') as never], 'bench')
    let benchFrameMs: number | undefined
    let benchLevels: number | undefined
    if (r.status === 'done') {
      const lv: Levels = { energies: r.value.energies.data as Float64Array, psi: r.value.psi.data as Float64Array, points: r.value.x.shape[0] }
      const N = lv.energies.length
      const cRe = new Float64Array(N).fill(1 / Math.sqrt(N))
      const cIm = new Float64Array(N)
      const re = new Float64Array(lv.points)
      const im = new Float64Array(lv.points)
      const active = activeLevels(cRe, cIm)
      for (let k = 0; k < 20; k++) superpose(lv, cRe, cIm, k, re, im, active)
      const t0 = performance.now()
      for (let k = 0; k < 200; k++) superpose(lv, cRe, cIm, k * 0.02, re, im, active)
      benchFrameMs = (performance.now() - t0) / 200
      benchLevels = N
    }
    // Larger solves, for packets (step 4): a barrier with a 24 nm region.
    const benchSizes: { n: number; python: number; trip: number }[] = []
    for (const n of [200, 300, 400]) {
      const py: number[] = []
      const trip: number[] = []
      for (let k = 0; k < 6; k++) {
        const res = await runner.call<Solved>('solve', [{ kind: 'barrier', height: 6, width: 0.2, view: 4, quality: n } as never], 'bench')
        if (res.status === 'done' && k > 0) {
          py.push(res.value.ms)
          trip.push(res.totalMs)
        }
      }
      benchSizes.push({ n, python: median(py), trip: median(trip) })
    }
    setSpeed((s) => ({ ...s, benchQuick, benchAccurate, benchFrameMs, benchLevels, benchSizes }))
  }

  const kindInfo = KINDS.find((k) => k.kind === kind)!
  const fmt = (v: number | undefined, digits = 1, unit = 'ms') => (v === undefined || Number.isNaN(v) ? '–' : `${v.toFixed(digits)} ${unit}`)

  return (
    <main className="wf-test">
      <header className="wf-test__head">
        <h1 id="page-title" tabIndex={-1}>
          Wavefunctions: solver test
        </h1>
        <p className="wf-test__status" role="status">
          {loadError ? (
            <>
              {loadError}{' '}
              <button type="button" className="button" onClick={start}>
                Try again
              </button>
            </>
          ) : ready ? (
            'Python is ready.'
          ) : (
            (progress?.label ?? 'Starting…')
          )}
        </p>
      </header>

      <section className="wf-test__controls" aria-label="Potential">
        <label>
          Potential{' '}
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value)
              setValues(defaults(e.target.value))
              setLevel(0)
            }}
          >
            {KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        {[...kindInfo.settings, MASS].map((s) => {
          const value = s.name === 'mass' ? mass : (values[s.name] ?? s.value)
          const set = (v: number) => (s.name === 'mass' ? setMass(v) : setValues((old) => ({ ...old, [s.name]: v })))
          return (
            <label key={s.name} className="wf-test__setting">
              <span>
                {s.label} <span className="reading">{value}</span> {s.unit}
              </span>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={value}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  set(v)
                  if (s.name !== 'mass' && ready) {
                    // Quick solve while dragging, with the new value.
                    const next = { kind, mass, quality: 'quick', ...values, [s.name]: v }
                    const eventTime = e.timeStamp
                    runner
                      .call<Solved>('solve', [next as never], 'solve')
                      .then((r) => {
                        if (r.status !== 'done') return
                        setSolveError(null)
                        setSolved(r.value)
                        setSpeed((sp) => ({ ...sp, quick: { python: r.value.ms, trip: r.totalMs } }))
                        requestAnimationFrame(() => {
                          drags.current = [...drags.current.slice(-19), performance.now() - eventTime]
                          setSpeed((sp) => ({ ...sp, dragMs: median(drags.current), dragCount: drags.current.length }))
                        })
                      })
                      .catch((err: Error) => setSolveError(err.message))
                  }
                }}
                onPointerUp={() => setCommit((c) => c + 1)}
                onKeyUp={() => setCommit((c) => c + 1)}
              />
            </label>
          )
        })}
      </section>

      {kind === 'drawn' && (
        <canvas
          ref={drawCanvas}
          className="wf-test__draw"
          aria-label="Draw the potential with the mouse"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            lastDraw.current = null
            onDraw(e, 'down')
          }}
          onPointerMove={(e) => onDraw(e, 'move')}
          onPointerUp={() => {
            lastDraw.current = null
            setCommit((c) => c + 1)
          }}
        />
      )}

      {solveError && <p className="wf-test__error">{solveError}</p>}

      <section className="wf-test__plots" aria-label="Results">
        <canvas ref={upper} className="wf-test__plot" aria-label="Potential and energy levels" />
        <div className="wf-test__row">
          <label>
            Level{' '}
            <input
              type="number"
              min={1}
              max={solved ? Math.max(1, solved.bound) : 1}
              value={level + 1}
              onChange={(e) => setLevel(Math.max(0, Number(e.target.value) - 1))}
            />
          </label>
          <span className="reading">
            {solved
              ? solved.bound > 0
                ? `${solved.bound} bound level${solved.bound === 1 ? '' : 's'}${solved.walls && solved.bound > MAX_SHOWN ? ` (the lowest are drawn)` : ''}, ${solved.n_states} box states`
                : 'No bound levels: the dashed lines are levels of the surrounding box'
              : ''}
          </span>
          <button type="button" className="button" disabled={!mix} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play ψ₁ + ψ₂'}
          </button>
        </div>
        <canvas ref={lower} className="wf-test__plot" aria-label="Wavefunction" />
      </section>

      <section className="wf-test__speed" aria-label="Speed">
        <h2>Speed</h2>
        <dl>
          <dt>Download</dt>
          <dd className="reading">
            {speed.downloadBytes ? `${(speed.downloadBytes / 1e6).toFixed(1)} MB` : '–'}
            {speed.networkBytes !== undefined && ` (${(speed.networkBytes / 1e6).toFixed(1)} MB over the network${speed.fromCache ? ', from the browser cache' : ''})`}
            {` in ${fmt(speed.downloadMs, 0)}`}
          </dd>
          <dt>Start-up after download</dt>
          <dd className="reading">{fmt(speed.startMs, 0)} (ready {fmt(speed.totalMs, 0)} after the page asked)</dd>
          <dt>Quick solve (last)</dt>
          <dd className="reading">
            {fmt(speed.quick?.python)} in Python, {fmt(speed.quick?.trip)} round trip
          </dd>
          <dt>Accurate solve (last)</dt>
          <dd className="reading">
            {fmt(speed.accurate?.python)} in Python, {fmt(speed.accurate?.trip)} round trip
          </dd>
          <dt>Measured, median of 10</dt>
          <dd className="reading">
            quick {fmt(speed.benchQuick?.python)} / {fmt(speed.benchQuick?.trip)}, accurate {fmt(speed.benchAccurate?.python)} /{' '}
            {fmt(speed.benchAccurate?.trip)}
          </dd>
          <dt>Barrier, 24 nm region</dt>
          <dd className="reading">
            {speed.benchSizes ? speed.benchSizes.map((b) => `${b.n} states ${b.python.toFixed(0)} / ${b.trip.toFixed(0)} ms`).join(', ') : '–'}
          </dd>
          <dt>Drag to result</dt>
          <dd className="reading">
            {fmt(speed.dragMs, 0)} {speed.dragCount ? `(median of the last ${speed.dragCount})` : ''}
          </dd>
          <dt>Animation per frame</dt>
          <dd className="reading">
            {fmt(speed.frameMs, 3)} playing
            {speed.benchFrameMs !== undefined && `, ${speed.benchFrameMs.toFixed(3)} ms with all ${speed.benchLevels} levels`}
          </dd>
        </dl>
        <button type="button" className="button" disabled={!ready} onClick={() => void benchmark()}>
          Measure solve and animation times
        </button>
      </section>
    </main>
  )
}
