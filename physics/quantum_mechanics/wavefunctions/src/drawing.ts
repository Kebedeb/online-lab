/**
 * A potential drawn by hand: one energy per column across a fixed width,
 * between two hard walls. Pure functions on plain arrays; every change
 * returns a new array, so a history of drawings is a list of arrays.
 *
 * - A stroke sets every column it passes over, even when the pointer moves
 *   fast (straight lines between the pointer's samples), so it leaves no gaps.
 * - Drawing back over a column replaces its energy: one energy per position.
 * - After a stroke, small wobbles are smoothed; differences between
 *   neighbouring columns of STEP or more are kept as sharp steps.
 * - keyDraw joins keyboard changes into a continuous line.
 * - toPoints gives the (x, V) points that potentials.py's drawn() accepts.
 *
 * Units: nm and eV. Imports nothing from the website.
 */

/** The drawing spans -WIDTH/2 to WIDTH/2 (nm). */
export const WIDTH = 4
/** Number of columns (each 0.025 nm wide). */
export const COLUMNS = 160
/** The flat floor a new drawing starts from, and what erasing returns to (eV). */
export const FLOOR = 0
/** The energies a drawing may use (eV). */
export const LOW = -10
export const HIGH = 10
/** Neighbouring columns this far apart (eV) or more form a step, which smoothing keeps. */
export const STEP = 0.6

export type Mode = 'draw' | 'erase'

export const columnWidth = WIDTH / COLUMNS
/** Position (nm) of the middle of column i. */
export const columnX = (i: number) => -WIDTH / 2 + (i + 0.5) * columnWidth
/** The column under position x (clamped to the drawing). */
export const columnAt = (x: number) => Math.min(COLUMNS - 1, Math.max(0, Math.floor((x + WIDTH / 2) / columnWidth)))
const clampV = (v: number) => Math.min(HIGH, Math.max(LOW, v))

export function emptyDrawing(): Float64Array {
  return new Float64Array(COLUMNS).fill(FLOOR)
}

/** A stroke in progress. */
export interface Stroke {
  mode: Mode
  values: Float64Array
  /** The last pointer sample, as a column and an energy. */
  last: { column: number; v: number } | null
  /** The range of columns touched so far. */
  lo: number
  hi: number
}

export function beginStroke(values: Float64Array, mode: Mode): Stroke {
  return { mode, values: values.slice(), last: null, lo: COLUMNS, hi: -1 }
}

/** Adds a pointer sample at (x nm, v eV) to the stroke, filling every column since the last one. */
export function extendStroke(stroke: Stroke, x: number, v: number): Stroke {
  const column = columnAt(x)
  const value = stroke.mode === 'erase' ? FLOOR : clampV(v)
  const values = stroke.values.slice()
  const from = stroke.last ?? { column, v: value }
  const steps = Math.abs(column - from.column)
  for (let s = 0; s <= steps; s++) {
    const c = from.column + Math.sign(column - from.column) * s
    values[c] = steps === 0 ? value : from.v + ((value - from.v) * s) / steps
  }
  return {
    mode: stroke.mode,
    values,
    last: { column, v: value },
    lo: Math.min(stroke.lo, from.column, column),
    hi: Math.max(stroke.hi, from.column, column),
  }
}

/** Ends the stroke: smooths small wobbles in the columns it touched, keeping steps. */
export function endStroke(stroke: Stroke): Float64Array {
  if (stroke.hi < 0 || stroke.mode === 'erase') return stroke.values
  return smooth(stroke.values, stroke.lo, stroke.hi)
}

/**
 * One pass of a 1-2-1 average over columns lo..hi, skipping any column next
 * to a step (a difference of STEP or more), so steps stay sharp.
 */
export function smooth(values: Float64Array, lo = 0, hi = COLUMNS - 1): Float64Array {
  const out = values.slice()
  for (let i = Math.max(1, lo); i <= Math.min(COLUMNS - 2, hi); i++) {
    const a = values[i - 1]
    const b = values[i]
    const c = values[i + 1]
    if (Math.abs(b - a) >= STEP || Math.abs(c - b) >= STEP) continue
    out[i] = (a + 2 * b + c) / 4
  }
  return out
}

/** Raises or lowers the columns around one column (keyboard shaping); a flat brush keeps the shape's steps. */
export function nudge(values: Float64Array, column: number, delta: number, brush = 3): Float64Array {
  const out = values.slice()
  for (let c = Math.max(0, column - brush); c <= Math.min(COLUMNS - 1, column + brush); c++) out[c] = clampV(out[c] + delta)
  return out
}

/** A keyboard line in progress: the column last shaped, and the point it joins back to. */
export interface KeyLine {
  column: number
  anchor: { column: number; v: number } | null
}

/** How far back (columns) a keyboard change joins to the one before it: one Shift step. */
export const KEY_JOIN = 10

/**
 * Raises or lowers the drawing at a column by keyboard. The first change is a
 * flat brush (nudge). After the cursor moves on (by at most KEY_JOIN columns),
 * the next change joins the previous column to this one with a straight line,
 * so moving along and setting heights draws a continuous line, not separate
 * spikes. `line` is what the last call returned (null after any other change).
 */
export function keyDraw(values: Float64Array, column: number, delta: number, line: KeyLine | null): { values: Float64Array; line: KeyLine } {
  let anchor: KeyLine['anchor'] = null
  if (line && line.column === column) anchor = line.anchor
  else if (line && Math.abs(line.column - column) <= KEY_JOIN) anchor = { column: line.column, v: values[line.column] }
  if (!anchor) return { values: nudge(values, column, delta), line: { column, anchor: null } }
  const out = values.slice()
  const v = clampV(values[column] + delta)
  const steps = Math.abs(column - anchor.column)
  const dir = Math.sign(column - anchor.column)
  for (let s = 1; s <= steps; s++) out[anchor.column + dir * s] = anchor.v + ((v - anchor.v) * s) / steps
  return { values: out, line: { column, anchor } }
}

/**
 * The (x, V) points for the solver: column middles joined by straight lines,
 * with a vertical jump (two points at the same x) wherever neighbours form a
 * step, and the drawing's ends at the walls.
 */
export function toPoints(values: Float64Array): number[][] {
  const pts: number[][] = [[-WIDTH / 2, values[0]]]
  for (let i = 0; i < COLUMNS; i++) {
    pts.push([columnX(i), values[i]])
    if (i < COLUMNS - 1 && Math.abs(values[i + 1] - values[i]) >= STEP) {
      const edge = -WIDTH / 2 + (i + 1) * columnWidth
      pts.push([edge, values[i]], [edge, values[i + 1]])
    }
  }
  pts.push([WIDTH / 2, values[COLUMNS - 1]])
  return pts
}

/** Undo and redo over any values: a list of past states, the present, and undone futures. */
export interface History<T> {
  past: T[]
  present: T
  future: T[]
}

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] })
export const record = <T>(h: History<T>, next: T, limit = 100): History<T> => ({
  past: [...h.past, h.present].slice(-limit),
  present: next,
  future: [],
})
export const undo = <T>(h: History<T>): History<T> =>
  h.past.length === 0 ? h : { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
export const redo = <T>(h: History<T>): History<T> =>
  h.future.length === 0 ? h : { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
