import { describe, expect, it } from 'vitest'
import { MAX_COURANT, WaveModel, maxStableSpeed } from './model'

/**
 * Known-answer setup: a rectangular box Lx × Ly with fixed edges, started in
 * its lowest standing wave
 *   u = sin(πx/Lx) sin(πy/Ly) cos(2πft),   f = (c/2)√(1/Lx² + 1/Ly²)
 * Lx = 1 and Ly = 0.75 so that the box is not square.
 */
const LX = 1
const LY = 0.75
const C = 1
const COURANT = 0.5
const EXACT_F = (C / 2) * Math.sqrt(1 / LX ** 2 + 1 / LY ** 2)

function standingWaveModel(cellsX: number, gamma = 0): WaveModel {
  const h = LX / cellsX
  const cellsY = Math.round(LY / h)
  const model = new WaveModel({
    nx: cellsX + 1,
    ny: cellsY + 1,
    h,
    dt: (COURANT * h) / C,
    c: C,
    gamma,
    edges: 'fixed',
  })
  const w = 2 * Math.PI * EXACT_F
  model.setFromFunction(
    (x, y, t) => Math.sin((Math.PI * x) / LX) * Math.sin((Math.PI * y) / LY) * Math.cos(w * t),
  )
  return model
}

/** Amplitude of the lowest mode: projection of u onto its shape. */
function modeAmplitude(model: WaveModel): number {
  const { nx, ny, h, field } = model
  let dot = 0
  let norm = 0
  for (let j = 0; j < ny; j++) {
    const sy = Math.sin((Math.PI * j * h) / LY)
    for (let i = 0; i < nx; i++) {
      const phi = Math.sin((Math.PI * i * h) / LX) * sy
      dot += field[j * nx + i] * phi
      norm += phi * phi
    }
  }
  return dot / norm
}

function record(model: WaveModel, duration: number): { t: number[]; q: number[] } {
  const steps = Math.ceil(duration / model.dt)
  const t = [model.time]
  const q = [modeAmplitude(model)]
  for (let s = 0; s < steps; s++) {
    model.step()
    t.push(model.time)
    q.push(modeAmplitude(model))
  }
  return { t, q }
}

/**
 * Frequency from upward zero crossings, located by linear interpolation.
 * Near a zero crossing a sinusoid is almost straight (its curvature is zero
 * there), so the interpolation error is far below the effects measured here.
 */
function measuredFrequency(model: WaveModel, periods: number): number {
  const { t, q } = record(model, (periods + 1) / EXACT_F)
  const crossings: number[] = []
  for (let k = 1; k < q.length; k++) {
    if (q[k - 1] < 0 && q[k] >= 0) {
      crossings.push(t[k - 1] + ((t[k] - t[k - 1]) * -q[k - 1]) / (q[k] - q[k - 1]))
    }
  }
  expect(crossings.length).toBeGreaterThanOrEqual(periods)
  const first = crossings[0]
  const last = crossings[crossings.length - 1]
  return (crossings.length - 1) / (last - first)
}

/**
 * Frequency the discrete scheme should produce, from its dispersion
 * relation: sin(ωΔt/2) = (cΔt/h)·√(sin²(kx·h/2) + sin²(ky·h/2)).
 */
function discreteFrequency(cellsX: number): number {
  const h = LX / cellsX
  const dt = (COURANT * h) / C
  const s = Math.hypot(Math.sin((Math.PI * h) / (2 * LX)), Math.sin((Math.PI * h) / (2 * LY)))
  return (2 * Math.asin(COURANT * s)) / dt / (2 * Math.PI)
}

describe('known answer: lowest standing wave of a rectangular box', () => {
  /*
   * Tolerance 0.1%. The method's own error at this grid, from the
   * dispersion relation above, is about 0.008% (printed below), and the
   * zero-crossing measurement adds far less. 0.1% is about 12× that, so the
   * test fails only for a real mistake (a wrong sign, a wrong factor of 2,
   * the wrong mode), all of which are off by percent or more.
   */
  it('matches f = (c/2)√(1/Lx² + 1/Ly²) within 0.1% on a 64 × 48 grid', () => {
    const f = measuredFrequency(standingWaveModel(64), 10)
    const err = Math.abs(f - EXACT_F) / EXACT_F
    console.info(
      `[known answer] exact f = ${EXACT_F.toFixed(6)} Hz, measured ${f.toFixed(6)} Hz, ` +
        `relative error ${(err * 100).toFixed(4)}% ` +
        `(dispersion relation predicts ${(
          (Math.abs(discreteFrequency(64) - EXACT_F) / EXACT_F) *
          100
        ).toFixed(4)}%)`,
    )
    expect(err).toBeLessThan(1e-3)
  })

  it('agrees with the scheme’s own dispersion relation to 1e-5', () => {
    const f = measuredFrequency(standingWaveModel(64), 10)
    expect(Math.abs(f - discreteFrequency(64)) / EXACT_F).toBeLessThan(1e-5)
  })
})

