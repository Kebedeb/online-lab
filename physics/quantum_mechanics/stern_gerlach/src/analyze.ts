import { type Complex, ZERO, add } from './complex'
import {
  type Beam,
  type Experiment,
  type PortRef,
  type ResolvedExperiment,
  resolveExperiment,
} from './experiment'
import { NO_SPIN, type Spinor, addSpinors, blochOfMixture, inner, norm2, split, spinor } from './spin'

/*
 * How the calculation works
 *
 * A machine does not measure. It only splits the state between two paths:
 * ψ becomes P₊ψ on its + path and P₋ψ on its − path. An atom is measured only
 * when a counter detects it. Choosing a random path at each machine would
 * destroy superposition and give wrong answers whenever paths are combined.
 *
 * A combiner is a machine run backwards. With ψa on its + port and ψb on its
 * − port, the combined beam is P₊ψa + P₋ψb. Whatever does not match its port
 * is bent away: P₋ψa and P₊ψb leave as "missed" beams. Two beams are never
 * simply added, which could give probabilities above 1.
 *
 * The oven's atoms are unpolarized: an equal mixture of |+z⟩ and |−z⟩. The
 * two are carried through the whole experiment separately, each with weight
 * ½, and only their probabilities are added at the end, never amplitudes.
 *
 * Assumed: path lengths match exactly (no extra phase between paths);
 * machines, combiners and counters are perfect; atoms do not interact.
 */

/** The oven's mixture: two states, each with weight ½. */
const OVEN_MIXTURE: readonly { weight: number; psi: Spinor }[] = [
  { weight: 0.5, psi: spinor({ re: 1, im: 0 }, ZERO) },
  { weight: 0.5, psi: spinor(ZERO, { re: 1, im: 0 }) },
]

/** Below this share of atoms, a beam is empty and its spin has no meaning. */
export const EMPTY_BEAM = 1e-12
/** Below this polarization, the spin has no direction. */
const NO_DIRECTION = 1e-9

export interface BeamResult extends Beam {
  /** Share of all atoms that would be found here if a counter were placed here. */
  fraction: number
  /** 0 (unpolarized) to 1 (fully aligned); null for an empty beam. */
  polarization: number | null
  /**
   * Spin direction α in degrees, from +z toward +x, between −180 and 180.
   * Undefined when the beam is empty or unpolarized.
   */
  direction?: number
  /** The spin (Bloch) vector of these atoms, length = polarization. */
  spin: { x: number; y: number; z: number }
}

export interface CounterResult {
  id: string
  /** True for a counter added at a free output. */
  auto: boolean
  /** The output whose beam ends here. */
  source: PortRef
  /** Exact share of all atoms detected here. */
  fraction: number
}

export interface Analysis {
  experiment: ResolvedExperiment
  /** Every beam, in the order of the pieces it leaves. */
  beams: BeamResult[]
  beamById: Map<string, BeamResult>
  /** Every counter, in the order of the pieces feeding them. */
  counters: CounterResult[]
  /** Sum of all counter fractions: 1, up to rounding. */
  total: number
  /**
   * Sum over all counters of ⟨ψ₁|ψ₂⟩, the overlap of the oven's two states.
   * The model is unitary only if this stays 0: a check, not a result.
   */
  ovenOverlap: Complex
}

