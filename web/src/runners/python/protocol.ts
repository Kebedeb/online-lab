/**
 * Messages between a page (client.ts) and the Python worker (host.ts).
 * Plain data only. Large arrays travel as typed arrays and are transferred,
 * not copied or turned into text.
 */

/** A NumPy array as it arrives in JavaScript: its shape and its numbers, flat, in row order. */
export interface NDArray {
  shape: number[]
  data: Float64Array | Int32Array
}

/** A complex NumPy array: real and imaginary parts as two arrays of the same shape. */
export interface ComplexArray {
  shape: number[]
  re: Float64Array
  im: Float64Array
}

/** What can be sent to Python and back. */
export type PyValue =
  | number
  | string
  | boolean
  | null
  | NDArray
  | ComplexArray
  | PyValue[]
  | { [key: string]: PyValue }

/** A Python program: its .py files by path (e.g. "solver.py"), and the module to import. */
export interface PythonProgram {
  files: Record<string, string>
  module: string
}

/** Loading stages, in order, each worth showing to a visitor. */
export type Stage = 'download' | 'start' | 'packages' | 'program' | 'ready'

export interface LoadOptions {
  /** Folder (ending in "/") holding pyodide.mjs and the other served files. */
  indexURL: string
  /** Size in bytes of each served file, for download progress (browser only). */
  sizes?: Record<string, number>
  /** Node only: where package files are found, so nothing is downloaded. */
  packageCacheDir?: string
  packages: string[]
  program: PythonProgram
}

export interface LoadTimings {
  /** From the start until the last byte of every file arrived (browser only, else 0). */
  downloadMs: number
  /** Bytes received, uncompressed (browser only, else 0). */
  downloadBytes: number
  /** From the last byte until Python and its packages were ready: the start-up after download. */
  startMs: number
  /** From the start until the program was imported and ready. */
  totalMs: number
  /**
   * Bytes that came over the network, compressed, as the browser reports
   * them; 0 when every file came from the browser's cache. Undefined where
   * the browser does not say (Node, or no timing information).
   */
  networkBytes?: number
}

export type ToWorker =
  | { type: 'load'; options: LoadOptions }
  | { type: 'call'; id: number; fn: string; args: PyValue[] }

export type FromWorker =
  | { type: 'progress'; stage: Stage; loaded: number; total: number }
  | { type: 'ready'; timings: LoadTimings }
  | { type: 'load-error'; message: string }
  | { type: 'result'; id: number; value: PyValue; ms: number }
  | { type: 'error'; id: number; message: string; pythonType: string | null; detail: string }
