import {
  beginStroke,
  COLUMNS,
  columnX,
  emptyDrawing,
  endStroke,
  extendStroke,
  FLOOR,
  HIGH,
  LOW,
  nudge,
  record,
  redo,
  STEP,
  startHistory,
  toPoints,
  undo,
  WIDTH,
} from '../src/drawing'
import { shape } from '../src/potentials'

/** The rules potentials.py's drawn() checks before solving. */
function validForSolver(pts: number[][]) {
  // The first rule broken, if any (one expect per drawing keeps it fast).
  let problem = ''
  if (pts.length < 2 || pts.length > 5000) problem = `${pts.length} points`
  for (let i = 0; i < pts.length && !problem; i++) {
    const [x, v] = pts[i]
    if (pts[i].length !== 2) problem = `point ${i} is not a pair`
    else if (!Number.isFinite(x) || !Number.isFinite(v)) problem = `point ${i} is not finite`
    else if (Math.abs(v) > 100) problem = `point ${i} has |V| > 100`
    else if (i > 0 && x < pts[i - 1][0]) problem = `point ${i} is out of order`
  }
  const span = pts[pts.length - 1][0] - pts[0][0]
  if (!problem && (span < 0.1 || span > 40)) problem = `width ${span}`
  expect(problem).toBe('')
}

/** A simple repeatable random generator. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe('drawing a potential', () => {
  it('starts as a flat floor between two walls', () => {
    const d = emptyDrawing()
    expect(d.length).toBe(COLUMNS)
    expect([...d].every((v) => v === FLOOR)).toBe(true)
    const p = shape({ kind: 'drawn', mass: 1, points: toPoints(d) })
    expect(p.walls).toBe(true)
    expect(p.region).toEqual([-WIDTH / 2, WIDTH / 2])
  })

  it('a fast stroke leaves no gaps', () => {
    // Two pointer samples, far apart: every column between them is set.
    let s = beginStroke(emptyDrawing(), 'draw')
    s = extendStroke(s, -1.9, 4)
    s = extendStroke(s, 1.9, 4)
    const d = endStroke(s)
    for (let i = 0; i < COLUMNS; i++) {
      if (columnX(i) > -1.88 && columnX(i) < 1.88) expect(d[i]).toBeCloseTo(4, 9)
    }
  })

  it('drawing back over a part replaces it: one energy per position', () => {
    let s = beginStroke(emptyDrawing(), 'draw')
    s = extendStroke(s, -1, 3)
    s = extendStroke(s, 1, 3)
    s = extendStroke(s, -1, -2)
    const d = endStroke(s)
    expect(d[COLUMNS / 2]).toBeLessThan(3)
  })

  it('smoothing keeps sharp steps', () => {
    let s = beginStroke(emptyDrawing(), 'draw')
    s = extendStroke(s, -1.5, 0)
    s = extendStroke(s, -0.0001, 0)
    s = extendStroke(s, 0.0001, 5) // straight up at the middle: a step
    s = extendStroke(s, 1.5, 5)
    const d = endStroke(s)
    const mid = COLUMNS / 2
    expect(d[mid - 2]).toBeCloseTo(0, 9)
    expect(d[mid + 1]).toBeCloseTo(5, 9)
    expect(Math.abs(d[mid] - d[mid - 1])).toBeGreaterThanOrEqual(STEP)
    // ... and the solver gets a real jump there.
    const pts = toPoints(d)
    const jumps = pts.filter((p, i) => i > 0 && Math.abs(p[0]) < 0.1 && p[0] === pts[i - 1][0] && p[1] !== pts[i - 1][1])
    expect(jumps.length).toBe(1)
  })

  it('smoothing takes the wobble out of a shaky line', () => {
    let s = beginStroke(emptyDrawing(), 'draw')
    for (let i = 0; i <= 40; i++) s = extendStroke(s, -1 + i * 0.05, 2 + (i % 2 ? 0.2 : -0.2))
    const raw = s.values
    const d = endStroke(s)
    const wobble = (a: Float64Array) => {
      let w = 0
      for (let i = 50; i < 110; i++) w += Math.abs(a[i + 1] - a[i])
      return w
    }
    expect(wobble(d)).toBeLessThan(0.7 * wobble(raw))
  })

  it('erasing returns that part to the flat floor', () => {
    let s = beginStroke(emptyDrawing(), 'draw')
    s = extendStroke(s, -1.9, 6)
    s = extendStroke(s, 1.9, 6)
    let e = beginStroke(endStroke(s), 'erase')
    e = extendStroke(e, -0.5, 99)
    e = extendStroke(e, 0.5, 99)
    const d = endStroke(e)
    expect(d[COLUMNS / 2]).toBe(FLOOR)
    expect(d[10]).toBeCloseTo(6, 9)
  })

  it('stays within the energies a drawing may use', () => {
    let s = beginStroke(emptyDrawing(), 'draw')
    s = extendStroke(s, -1, 500)
    s = extendStroke(s, 1, -500)
    const d = endStroke(s)
    expect(Math.max(...d)).toBeLessThanOrEqual(HIGH)
    expect(Math.min(...d)).toBeGreaterThanOrEqual(LOW)
  })

  it('keyboard shaping raises and lowers a few columns', () => {
    const d = nudge(emptyDrawing(), 80, 0.5)
    expect(d[80]).toBe(0.5)
    expect(d[83]).toBe(0.5)
    expect(d[84]).toBe(0)
    expect(nudge(d, 80, -0.5)[80]).toBe(0)
  })

  it('undo and redo give back exactly the same drawings, including Clear all', () => {
    const states: Float64Array[] = [emptyDrawing()]
    let h = startHistory(states[0])
    const rnd = random(3)
    for (let k = 0; k < 12; k++) {
      let s = beginStroke(h.present, rnd() < 0.3 ? 'erase' : 'draw')
      for (let j = 0; j < 6; j++) s = extendStroke(s, (rnd() - 0.5) * WIDTH, (rnd() - 0.5) * 20)
      const next = k === 8 ? emptyDrawing() : endStroke(s) // one Clear all
      states.push(next)
      h = record(h, next)
    }
    for (let k = states.length - 1; k > 0; k--) {
      expect([...h.present]).toEqual([...states[k]])
      h = undo(h)
    }
    expect([...h.present]).toEqual([...states[0]])
    expect(undo(h)).toBe(h)
    for (let k = 1; k < states.length; k++) {
      h = redo(h)
      expect([...h.present]).toEqual([...states[k]])
    }
    expect(redo(h)).toBe(h)
  })

  it('200 random strokes all give a potential the solver accepts', () => {
    const rnd = random(11)
    let d = emptyDrawing()
    // The largest difference between the solver's V and the columns, checked
    // once at the end (32,000 separate expects take seconds).
    let worst = 0
    for (let k = 0; k < 200; k++) {
      let s = beginStroke(d, rnd() < 0.2 ? 'erase' : 'draw')
      const samples = 1 + Math.floor(rnd() * 30)
      for (let j = 0; j < samples; j++) s = extendStroke(s, (rnd() - 0.5) * WIDTH * 1.2, (rnd() - 0.5) * 40)
      d = endStroke(s)
      const pts = toPoints(d)
      validForSolver(pts)
      const p = shape({ kind: 'drawn', mass: 1, points: pts })
      for (let i = 0; i < COLUMNS; i++) worst = Math.max(worst, Math.abs(p.V(columnX(i)) - d[i]))
    }
    expect(worst).toBeLessThan(5e-10)
  })
})
