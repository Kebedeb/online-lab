import { activeLevels, density, HBAR, type Levels, superpose } from '../src/animate'

// The infinite well on [0, 1] nm, built here from its formulas, so this test
// needs no solver: psi_n = sqrt(2) sin(n pi x), E_n = 0.0380998212 (n pi)^2.
const POINTS = 601
const N = 200
function infiniteWell(): Levels {
  const energies = new Float64Array(N)
  const psi = new Float64Array(N * POINTS)
  for (let n = 1; n <= N; n++) {
    energies[n - 1] = 0.0380998212 * (n * Math.PI) ** 2
    for (let i = 0; i < POINTS; i++) psi[(n - 1) * POINTS + i] = Math.SQRT2 * Math.sin((n * Math.PI * i) / (POINTS - 1))
  }
  return { energies, psi, points: POINTS }
}

const levels = infiniteWell()
const dx = 1 / (POINTS - 1)

function total(d: Float64Array) {
  let s = 0
  for (let i = 0; i < d.length; i++) s += d[i] * (i === 0 || i === d.length - 1 ? 0.5 : 1)
  return s * dx
}

function run(cRe: number[], cIm: number[], t: number) {
  const re = new Float64Array(POINTS)
  const im = new Float64Array(POINTS)
  const a = new Float64Array(N)
  const b = new Float64Array(N)
  a.set(cRe)
  b.set(cIm)
  superpose(levels, a, b, t, re, im)
  const d = new Float64Array(POINTS)
  density(re, im, d)
  return { re, im, d }
}

describe('animation: the sum over levels', () => {
  it('matches the formula for one level: psi_n times a turning phase', () => {
    const t = 1.7
    const { re, im } = run([0, 1], [0, 0], t)
    const angle = (-levels.energies[1] * t) / HBAR
    for (const i of [50, 150, 300, 451]) {
      expect(re[i]).toBeCloseTo(Math.cos(angle) * levels.psi[POINTS + i], 12)
      expect(im[i]).toBeCloseTo(Math.sin(angle) * levels.psi[POINTS + i], 12)
    }
  })

  it('a single level keeps |Psi|^2 still', () => {
    const d0 = run([0, 0, 1], [0, 0, 0], 0).d
    for (const t of [0.1, 5, 1e4]) {
      const d = run([0, 0, 1], [0, 0, 0], t).d
      for (let i = 0; i < POINTS; i += 37) expect(d[i]).toBeCloseTo(d0[i], 12)
    }
  })

  it('psi1 + psi2 repeats after h / (E2 - E1)', () => {
    const c = Math.SQRT1_2
    const period = (2 * Math.PI * HBAR) / (levels.energies[1] - levels.energies[0])
    const d0 = run([c, c], [0, 0], 0).d
    const d1 = run([c, c], [0, 0], period).d
    const dHalf = run([c, c], [0, 0], period / 2).d
    let maxDiff = 0
    for (let i = 0; i < POINTS; i++) {
      expect(d1[i]).toBeCloseTo(d0[i], 9)
      maxDiff = Math.max(maxDiff, Math.abs(dHalf[i] - d0[i]))
    }
    expect(maxDiff).toBeGreaterThan(0.5)
  })

  it('keeps total probability at 1 at long times', () => {
    const cRe = [0.5, 0.5, 0, 0.5]
    const cIm = [0, 0, 0.5, 0]
    for (const t of [0, 1e3, 1e6, 1e8]) expect(total(run(cRe, cIm, t).d)).toBeCloseTo(1, 10)
  })

  it('skips levels with no amount, with the same result', () => {
    const a = new Float64Array(N)
    const b = new Float64Array(N)
    a[3] = 0.6
    b[7] = 0.8
    const active = activeLevels(a, b)
    expect(Array.from(active)).toEqual([3, 7])
    const r1 = new Float64Array(POINTS)
    const i1 = new Float64Array(POINTS)
    const r2 = new Float64Array(POINTS)
    const i2 = new Float64Array(POINTS)
    superpose(levels, a, b, 2.5, r1, i1, active)
    superpose(levels, a, b, 2.5, r2, i2, Int32Array.from({ length: N }, (_, n) => n))
    for (let i = 0; i < POINTS; i++) {
      expect(r1[i]).toBeCloseTo(r2[i], 14)
      expect(i1[i]).toBeCloseTo(i2[i], 14)
    }
  })

  it('takes well under 4 ms a frame with all 200 levels in use', () => {
    const a = new Float64Array(N).fill(1 / Math.sqrt(N))
    const b = new Float64Array(N)
    const re = new Float64Array(POINTS)
    const im = new Float64Array(POINTS)
    const active = activeLevels(a, b)
    for (let k = 0; k < 20; k++) superpose(levels, a, b, k, re, im, active) // warm up
    const frames = 200
    const t0 = performance.now()
    for (let k = 0; k < frames; k++) superpose(levels, a, b, k * 0.016, re, im, active)
    const ms = (performance.now() - t0) / frames
    console.log(`[animation] ${N} levels x ${POINTS} points: ${ms.toFixed(3)} ms per frame (Node)`)
    expect(ms).toBeLessThan(4)
  })
})
