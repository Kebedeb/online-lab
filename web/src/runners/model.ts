/**
 * The agreement every model follows, whatever its language: start, step,
 * return. Kept small on purpose, so a Python model (through Pyodide) or a
 * C++ model (through WebAssembly) can follow it with a thin wrapper:
 * settings in as JSON-like data, results out as numbers.
 *
 *   1. start(settings): begin from a set of input values. For most models
 *      these are the sim.json inputs by id, e.g. { voltage: 5 }. A model whose
 *      structure is a choice (such as an arrangement of pieces) also takes
 *      that structure here, as plain data.
 *   2. step(count): move forward. For a time-dependent model, `count` time
 *      steps; for a counting model, `count` trials (e.g. atoms sent).
 *   3. results(): the outputs, as numbers (or lists and objects of numbers).
 *
 * A model does not import this file: it only has to have this shape, so the
 * model stays free of the website. web/src/runners/model.test.ts checks that
 * each TypeScript model fits.
 */
export interface Model<Settings, Results> {
  start(settings: Settings): void
  step(count: number): void
  results(): Results
}
