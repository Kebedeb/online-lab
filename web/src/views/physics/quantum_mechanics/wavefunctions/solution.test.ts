import { describe, expect, it } from 'vitest'
import { superpose } from '@physics/quantum_mechanics/wavefunctions/src/animate'
import openingData from '@physics/quantum_mechanics/wavefunctions/src/opening.json'
import { clampSettings, defaultSettings, KINDS, kindSpec, shape, type Settings } from '@physics/quantum_mechanics/wavefunctions/src/potentials'
import { handlesFor } from './handles'
import {
  axisFor,
  displayRange,
  energyAxis,
  fromSaved,
  groupLevels,
  levelRow,
  MOST_LEVELS,
  regionProbability,
  unlimited,
} from './solution'

const opening = fromSaved(openingData as never)

describe('the energy axis', () => {
  it('is set by the potential alone, so it stays still between levels', () => {
    for (const k of KINDS) {
      const s = defaultSettings(k.kind)
      const sh = shape(s)
      const axis = energyAxis(sh, s, displayRange(sh))
      expect(axis[1]).toBeGreaterThan(axis[0])
      // Every level inside the axis leaves it unchanged.
      for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const e = axis[0] + t * (axis[1] - axis[0])
        expect(axisFor(axis, e)).toEqual(axis)
      }
    }
  })

  it('stays still while stepping through the opening levels', () => {
    const s = clampSettings({ ...(openingData.settings as unknown as Settings) })
    const sh = shape(s)
    const axis = energyAxis(sh, s, displayRange(sh))
    for (let n = 0; n < opening.bound; n++) expect(axisFor(axis, opening.energies[n])).toEqual(axis)
  })

  it('grows only when the selected level would be off the graph', () => {
    const axis: [number, number] = [-10, 0]
    const high = axisFor(axis, 3)
    expect(high[0]).toBe(-10)
    expect(high[1]).toBeGreaterThan(3)
    const low = axisFor(axis, -12)
    expect(low[1]).toBe(0)
    expect(low[0]).toBeLessThan(-12)
  })

  it('caps potentials with no end of levels at MOST_LEVELS', () => {
    expect(MOST_LEVELS).toBe(30)
    expect(unlimited(shape(defaultSettings('harmonic')))).toBe(true)
    expect(unlimited(shape(defaultSettings('infinite')))).toBe(true)
    expect(unlimited(shape(defaultSettings('hydrogen')))).toBe(true)
    expect(unlimited(shape(defaultSettings('finite')))).toBe(false)
  })
})

describe('combined labels', () => {
  it('gathers close levels and keeps far ones apart', () => {
    const g = groupLevels([300, 298, 296, 200, 100, 95], 16)
    expect(g.map((x) => x.levels)).toEqual([[0, 1, 2], [3], [4, 5]])
    expect(g[0].y).toBe(298)
  })

  it('puts every level in exactly one group', () => {
    const ys = Array.from({ length: 40 }, (_, i) => 400 - i * 7 - (i % 3) * 2)
    const all = groupLevels(ys, 16).flatMap((g) => g.levels)
    expect(all).toEqual(ys.map((_, i) => i))
  })
})

describe('the probability in a region', () => {
  const density = (n: number) => {
    const row = levelRow(opening, n)
    return row.map((v) => v * v)
  }

  it('is 100% over the whole range', () => {
    for (let n = 0; n < opening.bound; n++) {
      const x = opening.x
      expect(regionProbability(x, density(n), x[0], x[x.length - 1])).toBeCloseTo(1, 4)
    }
  })

  it('matches a direct sum over the grid when the edges are grid points', () => {
    const x = opening.x
    const d = density(0)
    const [i, j] = [150, 420]
    let sum = 0
    for (let k = i; k < j; k++) sum += ((d[k] + d[k + 1]) / 2) * (x[k + 1] - x[k])
    expect(regionProbability(x, d, x[i], x[j])).toBeCloseTo(sum, 12)
    // The same with the edges given the other way round.
    expect(regionProbability(x, d, x[j], x[i])).toBeCloseTo(sum, 12)
  })

  it('counts a cut cell in part and adds up across a split', () => {
    const x = opening.x
    const d = density(1)
    const mid = (x[200] + x[201]) / 2 + 0.0003
    const whole = regionProbability(x, d, x[100], x[300])
    const parts = regionProbability(x, d, x[100], mid) + regionProbability(x, d, mid, x[300])
    expect(parts).toBeCloseTo(whole, 12)
  })

  it('is half for the lowest level of a symmetric well, cut at its middle', () => {
    const x = opening.x
    expect(regionProbability(x, density(0), x[0], 0)).toBeCloseTo(0.5, 3)
  })
})

describe('a single level', () => {
  it('keeps |Ψ|² still while Re and Im turn', () => {
    const n = 2
    const cRe = new Float64Array(opening.bound)
    const cIm = new Float64Array(opening.bound)
    cRe[n] = 1
    const re = new Float64Array(opening.points)
    const im = new Float64Array(opening.points)
    const first = new Float64Array(opening.points)
    superpose(opening, cRe, cIm, 0, re, im)
    for (let i = 0; i < re.length; i++) first[i] = re[i] ** 2 + im[i] ** 2
    let turned = 0
    for (const t of [0.013, 0.2, 1.7, 9.1]) {
      superpose(opening, cRe, cIm, t, re, im)
      for (let i = 0; i < re.length; i++) expect(re[i] ** 2 + im[i] ** 2).toBeCloseTo(first[i], 10)
      turned = Math.max(turned, ...im.map(Math.abs))
    }
    expect(turned).toBeGreaterThan(0.1)
  })
})

describe('handles', () => {
  it('sit where their setting is: a handle at its own place gives back the setting', () => {
    for (const k of KINDS) {
      const s = defaultSettings(k.kind)
      if (k.kind === 'several') s.field = 0.5
      const sh = shape(s)
      const axis = energyAxis(sh, s, displayRange(sh))
      for (const h of handlesFor(s, sh, axis)) {
        expect(h.value(h.x, h.y), `${k.kind} ${h.id}`).toBeCloseTo(Number(s[h.id]), 6)
      }
    }
  })

  it('only change settings the potential has', () => {
    for (const k of KINDS) {
      const s = defaultSettings(k.kind)
      const sh = shape(s)
      const ids = kindSpec(k.kind).settings.map((x) => x.id)
      for (const h of handlesFor(s, sh, energyAxis(sh, s, displayRange(sh)))) expect(ids).toContain(h.id)
    }
  })

  it('cannot take a setting out of its range: a far drag is brought back by clampSettings', () => {
    for (const k of KINDS) {
      const s = defaultSettings(k.kind)
      const sh = shape(s)
      for (const h of handlesFor(s, sh, energyAxis(sh, s, displayRange(sh)))) {
        const spec = kindSpec(k.kind).settings.find((x) => x.id === h.id)!
        for (const far of [-1e6, 1e6]) {
          const v = h.axis === 'x' ? h.value(far, h.y) : h.value(h.x, far)
          const c = clampSettings({ ...s, [h.id]: Number.isFinite(v) ? v : spec.max })
          expect(Number(c[h.id])).toBeGreaterThanOrEqual(spec.min)
          expect(Number(c[h.id])).toBeLessThanOrEqual(spec.max)
        }
      }
    }
  })
})