describe('convergence', () => {
  it('error shrinks at second order as the grid is refined with cΔt/h fixed', () => {
    const grids = [16, 32, 64]
    const errors = grids.map((n) => {
      const f = measuredFrequency(standingWaveModel(n), 10)
      return Math.abs(f - EXACT_F) / EXACT_F
    })
    const orders = errors.slice(1).map((e, k) => Math.log2(errors[k] / e))
    console.info(
      `[convergence] grids ${grids.join(', ')} → errors ${errors
        .map((e) => e.toExponential(3))
        .join(', ')}; observed orders ${orders.map((p) => p.toFixed(3)).join(', ')}`,
    )
    for (const p of orders) {
      expect(p).toBeGreaterThan(1.8)
      expect(p).toBeLessThan(2.2)
    }
  })
})

describe('damping', () => {
  it('the standing wave decays as e^(−γt/2)', () => {
    const gamma = 0.4
    const model = standingWaveModel(64, gamma)
    const { t, q } = record(model, 8 / EXACT_F)

    // Peaks of |q|, refined with a parabola through the three samples.
    const peakT: number[] = []
    const peakLog: number[] = []
    for (let k = 1; k < q.length - 1; k++) {
      const a = Math.abs(q[k - 1])
      const b = Math.abs(q[k])
      const c = Math.abs(q[k + 1])
      if (b > a && b >= c) {
        const denom = a - 2 * b + c
        const off = denom === 0 ? 0 : (0.5 * (a - c)) / denom
        peakT.push(t[k] + off * (t[k + 1] - t[k]))
        peakLog.push(Math.log(b - 0.25 * (a - c) * off))
      }
    }
    // Skip the first peak, which sits on the starting sample.
    const xs = peakT.slice(1)
    const ys = peakLog.slice(1)
    const n = xs.length
    const mx = xs.reduce((s, v) => s + v, 0) / n
    const my = ys.reduce((s, v) => s + v, 0) / n
    let sxy = 0
    let sxx = 0
    for (let k = 0; k < n; k++) {
      sxy += (xs[k] - mx) * (ys[k] - my)
      sxx += (xs[k] - mx) ** 2
    }
    const rate = -sxy / sxx
    const expected = gamma / 2
    console.info(
      `[damping] γ = ${gamma}: measured decay rate ${rate.toFixed(6)} /s, expected γ/2 = ${expected} /s, ` +
        `relative error ${((Math.abs(rate - expected) / expected) * 100).toFixed(4)}% over ${n} peaks`,
    )
    expect(Math.abs(rate - expected) / expected).toBeLessThan(0.01)
  })
})

