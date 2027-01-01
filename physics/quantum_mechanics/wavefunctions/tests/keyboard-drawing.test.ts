// Drawing by keyboard (keyDraw): moving along and setting heights makes a continuous line.
import { COLUMNS, emptyDrawing, KEY_JOIN, keyDraw, type KeyLine, STEP } from '../src/drawing'

type Press = readonly ['up' | 'down' | 'move', number]

function keys(presses: Press[], start = COLUMNS / 2) {
  let values = emptyDrawing()
  let line: KeyLine | null = null
  let cursor = start
  for (const [what, n] of presses) {
    if (what === 'move') cursor += n
    else
      for (let k = 0; k < n; k++) {
        const r = keyDraw(values, cursor, what === 'up' ? 0.5 : -0.5, line)
        values = r.values
        line = r.line
      }
  }
  return values
}

describe('drawing by keyboard', () => {
  it('the first change is a flat brush around the cursor, as before', () => {
    const v = keys([['up', 2]])
    expect(v[80]).toBe(1)
    expect(v[77]).toBe(1)
    expect(v[83]).toBe(1)
    expect(v[84]).toBe(0)
  })

  it('Shift steps along, setting the same height, leave no gaps (no comb)', () => {
    const v = keys([['up', 4], ...Array.from({ length: 5 }, () => [['move', 10], ['up', 4]] as Press[]).flat()])
    for (let c = 77; c <= 130; c++) expect(v[c]).toBeCloseTo(2, 12)
  })

  it('a rising height makes a straight ramp between the points set', () => {
    const v = keys([['up', 2], ['move', 10], ['up', 6]])
    // From 1 eV at column 80 to 3 eV at column 90, in equal steps.
    for (let c = 80; c <= 90; c++) expect(v[c]).toBeCloseTo(1 + (2 * (c - 80)) / 10, 12)
    for (let c = 81; c <= 90; c++) expect(Math.abs(v[c] - v[c - 1])).toBeLessThan(STEP)
  })

  it('does not join across a long move: the drawing in between is kept', () => {
    const v = keys([['up', 4], ['move', KEY_JOIN + 20], ['up', 2]])
    expect(v[95]).toBe(0)
    expect(v[110]).toBe(1)
  })
})
