import { clampSettings, defaultSettings, KINDS, type Settings, shape } from '../src/potentials'
import reference from './potentials-reference.json'

// Written by tests/test_settings.py from potentials.py.
interface Case {
  settings: Record<string, number | string>
  region: number[]
  view: number[]
  limit: number | null
  walls: boolean
  radial: boolean
  jumps: number[]
  x: number[]
  V: number[]
}

describe('the TypeScript potentials match potentials.py', () => {
  for (const c of reference as unknown as Case[]) {
    it(`${JSON.stringify(c.settings)}`, () => {
      const s = { mass: 1, ...c.settings } as Settings
      const p = shape(s)
      p.region.forEach((v, i) => expect(v).toBeCloseTo(c.region[i], 10))
      p.view.forEach((v, i) => expect(v).toBeCloseTo(c.view[i], 10))
      if (c.limit === null) expect(p.limit === null || p.limit === Infinity).toBe(true)
      else expect(p.limit).toBeCloseTo(c.limit, 10)
      expect(p.walls).toBe(c.walls)
      expect(p.radial).toBe(c.radial)
      expect(p.jumps.length).toBe(c.jumps.length)
      c.x.forEach((x, i) => expect(p.V(x)).toBeCloseTo(c.V[i], 9))
    })
  }
})

describe('settings', () => {
  it('every kind opens with values inside its ranges', () => {
    for (const k of KINDS) {
      const s = defaultSettings(k.kind)
      expect(clampSettings(s)).toEqual(s)
    }
  })

  it('values are kept within their ranges, whole where needed, and wells never overlap', () => {
    const c = clampSettings({ ...defaultSettings('several'), count: 9.6, width: 2, spacing: 0.5, depth: -3 })
    expect(c.count).toBe(8)
    expect(c.spacing).toBe(2)
    expect(c.depth).toBe(0.1)
    expect(clampSettings({ ...defaultSettings('double'), width: 3, separation: 1 }).separation).toBe(3)
    expect(clampSettings({ ...defaultSettings('finite'), mass: 50 }).mass).toBe(10)
    expect(clampSettings({ ...defaultSettings('stepped'), depth_left: 0, depth_right: 0 }).depth_left).toBe(0.1)
  })
})
