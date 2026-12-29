import { density, HBAR, type Levels, superpose } from '../src/animate'
import {
  addTerm,
  amounts,
  averageEnergy,
  averagePosition,
  equal,
  histogram,
  integrate,
  measure,
  normalize,
  PLANCK,
  playRate,
  removeTerm,
  seeded,
  setShare,
  sharesOf,
  sloshingPacket,
  type Term,
} from '../src/mix'
import { HBAR2_2M } from '../src/potentials'

/** The infinite well's levels, exactly, on an even grid from wall to wall. */
function infiniteWell(L: number, count: number, K = 2000): Levels & { x: Float64Array } {
  const x = Float64Array.from({ length: K + 1 }, (_, i) => -L / 2 + (L * i) / K)
  const energies = Float64Array.from({ length: count }, (_, n) => HBAR2_2M * ((n + 1) * Math.PI / L) ** 2)
  const psi = new Float64Array(count * (K + 1))
  for (let n = 0; n < count; n++) for (let i = 0; i <= K; i++) psi[n * (K + 1) + i] = Math.sqrt(2 / L) * Math.sin(((n + 1) * Math.PI * i) / K)
  return { x, energies, psi, points: K + 1 }
}

/** The harmonic oscillator's levels (Hermite functions), with ħω in eV. */
function oscillator(hw: number, count: number): Levels & { x: Float64Array; omega: number } {
  const omega = hw / HBAR // 1/fs
  const s = Math.sqrt(HBAR2_2M / (hw / 2)) // nm: sqrt(hbar / m omega)
  const K = 3000
  const x = Float64Array.from({ length: K + 1 }, (_, i) => -12 * s + (24 * s * i) / K)
  const psi = new Float64Array(count * (K + 1))
  for (let i = 0; i <= K; i++) {
    const q = x[i] / s
    let h0 = Math.PI ** -0.25 * Math.exp((-q * q) / 2)
    let h1 = Math.SQRT2 * q * h0
    for (let n = 0; n < count; n++) {
      const v = n === 0 ? h0 : n === 1 ? h1 : 0
      if (n >= 2) {
        const h2 = Math.sqrt(2 / n) * q * h1 - Math.sqrt((n - 1) / n) * h0
        h0 = h1
        h1 = h2
        psi[n * (K + 1) + i] = h2 / Math.sqrt(s)
      } else psi[n * (K + 1) + i] = v / Math.sqrt(s)
    }
  }
  const energies = Float64Array.from({ length: count }, (_, n) => hw * (n + 0.5))
  return { x, energies, psi, points: K + 1, omega }
}

function densityAt(L: Levels, cRe: Float64Array, cIm: Float64Array, t: number): Float64Array {
  const re = new Float64Array(L.points)
  const im = new Float64Array(L.points)
  superpose(L, cRe, cIm, t, re, im)
  const d = new Float64Array(L.points)
  density(re, im, d)
  return d
}

describe('shares', () => {
  const total = (ts: Term[]) => ts.reduce((a, t) => a + t.share, 0)

  it('always add up to 100%, whatever is typed or dragged', () => {
    const random = seeded(7)
    let terms = equal([0, 1, 2, 3])
    const odd = [NaN, -5, 3, Infinity, -Infinity, 0, 1, 0.5, 1e-300, 1 - 1e-16]
    for (let k = 0; k < 2000; k++) {
      const i = Math.floor(random() * terms.length)
      const v = k % 5 === 0 ? odd[k % odd.length] : random() * 1.4 - 0.2
      terms = setShare(terms, i, v)
      expect(Math.abs(total(terms) - 1)).toBeLessThan(1e-12)
      for (const t of terms) expect(t.share).toBeGreaterThanOrEqual(0)
      if (k % 50 === 0 && terms.length < 10) terms = addTerm(terms, 4 + (k % 6))
      if (k % 70 === 0) terms = removeTerm(terms, terms[0].level)
      expect(Math.abs(total(terms) - 1)).toBeLessThan(1e-12)
    }
  })

  it('rescale the others in proportion when one moves', () => {
    const t = setShare(normalize([{ level: 0, share: 0.5, phase: 0 }, { level: 1, share: 0.3, phase: 0 }, { level: 2, share: 0.2, phase: 0 }]), 0, 0.8)
    expect(t[0].share).toBeCloseTo(0.8, 12)
    expect(t[1].share / t[2].share).toBeCloseTo(1.5, 12)
  })

  it('keep the last level, and at most 10 levels', () => {
    expect(removeTerm(equal([3]), 3)).toHaveLength(1)
    let t = equal([0])
    for (let n = 1; n < 15; n++) t = addTerm(t, n)
    expect(t).toHaveLength(10)
  })
})

