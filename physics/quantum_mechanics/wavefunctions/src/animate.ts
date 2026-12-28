/**
 * Psi(x, t) = sum_n c_n psi_n(x) exp(-i E_n t / hbar), for every frame.
 *
 * The solver (Python) gives the levels once per potential; this adds them up
 * for each frame. It is exact in time: there is no time step, so nothing
 * drifts during long runs. Imports nothing; typed arrays only.
 *
 * Units: energies in eV, time in fs, positions in nm.
 */

/** hbar in eV fs (the same value as units.py). */
export const HBAR = 0.6582119569

/** The levels of one solve, sampled on its grid. */
export interface Levels {
  /** Energies (eV), one per level. */
  energies: Float64Array
  /** Wavefunctions, one row of `points` values per level (row order). */
  psi: Float64Array
  /** Number of positions per level. */
  points: number
}

/** The levels a state uses: those whose amount is not (almost) zero. */
export function activeLevels(cRe: Float64Array, cIm: Float64Array, skip = 1e-14): Int32Array {
  const out: number[] = []
  for (let n = 0; n < cRe.length; n++) {
    if (cRe[n] * cRe[n] + cIm[n] * cIm[n] > skip) out.push(n)
  }
  return Int32Array.from(out)
}

/**
 * Writes Re Psi and Im Psi at time t (fs) into outRe and outIm (each `points`
 * long). Pass `active` (from activeLevels) to skip unused levels; it is
 * worth computing once per state, not per frame.
 */
export function superpose(
  levels: Levels,
  cRe: Float64Array,
  cIm: Float64Array,
  t: number,
  outRe: Float64Array,
  outIm: Float64Array,
  active: Int32Array = activeLevels(cRe, cIm),
): void {
  const { energies, psi, points } = levels
  outRe.fill(0)
  outIm.fill(0)
  for (let j = 0; j < active.length; j++) {
    const n = active[j]
    // a = c_n exp(-i E_n t / hbar)
    const angle = (-energies[n] * t) / HBAR
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const aRe = cRe[n] * cos - cIm[n] * sin
    const aIm = cRe[n] * sin + cIm[n] * cos
    const row = n * points
    for (let i = 0; i < points; i++) {
      const p = psi[row + i]
      outRe[i] += aRe * p
      outIm[i] += aIm * p
    }
  }
}

/** |Psi|^2 from its real and imaginary parts. */
export function density(re: Float64Array, im: Float64Array, out: Float64Array): void {
  for (let i = 0; i < re.length; i++) out[i] = re[i] * re[i] + im[i] * im[i]
}
