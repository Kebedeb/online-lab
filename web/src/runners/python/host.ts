import type { PyodideAPI } from 'pyodide'
import type { FromWorker, LoadOptions, LoadTimings, PyValue, Stage, ToWorker } from './protocol'

/**
 * Runs Python for one page: loads Pyodide and the packages, imports the
 * page's program, then answers calls one at a time. It does not care what the
 * program computes. worker.ts runs it in a Web Worker; tests run it in Node.
 */

type LoadPyodide = (options: Record<string, unknown>) => Promise<PyodideAPI>

export interface HostEnvironment {
  /** Loads pyodide.mjs from the given folder and returns its loadPyodide. */
  importPyodide: (indexURL: string) => Promise<LoadPyodide>
  post: (message: FromWorker, transfer: Transferable[]) => void
}

/**
 * Converts results for JavaScript: NumPy arrays become flat arrays plus their
 * shape (complex ones as real and imaginary parts), NumPy numbers become
 * plain numbers. Arguments from JavaScript arrive as dicts and lists; an
 * {"shape": [...], "data": [...]} dict is turned back into an array.
 */
const RUNNER_PY = `
import numpy as _np

def encode(x):
    if isinstance(x, _np.ndarray):
        if _np.iscomplexobj(x):
            a = _np.ascontiguousarray(x, dtype=_np.complex128)
            return {"__complex__": True, "shape": list(a.shape),
                    "re": _np.ascontiguousarray(a.real).reshape(-1),
                    "im": _np.ascontiguousarray(a.imag).reshape(-1)}
        if x.dtype.kind in "iub":
            a = _np.ascontiguousarray(x, dtype=_np.int32)
        else:
            a = _np.ascontiguousarray(x, dtype=_np.float64)
        return {"__array__": True, "shape": list(a.shape), "data": a.reshape(-1)}
    if isinstance(x, dict):
        return {str(k): encode(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [encode(v) for v in x]
    if isinstance(x, (bool, _np.bool_)):
        return bool(x)
    if isinstance(x, (int, _np.integer)):
        return int(x)
    if isinstance(x, (float, _np.floating)):
        return float(x)
    if x is None or isinstance(x, str):
        return x
    raise TypeError(f"A result of type {type(x).__name__} cannot be sent to the page.")

def decode(x):
    if isinstance(x, dict):
        if set(x) == {"shape", "data"}:
            return _np.asarray(x["data"], dtype=float).reshape(x["shape"])
        if set(x) == {"shape", "re", "im"}:
            re = _np.asarray(x["re"], dtype=float)
            return (re + 1j * _np.asarray(x["im"], dtype=float)).reshape(x["shape"])
        return {k: decode(v) for k, v in x.items()}
    if isinstance(x, list):
        return [decode(v) for v in x]
    return x
`

/**
 * Typed arrays as plain lists, so Python receives ordinary numbers; null as
 * undefined, which Pyodide turns into None (null would become jsnull).
 */
function plain(value: PyValue): unknown {
  if (value === null) return undefined
  if (value instanceof Float64Array || value instanceof Int32Array) return Array.from(value)
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v as PyValue)]))
  }
  return value
}

/** Rebuilds arrays from the encoded form, and lists every buffer to transfer. */
function revive(value: unknown, transfer: Transferable[]): PyValue {
  if (value === undefined || value === null) return null
  if (Array.isArray(value)) return value.map((v) => revive(v, transfer))
  if (value instanceof Float64Array || value instanceof Int32Array) {
    transfer.push(value.buffer)
    return { shape: [value.length], data: value }
  }
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>
    if (o.__array__) {
      const data = o.data as Float64Array | Int32Array
      transfer.push(data.buffer)
      return { shape: o.shape as number[], data }
    }
    if (o.__complex__) {
      const re = o.re as Float64Array
      const im = o.im as Float64Array
      transfer.push(re.buffer, im.buffer)
      return { shape: o.shape as number[], re, im }
    }
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, revive(v, transfer)]))
  }
  return value as PyValue
}

interface PythonErrorLike {
  type?: string
  message: string
}

/** "ValueError: The well must be 0.05 to 10 nm wide." from a full traceback. */
export function describeError(e: unknown): { message: string; pythonType: string | null; detail: string } {
  const err = e as PythonErrorLike
  const detail = String(err?.message ?? e)
  const pythonType = typeof err?.type === 'string' ? err.type : null
  if (!pythonType) return { message: detail, pythonType, detail }
  const lines = detail.trim().split('\n')
  const last = lines.findLast((l) => l.startsWith(`${pythonType}:`) || l === pythonType) ?? lines.at(-1) ?? ''
  const text = last.startsWith(`${pythonType}:`) ? last.slice(pythonType.length + 1).trim() : last.trim()
  return { message: text ? `${pythonType}: ${text}` : pythonType, pythonType, detail }
}

/**
 * Counts bytes of the served files as they arrive (browser only), by wrapping
 * fetch while Python loads. Each file is downloaded once; the count is taken
 * from the stream Pyodide itself reads.
 */
function countDownloads(indexURL: string, sizes: Record<string, number>, onBytes: (n: number) => void): () => void {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const res = await original(input, init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const name = url.startsWith(indexURL) ? url.slice(indexURL.length).split('?')[0] : null
    if (!name || !(name in sizes) || !res.body) return res
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        onBytes(chunk.byteLength)
        controller.enqueue(chunk)
      },
    })
    return new Response(res.body.pipeThrough(counter), {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    })
  }
  return () => {
    globalThis.fetch = original
  }
}