describe('the infinite well, 1 nm, equal ψ₁ + ψ₂', () => {
  const L = infiniteWell(1, 2)
  const { cRe, cIm } = amounts(equal([0, 1]), 2)
  const period = PLANCK / (L.energies[1] - L.energies[0])

  it('has a full period of 3.666 fs', () => {
    expect(period).toBeCloseTo(3.666, 3)
  })

  it('starts 0.180 nm left of center and is 0.180 nm right of it half a period later', () => {
    expect(averagePosition(L.x, densityAt(L, cRe, cIm, 0))).toBeCloseTo(-0.18, 3)
    expect(averagePosition(L.x, densityAt(L, cRe, cIm, period / 2))).toBeCloseTo(0.18, 3)
    expect(averagePosition(L.x, densityAt(L, cRe, cIm, period))).toBeCloseTo(-0.18, 3)
  })

  it('plays one back-and-forth in about 4 seconds at normal speed', () => {
    const shares = sharesOf(cRe, cIm)
    expect(playRate(L.energies, shares) * 4).toBeCloseTo(period, 9)
    expect(playRate(L.energies, shares, 2) * 4).toBeCloseTo(2 * period, 9)
  })
})

describe('the speed with Re Ψ and Im Ψ shown', () => {
  it('slows down so that no level turns more than 4 times a second, and says how fast it is', () => {
    // Two close, high levels: |Ψ|² moves slowly, but each level turns fast.
    const E = [100, 100.5]
    const shares = [0.5, 0.5]
    const free = playRate(E, shares)
    const capped = playRate(E, shares, 1, 4)
    expect(capped).toBeLessThan(free)
    expect((Math.max(...E) * capped) / PLANCK).toBeLessThanOrEqual(4 + 1e-12)
    // A slow pair is left as it is.
    expect(playRate([0.4, 1.5], shares, 1, 4)).toBeCloseTo(playRate([0.4, 1.5], shares), 12)
  })
})

describe('time', () => {
  it('keeps the total probability and the average energy to within 1e-9 at long times', () => {
    const L = infiniteWell(1, 6)
    const terms = normalize([0, 1, 2, 3, 4, 5].map((level) => ({ level, share: 1 + level, phase: 40 * level })))
    const { cRe, cIm } = amounts(terms, 6)
    const p0 = integrate(L.x, (i) => densityAt(L, cRe, cIm, 0)[i])
    const e0 = averageEnergy(L.energies, sharesOf(cRe, cIm))
    for (const t of [1e3, 1e6, 1e9]) {
      const d = densityAt(L, cRe, cIm, t)
      expect(Math.abs(integrate(L.x, (i) => d[i]) - p0)).toBeLessThan(1e-9)
      // Amounts only turn: their shares, and so the average energy, stay.
      const a = new Float64Array(6)
      const b = new Float64Array(6)
      for (let n = 0; n < 6; n++) {
        const ang = (-L.energies[n] * t) / HBAR
        a[n] = cRe[n] * Math.cos(ang) - cIm[n] * Math.sin(ang)
        b[n] = cRe[n] * Math.sin(ang) + cIm[n] * Math.cos(ang)
      }
      expect(Math.abs(averageEnergy(L.energies, sharesOf(a, b)) - e0)).toBeLessThan(1e-9)
    }
    expect(Math.abs(p0 - 1)).toBeLessThan(1e-9)
  })
})

describe('a sloshing packet in the harmonic oscillator', () => {
  it('returns to its starting shape after one classical period', () => {
    const L = oscillator(0.4, 30)
    const p = sloshingPacket(L, L.x, 30)
    expect(p.captured).toBeGreaterThan(0.999)
    const T = (2 * Math.PI) / L.omega
    const d0 = densityAt(L, p.cRe, p.cIm, 0)
    const half = densityAt(L, p.cRe, p.cIm, T / 2)
    const d1 = densityAt(L, p.cRe, p.cIm, T)
    const peak = Math.max(...d0)
    let worst = 0
    for (let i = 0; i < L.points; i++) worst = Math.max(worst, Math.abs(d1[i] - d0[i]))
    expect(worst).toBeLessThan(1e-6 * peak)
    // Half a period later it is on the other side, at the same distance.
    expect(averagePosition(L.x, half)).toBeCloseTo(-averagePosition(L.x, d0), 6)
    expect(averagePosition(L.x, d0)).toBeLessThan(0)
  })
})

describe('measurements', () => {
  it('100,000 seeded measurements agree with a lopsided |Ψ|²', () => {
    const L = infiniteWell(1, 3)
    const { cRe, cIm } = amounts(normalize([{ level: 0, share: 0.6, phase: 0 }, { level: 1, share: 0.3, phase: 30 }, { level: 2, share: 0.1, phase: 0 }]), 3)
    const d = densityAt(L, cRe, cIm, 0.4)
    expect(Math.abs(averagePosition(L.x, d))).toBeGreaterThan(0.1) // lopsided
    const N = 100_000
    const found = measure(L.x, d, N, seeded(42))
    const bins = 40
    const h = histogram(found, -0.5, 0.5, bins)
    for (let b = 0; b < bins; b++) {
      const lo = -0.5 + b * h.width
      const expected = N * integrate(L.x, (i) => (L.x[i] >= lo && L.x[i] <= lo + h.width ? d[i] : 0))
      // Within 5 standard deviations of a count (and the cell cut at the bin edges).
      expect(Math.abs(h.counts[b] - expected)).toBeLessThan(5 * Math.sqrt(expected + 1) + 0.002 * N)
    }
    // The bars are on the same scale as |Ψ|²: they integrate to 1.
    expect(h.heights.reduce((a, v) => a + v * h.width, 0)).toBeCloseTo(1, 9)
    // Same seed, same results.
    expect(measure(L.x, d, 10, seeded(42))).toEqual(found.subarray(0, 10))
  })
})
