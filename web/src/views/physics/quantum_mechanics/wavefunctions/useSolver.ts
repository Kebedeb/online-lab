import { useCallback, useEffect, useRef, useState } from 'react'
import { type Progress, PythonRunner, pythonFiles } from '../../../../runners/python'
import type { Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { fromSolver, type Solution, type SolveAnswer, settingsKey } from './solution'

/** The part of PythonRunner the lab uses; tests pass a stand-in. */
export type Solver = Pick<PythonRunner, 'load' | 'call' | 'onProgress'>

const files = import.meta.glob('@physics/quantum_mechanics/wavefunctions/src/*.py', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Bytes as megabytes with one decimal, as the loading line shows them. */
function megabytes(bytes: number) {
  return (bytes / 1e6).toFixed(1)
}

let shared: PythonRunner | null = null

/** One runner for the whole visit: coming back to the lab does not load Python again. */
export function defaultSolver(): Solver {
  shared ??= new PythonRunner({ program: { files: pythonFiles(files), module: 'api' }, packages: ['numpy'] })
  return shared
}

export type SolverStatus = 'loading' | 'ready' | 'failed'

export interface SolverState<S extends Solution = Solution> {
  status: SolverStatus
  /** Share of the download done, 0 to 1, while loading. */
  progress: number
  /** While the solver downloads, how much has arrived, e.g. "4.1 of 16.4 MB"; '' otherwise. The lab's own wording: it never names Python. */
  downloaded: string
  /** The newest solution received (starts as the saved opening example). */
  solution: S
  /** A message when solving the current settings failed (null otherwise, also while they are being solved). */
  error: string | null
  retry: () => void
  /** Calls another solver function once it has loaded (null while not ready). Resolves with null when a newer call replaced it. */
  request: (<T>(fn: string, args: unknown[], lane: string) => Promise<T | null>) | null
}

/** Which solver function to call, and how its answer becomes a solution (by default api.solve). */
export interface SolveWith<S extends Solution> {
  fn: string
  lane: string
  convert: (key: string, value: unknown, quality: 'quick' | 'accurate') => S
  /** Solve the opening's settings again once Python has loaded (its saved copy lacks something the page needs). */
  resolveOpening?: boolean
}

const SOLVE: SolveWith<Solution> = { fn: 'solve', lane: 'solve', convert: (key, value) => fromSolver(key, value as SolveAnswer) }

/**
 * Starts the solver in the background and solves the newest settings. While
 * the visitor drags, quick solves run; on release, an accurate one. Older
 * requests are dropped (the newest wins).
 */
export function useSolver<S extends Solution = Solution>(
  settings: Settings,
  quality: 'quick' | 'accurate',
  opening: S,
  makeSolver: () => Solver = defaultSolver,
  /** Levels known without solving (hydrogen): no solve is asked for while it is given. */
  exact: S | null = null,
  using: SolveWith<S> = SOLVE as unknown as SolveWith<S>,
): SolverState<S> {
  const solver = useRef<Solver | null>(null)
  const [status, setStatus] = useState<SolverStatus>('loading')
  const [progress, setProgress] = useState(0)
  const [downloaded, setDownloaded] = useState('')
  const [solution, setSolution] = useState<S>(opening)
  // The settings whose solve failed, so an old failure is not shown for new settings.
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const s = (solver.current ??= makeSolver())
    let alive = true
    const off = s.onProgress((p: Progress) => {
      if (!alive) return
      setProgress(p.total > 0 ? Math.min(1, p.loaded / p.total) : 0)
      setDownloaded(p.stage === 'download' && p.total > 0 ? `${megabytes(p.loaded)} of ${megabytes(p.total)} MB` : '')
    })
    // Start after the first picture is on screen.
    const timer = setTimeout(() => {
      s.load().then(
        () => alive && setStatus('ready'),
        () => alive && setStatus('failed'),
      )
    }, 0)
    return () => {
      alive = false
      clearTimeout(timer)
      off()
    }
  }, [makeSolver, attempt])

  const key = settingsKey(settings)
  // What is on screen: its request number and quality. A result is shown only
  // if it is newer than that, so while dragging every finished quick solve
  // appears, and a late answer never replaces a newer one.
  const shown = useRef({ seq: 0 })
  // The last request: the same settings are not asked for twice (an accurate
  // answer also serves for quick).
  const asked = useRef({ key: using.resolveOpening ? '' : opening.key, quality: 'accurate' as 'quick' | 'accurate' })
  const nextSeq = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (exact || status !== 'ready' || !solver.current) return
    const last = asked.current
    if (key === last.key && (last.quality === 'accurate' || quality === 'quick')) return
    asked.current = { key, quality }
    const seq = ++nextSeq.current
    solver.current
      .call<unknown>(using.fn, [{ ...settings, quality } as never], using.lane)
      .then((r) => {
        if (!mounted.current || r.status !== 'done' || seq < shown.current.seq) return
        shown.current = { seq }
        setFailed(null)
        setSolution(using.convert(key, r.value, quality))
      })
      .catch((e: Error) => {
        if (mounted.current && seq >= shown.current.seq) setFailed({ key, message: e.message })
      })
    // settings is represented by key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, key, quality, exact])

  const retry = useCallback(() => {
    setStatus('loading')
    setProgress(0)
    setAttempt((a) => a + 1)
  }, [])

  const request = useCallback(
    <T,>(fn: string, args: unknown[], lane: string): Promise<T | null> =>
      solver.current
        ? solver.current.call<T>(fn, args as never, lane).then((r) => (r.status === 'done' ? (r.value as T) : null))
        : Promise.reject(new Error('The solver is not ready.')),
    [],
  )
  if (exact) return { status, progress, downloaded, solution: exact, error: null, retry, request: status === 'ready' ? request : null }
  const error = failed !== null && failed.key === key ? failed.message : null
  return { status, progress, downloaded, solution, error, retry, request: status === 'ready' ? request : null }
}
