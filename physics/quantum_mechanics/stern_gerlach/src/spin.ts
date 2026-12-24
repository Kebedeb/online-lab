import { type Complex, ZERO, abs2, add, conj, mul, scale } from './complex'

/**
 * A spin-½ state written in the z basis: amplitude `up` on |+z⟩ and `down`
 * on |−z⟩. It is not normalized: |up|² + |down|² is the share of the
 * amplitude carried along one path.
 */
export interface Spinor {
  readonly up: Complex
  readonly down: Complex
}

export const NO_SPIN: Spinor = { up: ZERO, down: ZERO }

export function spinor(up: Complex, down: Complex): Spinor {
  return { up, down }
}

export function addSpinors(a: Spinor, b: Spinor): Spinor {
  return { up: add(a.up, b.up), down: add(a.down, b.down) }
}

/** ⟨a|a⟩ */
export function norm2(a: Spinor): number {
  return abs2(a.up) + abs2(a.down)
}

/** ⟨a|b⟩ */
export function inner(a: Spinor, b: Spinor): Complex {
  return add(mul(conj(a.up), b.up), mul(conj(a.down), b.down))
}

const DEG = Math.PI / 180

/**
 * The two states of a machine whose axis is at θ degrees from +z toward +x:
 *   |+θ⟩ = cos(θ/2)|+z⟩ + sin(θ/2)|−z⟩
 *   |−θ⟩ = sin(θ/2)|+z⟩ − cos(θ/2)|−z⟩
 */
export function axisStates(thetaDeg: number): { plus: Spinor; minus: Spinor } {
  const c = Math.cos((thetaDeg * DEG) / 2)
  const s = Math.sin((thetaDeg * DEG) / 2)
  return {
    plus: { up: { re: c, im: 0 }, down: { re: s, im: 0 } },
    minus: { up: { re: s, im: 0 }, down: { re: -c, im: 0 } },
  }
}

/** P ψ = |e⟩⟨e|ψ⟩, the part of ψ along the normalized state e. */
export function project(e: Spinor, psi: Spinor): Spinor {
  const k = inner(e, psi)
  return { up: mul(e.up, k), down: mul(e.down, k) }
}

/** The projections P₊ψ and P₋ψ for a machine at θ degrees. */
export function split(thetaDeg: number, psi: Spinor): { plus: Spinor; minus: Spinor } {
  const { plus, minus } = axisStates(thetaDeg)
  return { plus: project(plus, psi), minus: project(minus, psi) }
}

/**
 * The spin of a mixture of states, each with a weight. Returns the
 * unnormalized trace (the share of atoms) and the Bloch vector of the
 * normalized state: x, y, z components with length r between 0 and 1.
 */
export function blochOfMixture(parts: readonly { weight: number; psi: Spinor }[]): {
  trace: number
  x: number
  y: number
  z: number
} {
  // ρ = Σ w |ψ⟩⟨ψ|, so ρ₀₀ = Σ w|up|², ρ₁₁ = Σ w|down|², ρ₀₁ = Σ w up·conj(down).
  let r00 = 0
  let r11 = 0
  let r01: Complex = ZERO
  for (const { weight, psi } of parts) {
    r00 += weight * abs2(psi.up)
    r11 += weight * abs2(psi.down)
    r01 = add(r01, scale(mul(psi.up, conj(psi.down)), weight))
  }
  const trace = r00 + r11
  if (trace <= 0) return { trace: 0, x: 0, y: 0, z: 0 }
  // ρ/trace = ½(I + x σx + y σy + z σz): ρ₀₁ = (x − iy)/2, ρ₀₀ − ρ₁₁ = z.
  return {
    trace,
    x: (2 * r01.re) / trace,
    y: (-2 * r01.im) / trace,
    z: (r00 - r11) / trace,
  }
}
