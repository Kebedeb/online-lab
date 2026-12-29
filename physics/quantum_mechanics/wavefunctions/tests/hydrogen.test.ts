import { BOHR, energy, LARGEST, levels, LEVELS, reach, u } from '../src/hydrogen'

const known = [-13.606, -3.401, -1.512, -0.85, -0.544, -0.378]

/** Trapezoid rule on the even grid. */
function integral(x: Float64Array, f: (i: number) => number): number {
  let s = 0
  for (let i = 1; i < x.length; i++) s += 0.5 * (f(i) + f(i - 1)) * (x[i] - x[i - 1])
  return s
}

describe('hydrogen, ℓ = 0, from the formulas', () => {
  const L = levels()
  const row = (n: number) => L.psi.subarray(n * L.points, (n + 1) * L.points)

  it('has the six energies -13.606/n² eV within 0.001 eV', () => {
    expect(L.energies.length).toBe(LEVELS)
    known.forEach((e, n) => expect(Math.abs(L.energies[n] - e)).toBeLessThan(0.001))
    expect(Math.abs(energy(1) + 13.606)).toBeLessThan(0.001)
  })

  it('gives normalized, orthogonal wavefunctions within 0.001', () => {
    for (let m = 0; m < LEVELS; m++) {
      for (let n = 0; n < LEVELS; n++) {
        const a = row(m)
        const b = row(n)
        const overlap = integral(L.x, (i) => a[i] * b[i])
        expect(Math.abs(overlap - (m === n ? 1 : 0))).toBeLessThan(0.001)
      }
    }
  })

  it('has n - 1 nodes', () => {
    for (let n = 0; n < LEVELS; n++) {
      const r = row(n)
      const peak = r.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
      let nodes = 0
      let sign = 0
      for (let i = 1; i < L.points; i++) {
        if (Math.abs(r[i]) < 1e-3 * peak) continue
        const s = Math.sign(r[i])
        if (sign !== 0 && s !== sign) nodes++
        sign = s
      }
      expect(nodes).toBe(n)
    }
  })

  it('has ⟨r⟩ = 1.5 n² a within 0.5%', () => {
    for (let n = 1; n <= LEVELS; n++) {
      const r = row(n - 1)
      const mean = integral(L.x, (i) => L.x[i] * r[i] * r[i])
      expect(Math.abs(mean / (1.5 * n * n * BOHR) - 1)).toBeLessThan(0.005)
    }
    expect(Math.abs(BOHR - 0.05292)).toBeLessThan(1e-5)
  })

  it('samples far enough out for n = 6 and finely enough near the nucleus for n = 1', () => {
    expect(u(6, LARGEST) ** 2).toBeLessThan(1e-8)
    const d1 = Float64Array.from(row(0), (v) => v * v)
    const d6 = Float64Array.from(row(5), (v) => v * v)
    // The graph's edge: well under 1 nm for n = 1, about 6 nm for n = 6.
    expect(reach(L.x, d1)).toBeLessThan(0.5)
    expect(reach(L.x, d6)).toBeGreaterThan(5)
    expect(reach(L.x, d6)).toBeLessThan(8)
  })
})