/** Calculate every beam and counter exactly. Throws ExperimentError if invalid. */
export function analyzeExperiment(experiment: Experiment): Analysis {
  const resolved = resolveExperiment(experiment)
  const { byId, order } = resolved

  // Which beam enters each input, and which beam leaves each output.
  const beamInto = new Map<string, Beam>()
  for (const b of resolved.beams) beamInto.set(`${b.to.piece}.${b.to.port}`, b)

  // amplitudes[k] holds, for oven state k, the spinor carried by each beam.
  const amplitudes = OVEN_MIXTURE.map(() => new Map<string, Spinor>())
  const counterInput = new Map<string, string>()

  for (const id of order) {
    const piece = byId.get(id)!
    OVEN_MIXTURE.forEach((component, k) => {
      const amp = amplitudes[k]
      const into = (port: string) => {
        const b = beamInto.get(`${id}.${port}`)
        return b ? (amp.get(b.id) ?? NO_SPIN) : NO_SPIN
      }
      const out = (port: string, psi: Spinor) => amp.set(`${id}.${port}`, psi)
      switch (piece.kind) {
        case 'oven':
          out('out', component.psi)
          break
        case 'machine': {
          const { plus, minus } = split(piece.angle, into('in'))
          out('plus', plus)
          out('minus', minus)
          break
        }
        case 'combiner': {
          const a = split(piece.angle, into('plus'))
          const b = split(piece.angle, into('minus'))
          out('out', addSpinors(a.plus, b.minus))
          out('missedPlus', a.minus)
          out('missedMinus', b.plus)
          break
        }
        case 'counter':
          if (k === 0) counterInput.set(id, beamInto.get(`${id}.in`)!.id)
          break
      }
    })
  }

  const beams: BeamResult[] = []
  const beamById = new Map<string, BeamResult>()
  const beamOrder = new Map(order.map((id, n) => [id, n]))
  const sorted = [...resolved.beams].sort(
    (a, b) => beamOrder.get(a.from.piece)! - beamOrder.get(b.from.piece)!,
  )
  for (const beam of sorted) {
    const parts = OVEN_MIXTURE.map((c, k) => ({
      weight: c.weight,
      psi: amplitudes[k].get(beam.id) ?? NO_SPIN,
    }))
    const bloch = blochOfMixture(parts)
    const fraction = parts.reduce((s, p) => s + p.weight * norm2(p.psi), 0)
    const empty = fraction < EMPTY_BEAM
    const r = Math.hypot(bloch.x, bloch.y, bloch.z)
    const result: BeamResult = {
      ...beam,
      fraction,
      polarization: empty ? null : Math.min(1, r),
      spin: empty ? { x: 0, y: 0, z: 0 } : { x: bloch.x, y: bloch.y, z: bloch.z },
    }
    if (!empty && Math.hypot(bloch.x, bloch.z) > NO_DIRECTION) {
      result.direction = (Math.atan2(bloch.x, bloch.z) * 180) / Math.PI
    }
    beams.push(result)
    beamById.set(beam.id, result)
  }

  const counters: CounterResult[] = []
  let total = 0
  let ovenOverlap: Complex = ZERO
  for (const id of order) {
    if (byId.get(id)!.kind !== 'counter') continue
    const beamId = counterInput.get(id)!
    const beam = beamById.get(beamId)!
    counters.push({ id, auto: resolved.autoCounters.has(id), source: beam.from, fraction: beam.fraction })
    total += beam.fraction
    const [psi1, psi2] = amplitudes.map((amp) => amp.get(beamId) ?? NO_SPIN)
    ovenOverlap = add(ovenOverlap, inner(psi1, psi2))
  }

  return { experiment: resolved, beams, beamById, counters, total, ovenOverlap }
}

/**
 * For a machine: the chance an atom reaching it leaves by its + output, from
 * the beams the model calculated. Null when no atoms reach it.
 */
export function machineSplit(analysis: Analysis, machineId: string): number | null {
  const inBeam = analysis.beams.find((b) => b.to.piece === machineId)
  const plusBeam = analysis.beamById.get(`${machineId}.plus`)
  if (!inBeam || !plusBeam || inBeam.fraction < EMPTY_BEAM) return null
  return plusBeam.fraction / inBeam.fraction
}

/**
 * P(+) = ½[1 + r cos(θ − α)]: the chance a machine at θ sends an atom of
 * polarization r and spin direction α to its + output. For r = 1 this is
 * cos²((θ − α)/2); for r = 0 it is ½.
 */
export function plusChance(thetaDeg: number, polarization: number, directionDeg: number | undefined): number {
  if (directionDeg === undefined || polarization === 0) return 0.5
  return 0.5 * (1 + polarization * Math.cos(((thetaDeg - directionDeg) * Math.PI) / 180))
}
