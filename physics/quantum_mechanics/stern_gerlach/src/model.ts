import { type Analysis, analyzeExperiment } from './analyze'
import type { Experiment } from './experiment'
import { type Random, createRandom } from './random'

/*
 * The model in the site's shared form: start, step, return.
 *   1. start(settings): the experiment (with every machine's angle θ in it)
 *      and a seed for the random numbers.
 *   2. step(count): send that many atoms, one at a time. Each lands at one
 *      counter, drawn from the exact final fractions.
 *   3. results(): numbers only.
 * It fits web/src/runners/model.ts without importing it.
 */

export interface SternGerlachSettings {
  experiment: Experiment
  /** Seed for the simulated atoms. The same seed gives the same atoms. */
  seed: number
}

export interface SternGerlachResults {
  /** Atoms sent since start. */
  atoms: number
  counters: {
    id: string
    /** Exact share of all atoms. */
    exact: number
    /** Atoms counted here. */
    count: number
  }[]
  beams: {
    id: string
    fraction: number
    polarization: number | null
    direction: number | null
  }[]
}

/** Exact shares this small count as impossible, so those counters stay at 0. */
const IMPOSSIBLE = 1e-13

export class SternGerlachModel {
  #analysis: Analysis | null = null
  #random: Random = createRandom(0)
  #cumulative: number[] = []
  #counts: number[] = []
  #atoms = 0

  /** Check the experiment and calculate it exactly. Throws ExperimentError. */
  start(settings: SternGerlachSettings): void {
    const analysis = analyzeExperiment(settings.experiment)
    this.#analysis = analysis
    this.#random = createRandom(settings.seed)
    const shares = analysis.counters.map((c) => (c.fraction < IMPOSSIBLE ? 0 : c.fraction))
    const sum = shares.reduce((s, x) => s + x, 0)
    let run = 0
    this.#cumulative = shares.map((x) => (run += x / sum))
    this.#counts = analysis.counters.map(() => 0)
    this.#atoms = 0
  }

  /** The full exact calculation, for drawing. */
  get analysis(): Analysis {
    if (!this.#analysis) throw new Error('Call start() first.')
    return this.#analysis
  }

  /**
   * Send `count` atoms. Returns, for each atom, the index (into
   * results().counters) of the counter that detected it.
   */
  step(count: number): number[] {
    if (!this.#analysis) throw new Error('Call start() first.')
    const cum = this.#cumulative
    const last = cum.length - 1
    const hits: number[] = []
    for (let n = 0; n < count; n++) {
      const u = this.#random()
      let i = 0
      while (i < last && !(u < cum[i])) i++
      // Rounding could leave u just above the last total: land on the last
      // possible counter, never on an impossible one.
      while (i > 0 && cum[i] === cum[i - 1]) i--
      this.#counts[i]++
      hits.push(i)
    }
    this.#atoms += count
    return hits
  }

  results(): SternGerlachResults {
    const analysis = this.analysis
    return {
      atoms: this.#atoms,
      counters: analysis.counters.map((c, i) => ({ id: c.id, exact: c.fraction, count: this.#counts[i] })),
      beams: analysis.beams.map((b) => ({
        id: b.id,
        fraction: b.fraction,
        polarization: b.polarization,
        direction: b.direction ?? null,
      })),
    }
  }
}
