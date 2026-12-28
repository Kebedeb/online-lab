import type { FromWorker, LoadOptions, LoadTimings, PyValue, PythonProgram, Stage, ToWorker } from './protocol'

/**
 * The page's side of the Python runner. See ./index.ts for how a simulation
 * uses it.
 */

/** Anything that can carry messages to a host: a Worker, or a MessagePort in tests. */
export interface Channel {
  postMessage(message: ToWorker, transfer?: Transferable[]): void
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null
  terminate?: () => void
  close?: () => void
}

export interface Progress {
  stage: Stage
  /** A short label for visitors, e.g. "Downloading Python: 4.1 of 15.9 MB". */
  label: string
  loaded: number
  total: number
}

const STAGE_LABEL: Record<Stage, string> = {
  download: 'Downloading Python',
  start: 'Starting Python',
  packages: 'Loading NumPy',
  program: 'Loading the program',
  ready: 'Ready',
}

function mb(n: number) {
  return (n / 1e6).toFixed(1)
}

export function progressLabel(stage: Stage, loaded: number, total: number): string {
  if (stage === 'download' && total > 0) return `${STAGE_LABEL.download}: ${mb(loaded)} of ${mb(total)} MB`
  return STAGE_LABEL[stage]
}

/** An error raised in Python, or a problem reaching it. `message` is short enough to show. */
export class PythonError extends Error {
  readonly pythonType: string | null
  readonly detail: string
  constructor(message: string, pythonType: string | null = null, detail = '') {
    super(message)
    this.name = 'PythonError'
    this.pythonType = pythonType
    this.detail = detail
  }
}

export type CallResult<T> =
  | { status: 'done'; value: T; /** time spent in Python, ms */ ms: number; /** round trip, ms */ totalMs: number }
  | { status: 'skipped' }

interface Pending {
  fn: string
  args: PyValue[]
  resolve: (r: CallResult<never>) => void
  reject: (e: Error) => void
}

interface Lane {
  running: boolean
  waiting: Pending | null
}

export interface RunnerOptions {
  program: PythonProgram
  /** Python packages to load from the site, e.g. ['numpy']. */
  packages?: string[]
  /** Makes the channel to a host. Default: a new Web Worker running worker.ts. */
  connect?: () => Channel
  /** Default: <site base>pyodide/ on this site. */
  load?: Partial<Pick<LoadOptions, 'indexURL' | 'sizes' | 'packageCacheDir'>>
}

export class PythonRunner {
  private readonly options: RunnerOptions
  private channel: Channel | null = null
  private loadPromise: Promise<LoadTimings> | null = null
  private listeners = new Set<(p: Progress) => void>()
  private nextId = 1
  private calls = new Map<number, { resolve: (m: FromWorker) => void; started: number }>()
  private lanes = new Map<string, Lane>()
  private lastProgress: Progress | null = null

  constructor(options: RunnerOptions) {
    this.options = options
  }

  /** The latest loading progress, or null before loading starts. */
  get progress(): Progress | null {
    return this.lastProgress
  }

  onProgress(listener: (p: Progress) => void): () => void {
    this.listeners.add(listener)
    if (this.lastProgress) listener(this.lastProgress)
    return () => this.listeners.delete(listener)
  }

  /**
   * Starts Python if it has not started. Safe to call many times. If loading
   * fails, the promise rejects with a PythonError; calling load() again retries
   * with a fresh worker.
   */
  load(): Promise<LoadTimings> {
    if (this.loadPromise) return this.loadPromise
    this.loadPromise = this.startLoad().catch((e: Error) => {
      this.loadPromise = null
      this.disconnect()
      throw e instanceof PythonError ? e : new PythonError(e.message)
    })
    return this.loadPromise
  }

