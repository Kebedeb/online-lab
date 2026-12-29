/**
 * Hydrogen's ℓ = 0 levels from their formulas: nothing to solve.
 *
 *   E_n = -Ry / n²,   Ry = (e²/4πε₀)² / (4 ħ²/2m) = 13.606 eV
 *   u_n(r) = r R_n0(r) = (2 / (n^(5/2) a^(3/2))) r e^(-r / n a) L⁽¹⁾_(n-1)(2r / n a)
 *
 * with the Bohr radius a = 2 (ħ²/2m) / (e²/4πε₀) = 0.05292 nm and the
 * generalized Laguerre polynomial L⁽¹⁾. Then ∫ u_n² dr = 1 and |u_n|² is the
 * chance per nm of distance from the nucleus. The electron's mass is used
 * (the nucleus does not move).
 *
 * The levels are sampled on an even grid from r = 0, fine enough near the
 * nucleus for n = 1 (about 26 points per Bohr radius) and long enough for
 * the tail of n = 6. Imports only the constants; typed arrays only.
 */
import { COULOMB, HBAR2_2M } from './potentials'

/** The levels offered: n = 1 to LEVELS. */
export const LEVELS = 6
/** Bohr radius (nm). */
export const BOHR = (2 * HBAR2_2M) / COULOMB
/** Rydberg energy (eV). */
export const RYDBERG = COULOMB ** 2 / (4 * HBAR2_2M)
/** Grid spacing (nm) and the largest distance sampled (nm). */
export const STEP = 0.002
export const LARGEST = 10

/** E_n (eV), n from 1. */
export function energy(n: number): number {
  return -RYDBERG / (n * n)
}

/** L⁽¹⁾_k(x), by the usual three-term recurrence. */
export function laguerre1(k: number, x: number): number {
  if (k === 0) return 1
  let prev = 1
  let cur = 2 - x
  for (let j = 1; j < k; j++) {
    const next = ((2 * j + 2 - x) * cur - (j + 1) * prev) / (j + 1)
    prev = cur
    cur = next
  }
  return cur
}

/** u_n(r) = r R_n0(r) (1/√nm), n from 1. */
export function u(n: number, r: number): number {
  const rho = (2 * r) / (n * BOHR)
  return (2 / (n ** 2.5 * BOHR ** 1.5)) * r * Math.exp(-rho / 2) * laguerre1(n - 1, rho)
}

/** The six levels on the grid, in the same form as a solve. */
export function levels(): { x: Float64Array; energies: Float64Array; psi: Float64Array; points: number } {
  const points = Math.round(LARGEST / STEP) + 1
  const x = new Float64Array(points)
  for (let i = 0; i < points; i++) x[i] = i * STEP
  const energies = new Float64Array(LEVELS)
  const psi = new Float64Array(LEVELS * points)
  for (let n = 1; n <= LEVELS; n++) {
    energies[n - 1] = energy(n)
    for (let i = 0; i < points; i++) psi[(n - 1) * points + i] = u(n, x[i])
  }
  return { x, energies, psi, points }
}

/**
 * The distance (nm) within which a state's |u|² holds all but `leave` of its
 * probability: the graph's right edge for that state.
 */
export function reach(x: Float64Array, density: Float64Array, leave = 0.002): number {
  let total = 0
  for (let i = 1; i < x.length; i++) total += 0.5 * (density[i] + density[i - 1]) * (x[i] - x[i - 1])
  let sum = 0
  for (let i = 1; i < x.length; i++) {
    sum += 0.5 * (density[i] + density[i - 1]) * (x[i] - x[i - 1])
    if (sum >= (1 - leave) * total) return x[i]
  }
  return x[x.length - 1]
}