describe('absorbing edges', () => {
  /**
   * A Gaussian pulse starts at the centre of a small grid with absorbing
   * edges. The same pulse also runs on a grid big enough that nothing reaches
   * its edges in the time measured. Inside the small grid's area, any
   * difference between the two is reflection. It is compared with the
   * pulse's own height as it arrives at the small grid's edge.
   *
   * Measured when written: about 7% at worst (mostly near the corners, where
   * the wave meets two edges at once) and about 1% of the pulse left on the
   * grid at the end. The first-order Mur condition gave 22% here. The limit
   * of 10% leaves a little room while still failing if the absorbing edge
   * breaks, which shows up as 50% or more.
   */
  it('leave only a small reflection', () => {
    const small = 81
    const pad = 160
    const big = small + 2 * pad
    const common = { h: 1, dt: 0.5, c: 1, gamma: 0 } as const
    const a = new WaveModel({ ...common, nx: small, ny: small, edges: 'absorbing' })
    const b = new WaveModel({ ...common, nx: big, ny: big, edges: 'fixed' })
    const centreSmall = (small - 1) / 2
    const centreBig = (big - 1) / 2
    a.disturb(centreSmall, centreSmall, 1, 4)
    b.disturb(centreBig, centreBig, 1, 4)

    // Long enough for the pulse to reach the edges (40 units away) and for
    // any reflection to cross back over the whole small grid.
    const steps = Math.round(150 / common.dt)
    let incident = 0
    let reflected = 0
    for (let s = 0; s < steps; s++) {
      a.step()
      b.step()
      for (let j = 0; j < small; j++) {
        for (let i = 0; i < small; i++) {
          const ref = b.field[(j + pad) * big + (i + pad)]
          const diff = Math.abs(a.field[j * small + i] - ref)
          if (diff > reflected) reflected = diff
          const onEdge = i === 0 || j === 0 || i === small - 1 || j === small - 1
          if (onEdge && Math.abs(ref) > incident) incident = Math.abs(ref)
        }
      }
    }
    const ratio = reflected / incident
    const leftover = a.field.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    console.info(
      `[absorbing] peak incident height at the edge ${incident.toExponential(3)}, ` +
        `largest reflected error ${reflected.toExponential(3)} → reflection ${(ratio * 100).toFixed(2)}%; ` +
        `largest height left on the grid at the end ${leftover.toExponential(3)}`,
    )
    expect(ratio).toBeLessThan(0.1)
    expect(leftover).toBeLessThan(0.05 * incident)
  })
})

describe('safety', () => {
  const base = { nx: 32, ny: 24, h: 0.1, dt: 0.01, gamma: 0, edges: 'fixed' } as const

  it('rejects wave speeds beyond the stability limit', () => {
    const limit = maxStableSpeed(base.h, base.dt)
    expect(() => new WaveModel({ ...base, c: limit * 1.01 })).toThrow(RangeError)
    expect(() => new WaveModel({ ...base, c: limit })).not.toThrow()
  })

  it('leaves the model unchanged when a change is rejected', () => {
    const model = new WaveModel({ ...base, c: 1, gamma: 0.2 })
    expect(() => model.setParams(model.maxSpeed * 2, 0.2)).toThrow(/unstable/)
    expect(() => model.setParams(Number.NaN, 0.2)).toThrow(RangeError)
    expect(() => model.setParams(1, -1)).toThrow(RangeError)
    expect(() => model.setParams(1, Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(model.c).toBe(1)
    expect(model.gamma).toBe(0.2)
  })

  it('rejects bad grids and time steps', () => {
    expect(() => new WaveModel({ ...base, c: 1, nx: 2 })).toThrow(RangeError)
    expect(() => new WaveModel({ ...base, c: 1, nx: 10.5 })).toThrow(RangeError)
    expect(() => new WaveModel({ ...base, c: 1, h: 0 })).toThrow(RangeError)
    expect(() => new WaveModel({ ...base, c: 1, dt: Number.NaN })).toThrow(RangeError)
  })

  it.each(['fixed', 'absorbing'] as const)(
    'stays finite and bounded for 100 000 steps at the stability limit (%s edges)',
    (edges) => {
      const model = new WaveModel({ ...base, edges, c: maxStableSpeed(base.h, base.dt) })
      // Rough start: random noise plus a sharp spike, the hardest case.
      let seed = 12345
      const rand = () => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31
        return seed / 2 ** 31 - 0.5
      }
      model.setFromFunction(() => rand())
      model.disturb(1.5, 1.2, 5, 0.05)
      let start = 0
      for (const v of model.field) start = Math.max(start, Math.abs(v))

      let peak = 0
      for (let s = 0; s < 100_000; s++) {
        model.step()
        if (s % 1000 === 0) {
          for (const v of model.field) {
            if (!Number.isFinite(v)) throw new Error(`non-finite value at step ${s}`)
            peak = Math.max(peak, Math.abs(v))
          }
        }
      }
      for (const v of model.field) expect(Number.isFinite(v)).toBe(true)
      expect(peak).toBeLessThan(20 * start)
    },
  )

  it('ignores disturbances with bad values', () => {
    const model = new WaveModel({ ...base, c: 1 })
    model.disturb(Number.NaN, 1, 1, 0.2)
    model.disturb(1, 1, Number.POSITIVE_INFINITY, 0.2)
    model.disturb(1, 1, 1, 0)
    expect(model.field.every((v) => v === 0)).toBe(true)
  })

  it('exposes the 2D stability limit 1/√2', () => {
    expect(MAX_COURANT).toBeCloseTo(Math.SQRT1_2, 15)
  })
})