  private async startLoad(): Promise<LoadTimings> {
    const defaults: Partial<Awaited<ReturnType<typeof siteDefaults>>> = this.options.load?.indexURL ? {} : await siteDefaults()
    const options: LoadOptions = {
      indexURL: this.options.load?.indexURL ?? defaults.indexURL!,
      sizes: this.options.load?.sizes ?? defaults.sizes,
      packageCacheDir: this.options.load?.packageCacheDir,
      packages: this.options.packages ?? [],
      program: this.options.program,
    }
    const channel = (this.options.connect ?? defaultConnect)()
    this.channel = channel
    return new Promise<LoadTimings>((resolve, reject) => {
      channel.onmessage = (e) => {
        const m = e.data
        if (m.type === 'progress') {
          this.lastProgress = { stage: m.stage, loaded: m.loaded, total: m.total, label: progressLabel(m.stage, m.loaded, m.total) }
          this.listeners.forEach((l) => l(this.lastProgress!))
        } else if (m.type === 'ready') {
          resolve(m.timings)
        } else if (m.type === 'load-error') {
          reject(new PythonError(`Python could not start. ${m.message}`))
        } else {
          const call = this.calls.get(m.id)
          if (call) {
            this.calls.delete(m.id)
            call.resolve(m)
          }
        }
      }
      if ('onerror' in channel) {
        let ready = false
        void Promise.resolve().then(() => this.loadPromise?.then(() => (ready = true), () => {}))
        ;(channel as Worker).onerror = (e) => {
          e.preventDefault?.()
          if (!ready) {
            reject(new PythonError(`Python could not start: ${e.message || 'the worker failed to load'}.`))
            return
          }
          // The worker died later (for example, out of memory): fail the calls
          // waiting for it, and start a fresh one on the next call.
          this.disconnect()
          this.loadPromise = null
        }
      }
      channel.postMessage({ type: 'load', options })
    })
  }

  /**
   * Calls a function of the program. Calls on the same lane (default
   * "default") run one at a time, and the newest wins: if calls arrive while
   * one is running, only the latest waits, and the ones it replaced resolve as
   * { status: 'skipped' }. A Python error rejects this call only.
   */
  call<T = PyValue>(fn: string, args: PyValue[] = [], lane = 'default'): Promise<CallResult<T>> {
    return new Promise<CallResult<T>>((resolve, reject) => {
      const l = this.lanes.get(lane) ?? { running: false, waiting: null }
      this.lanes.set(lane, l)
      const pending: Pending = { fn, args, resolve: resolve as Pending['resolve'], reject }
      if (l.running) {
        l.waiting?.resolve({ status: 'skipped' })
        l.waiting = pending
        return
      }
      void this.run(l, pending)
    })
  }

  private async run(lane: Lane, job: Pending) {
    lane.running = true
    try {
      await this.load()
      const id = this.nextId++
      const started = performance.now()
      const reply = await new Promise<FromWorker>((resolve) => {
        this.calls.set(id, { resolve, started })
        this.channel!.postMessage({ type: 'call', id, fn: job.fn, args: job.args })
      })
      if (reply.type === 'result') {
        job.resolve({ status: 'done', value: reply.value as never, ms: reply.ms, totalMs: performance.now() - started })
      } else if (reply.type === 'error') {
        job.reject(new PythonError(reply.message, reply.pythonType, reply.detail))
      }
    } catch (e) {
      job.reject(e as Error)
    } finally {
      lane.running = false
      const next = lane.waiting
      lane.waiting = null
      if (next) void this.run(lane, next)
    }
  }

  private disconnect() {
    if (!this.channel) return
    this.channel.onmessage = null
    this.channel.terminate?.()
    this.channel.close?.()
    this.channel = null
    for (const { resolve } of this.calls.values()) {
      resolve({ type: 'error', id: 0, message: 'Python stopped.', pythonType: null, detail: '' })
    }
    this.calls.clear()
  }

  /** Stops the worker. A later call or load() starts a new one. */
  dispose() {
    this.disconnect()
    this.loadPromise = null
    this.lastProgress = null
  }
}

function defaultConnect(): Channel {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'python' }) as unknown as Channel
}

/** This site's copy of Pyodide, and the file sizes for progress. */
async function siteDefaults(): Promise<{ indexURL: string; sizes: Record<string, number> }> {
  const { sizes } = await import('virtual:python-files')
  return { indexURL: new URL(`${import.meta.env.BASE_URL}pyodide/`, location.href).href, sizes }
}