export function createHost(env: HostEnvironment) {
  let pyodide: PyodideAPI | null = null
  let program: { call: (fn: string, args: unknown[]) => unknown } | null = null
  let loading: Promise<void> | null = null

  async function load(options: LoadOptions) {
    const t0 = performance.now()
    const sizes = options.sizes
    const total = sizes ? Object.values(sizes).reduce((a, b) => a + b, 0) : 0
    // The engine's files arrive while Pyodide starts; package files come after.
    const engineTotal = sizes
      ? Object.entries(sizes).reduce((sum, [name, n]) => (name.endsWith('.whl') ? sum : sum + n), 0)
      : 0
    let loaded = 0
    let lastByte = t0
    let stage: Stage = 'download'
    const progress = (s: FromWorker & { type: 'progress' }) => env.post(s, [])
    progress({ type: 'progress', stage: 'download', loaded: 0, total })
    let lastPost = 0
    const restore = sizes
      ? countDownloads(options.indexURL, sizes, (n) => {
          loaded += n
          lastByte = performance.now()
          if (stage === 'download' && loaded >= engineTotal) {
            stage = 'start'
            lastPost = 0 // tell the page at once
          }
          // Throttled: a progress message every 50 ms is plenty.
          if (lastByte - lastPost > 50 || loaded >= total) {
            lastPost = lastByte
            progress({ type: 'progress', stage, loaded, total })
          }
        })
      : () => {}
    try {
      const loadPyodide = await env.importPyodide(options.indexURL)
      const config: Record<string, unknown> = { indexURL: options.indexURL }
      if (options.packageCacheDir) config.packageCacheDir = options.packageCacheDir
      if (!sizes) progress({ type: 'progress', stage: 'start', loaded, total })
      const py = await loadPyodide(config)
      stage = 'packages'
      progress({ type: 'progress', stage, loaded, total })
      if (options.packages.length > 0) {
        await py.loadPackage(options.packages, { messageCallback: () => {}, checkIntegrity: true })
      }
      stage = 'program'
      progress({ type: 'progress', stage, loaded, total })
      const dir = '/home/pyodide/program'
      py.FS.mkdirTree(dir)
      py.FS.writeFile(`${dir}/_runner.py`, RUNNER_PY)
      for (const [path, source] of Object.entries(options.program.files)) {
        const full = `${dir}/${path}`
        py.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')))
        py.FS.writeFile(full, source)
      }
      py.runPython(`
import sys, importlib
if ${JSON.stringify(dir)} not in sys.path:
    sys.path.insert(0, ${JSON.stringify(dir)})
import _runner
_program = importlib.import_module(${JSON.stringify(options.program.module)})

def _call(name, args):
    fn = getattr(_program, name, None)
    if fn is None or name.startswith("_") or not callable(fn):
        raise AttributeError(f"The program has no function named {name!r}.")
    return _runner.encode(fn(*_runner.decode(list(args))))
`)
      const callPy = py.globals.get('_call')
      program = {
        call: (fn, args) => {
          const pyArgs = py.toPy(args)
          try {
            const result = callPy(fn, pyArgs)
            if (result && typeof result === 'object' && 'toJs' in result) {
              const js = result.toJs({ dict_converter: Object.fromEntries })
              result.destroy()
              return js
            }
            return result
          } finally {
            pyArgs?.destroy?.()
          }
        },
      }
      pyodide = py
      const done = performance.now()
      const downloadMs = sizes ? lastByte - t0 : 0
      const timings: LoadTimings = {
        downloadMs,
        downloadBytes: loaded,
        startMs: done - (sizes ? lastByte : t0),
        totalMs: done - t0,
        networkBytes: networkBytes(options.indexURL),
      }
      progress({ type: 'progress', stage: 'ready', loaded, total })
      env.post({ type: 'ready', timings }, [])
    } finally {
      restore()
    }
  }

  return {
    handle(message: ToWorker) {
      if (message.type === 'load') {
        if (!loading) {
          loading = load(message.options).catch((e) => {
            loading = null
            env.post({ type: 'load-error', message: describeError(e).message }, [])
          })
        }
        return loading
      }
      const { id, fn, args } = message
      if (!program || !pyodide) {
        env.post({ type: 'error', id, message: 'Python is not loaded yet.', pythonType: null, detail: '' }, [])
        return
      }
      const t = performance.now()
      try {
        const raw = program.call(fn, args.map(plain))
        const transfer: Transferable[] = []
        const value = revive(raw, transfer)
        env.post({ type: 'result', id, value, ms: performance.now() - t }, transfer)
      } catch (e) {
        env.post({ type: 'error', id, ...describeError(e) }, [])
      }
    },
  }
}

/** Compressed bytes fetched from indexURL over the network, from the browser's resource timing. */
function networkBytes(indexURL: string): number | undefined {
  const perf = globalThis.performance as Performance | undefined
  if (typeof perf?.getEntriesByType !== 'function') return undefined
  const entries = perf.getEntriesByType('resource') as PerformanceResourceTiming[]
  const ours = entries.filter((e) => e.name.startsWith(indexURL))
  if (ours.length === 0) return undefined
  return ours.reduce((sum, e) => sum + (e.transferSize ?? 0), 0)
}
