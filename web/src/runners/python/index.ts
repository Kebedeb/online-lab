/**
 * Python on the site, through Pyodide in a Web Worker.
 *
 * How a Python simulation uses it:
 *
 *   1. Write the model as ordinary Python (NumPy allowed) in its own src/,
 *      e.g. physics/<topic>/<sim>/src/api.py, with plain functions that take
 *      numbers, strings, lists and dicts, and return those or NumPy arrays.
 *   2. In the view, gather the .py files and make a runner. Nothing downloads
 *      until the first load() or call(), so import this only from the page
 *      that needs it (pages are already loaded only when opened):
 *
 *        const files = import.meta.glob('@physics/<topic>/<sim>/src/*.py',
 *          { query: '?raw', import: 'default', eager: true }) as Record<string, string>
 *        const runner = new PythonRunner({
 *          program: { files: pythonFiles(files), module: 'api' },
 *          packages: ['numpy'],
 *        })
 *
 *   3. Show runner.onProgress(...) while it loads (stages with a label for
 *      visitors), and offer a retry: if load() rejects, call it again.
 *   4. Call functions: `await runner.call('solve', [settings], 'solve')`.
 *      The last argument is a lane. On one lane the newest call wins: while a
 *      call runs, newer ones replace each other, and only the latest runs
 *      next; the others resolve as { status: 'skipped' }. Use one lane per
 *      kind of request, so a slow one does not drop a different one.
 *   5. NumPy arrays arrive as { shape, data: Float64Array } (complex ones as
 *      { shape, re, im }), transferred from the worker, never copied as text.
 *      A Python exception rejects that call with a PythonError whose message
 *      is one short line; later calls still work.
 *
 * Python files and NumPy are served from this site under <base>pyodide/ (see
 * plugins/pyodide-plugin.ts); no request goes to another website. The
 * BackgroundModel agreement in ../model.ts describes this kind of model.
 */
export { PythonError, PythonRunner, progressLabel } from './client'
export type { CallResult, Channel, Progress, RunnerOptions } from './client'
export type { ComplexArray, LoadTimings, NDArray, PyValue, PythonProgram, Stage } from './protocol'

/** Turns import.meta.glob keys ("/abs/path/src/solver.py") into file names for the program. */
export function pythonFiles(glob: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(glob).map(([path, source]) => [path.split('/').at(-1)!, source]))
}
