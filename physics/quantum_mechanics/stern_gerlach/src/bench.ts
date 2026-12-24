import { type Analysis, EMPTY_BEAM, analyzeExperiment } from './analyze'
import type { Connection, Experiment, Piece } from './experiment'

/*
 * A bench: what a visitor builds in the lab. It is plain data, and it turns
 * into an ordinary Experiment for the model.
 *
 *   - One oven, always present, with id "oven".
 *   - Devices: Stern–Gerlach machines of type SG_z (0°), SG_x (90°) or SG_θ
 *     (any angle). An SG_θ keeps its type even at exactly 0° or 90°.
 *   - Junctions: two beams joined into one. A visitor never chooses a
 *     junction's angle or ports; they are worked out from the bench (the
 *     combining rule below), every time the bench changes.
 *
 * Parts are listed so that each comes after everything feeding it. Every
 * channel (a device's + or −, a junction's combined beam, the oven's beam)
 * feeds at most one part; a channel feeding nothing is open.
 */

export type DeviceType = 'z' | 'x' | 'theta'

/** A beam a part can take in: the oven's beam, a device's + or −, or a junction's combined beam. */
export interface Channel {
  part: string
  port: 'out' | 'plus' | 'minus'
}

export interface BenchDevice {
  id: string
  kind: 'device'
  type: DeviceType
  /** Degrees from +z toward +x, 0 to 180. 0 for SG_z, 90 for SG_x. */
  angle: number
  input: Channel
}

export interface BenchJunction {
  id: string
  kind: 'junction'
  /** The two beams joined, in the order the visitor chose them. */
  inputs: [Channel, Channel]
}

export type BenchPart = BenchDevice | BenchJunction

export interface Bench {
  parts: BenchPart[]
}

export const OVEN_ID = 'oven'
export const OVEN_CHANNEL: Channel = { part: OVEN_ID, port: 'out' }
/** At most this many devices on a bench. Junctions do not count. */
export const MAX_BENCH_DEVICES = 4

export const channelKey = (c: Channel) => `${c.part}.${c.port}`
export const sameChannel = (a: Channel, b: Channel) => a.part === b.part && a.port === b.port

export function deviceCount(bench: Bench): number {
  return bench.parts.filter((p) => p.kind === 'device').length
}

/** Every channel on the bench, in the order particles meet them. */
export function allChannels(bench: Bench): Channel[] {
  const out: Channel[] = [OVEN_CHANNEL]
  for (const p of bench.parts) {
    if (p.kind === 'device') out.push({ part: p.id, port: 'plus' }, { part: p.id, port: 'minus' })
    else out.push({ part: p.id, port: 'out' })
  }
  return out
}

/** The part a channel feeds, if any. */
export function consumerOf(bench: Bench, c: Channel): BenchPart | undefined {
  return bench.parts.find((p) =>
    p.kind === 'device' ? sameChannel(p.input, c) : p.inputs.some((i) => sameChannel(i, c)),
  )
}

/** Channels feeding nothing: where a device can be attached or beams combined. */
export function openChannels(bench: Bench): Channel[] {
  const used = new Set<string>()
  for (const p of bench.parts) {
    if (p.kind === 'device') used.add(channelKey(p.input))
    else p.inputs.forEach((i) => used.add(channelKey(i)))
  }
  return allChannels(bench).filter((c) => !used.has(channelKey(c)))
}

// ---- The combining rule ----

/**
 * For each channel, the device outputs its particles passed through:
 * "d1+" means through d1's + channel. A junction's beam carries the history
 * of both beams joined.
 */
function histories(bench: Bench): Map<string, Set<string>> {
  const h = new Map<string, Set<string>>([[channelKey(OVEN_CHANNEL), new Set()]])
  for (const p of bench.parts) {
    if (p.kind === 'device') {
      const before = h.get(channelKey(p.input)) ?? new Set<string>()
      h.set(`${p.id}.plus`, new Set([...before, `${p.id}+`]))
      h.set(`${p.id}.minus`, new Set([...before, `${p.id}-`]))
    } else {
      const [a, b] = p.inputs.map((i) => h.get(channelKey(i)) ?? new Set<string>())
      h.set(`${p.id}.out`, new Set([...a, ...b]))
    }
  }
  return h
}

export interface JunctionRule {
  /** The device that last separated the two beams; its angle is the junction's. */
  device: string
  /** The beam that goes into the combiner's + port; the other goes into its − port. */
  plus: Channel
  minus: Channel
}

/**
 * The combining rule. Find the last device, in the order particles meet
 * them, that separated the two beams: one came through its + channel and the
 * other through its − channel. The junction uses that device's angle, with
 * the beam from its + side in the + port. If both assignments are possible,
 * the first beam chosen (a) is the + side. Null if no device separated them.
 *
 * Combining both channels of one device therefore restores the beam that
 * entered it exactly: the combiner is that same device run backwards.
 */
export function combiningRule(bench: Bench, a: Channel, b: Channel, h = histories(bench)): JunctionRule | null {
  const ha = h.get(channelKey(a))
  const hb = h.get(channelKey(b))
  if (!ha || !hb) return null
  for (let i = bench.parts.length - 1; i >= 0; i--) {
    const d = bench.parts[i]
    if (d.kind !== 'device') continue
    const aPlus = ha.has(`${d.id}+`) && hb.has(`${d.id}-`)
    const bPlus = hb.has(`${d.id}+`) && ha.has(`${d.id}-`)
    if (aPlus) return { device: d.id, plus: a, minus: b }
    if (bPlus) return { device: d.id, plus: b, minus: a }
  }
  return null
}

/** Whether two different open channels can be joined. */
export function canCombine(bench: Bench, a: Channel, b: Channel): boolean {
  return !sameChannel(a, b) && combiningRule(bench, a, b) !== null
}

/** The rule for every junction on the bench. Throws if one has no defining device. */
export function junctionRules(bench: Bench): Map<string, JunctionRule> {
  const h = histories(bench)
  const rules = new Map<string, JunctionRule>()
  for (const p of bench.parts) {
    if (p.kind !== 'junction') continue
    const rule = combiningRule(bench, p.inputs[0], p.inputs[1], h)
    if (!rule) throw new Error(`Junction ${p.id} joins two beams that no device separated.`)
    rules.set(p.id, rule)
  }
  return rules
}

// ---- Turning a bench into an experiment ----

/** The model's port for a bench channel. */
function portRef(c: Channel) {
  return { piece: c.part, port: c.port }
}

/**
 * The bench as an Experiment for the model. Each junction becomes a combiner
 * at its defining device's angle. Open channels and lost beams end at the
 * model's automatic counters.
 */
export function benchToExperiment(bench: Bench, rules = junctionRules(bench)): Experiment {
  const angle = new Map<string, number>()
  const pieces: Piece[] = [{ id: OVEN_ID, kind: 'oven' }]
  const connections: Connection[] = []
  for (const p of bench.parts) {
    if (p.kind === 'device') {
      angle.set(p.id, p.angle)
      pieces.push({ id: p.id, kind: 'machine', angle: p.angle })
      connections.push({ from: portRef(p.input), to: { piece: p.id, port: 'in' } })
    } else {
      const rule = rules.get(p.id)!
      pieces.push({ id: p.id, kind: 'combiner', angle: angle.get(rule.device)! })
      connections.push({ from: portRef(rule.plus), to: { piece: p.id, port: 'plus' } })
      connections.push({ from: portRef(rule.minus), to: { piece: p.id, port: 'minus' } })
    }
  }
  return { pieces, connections }
}

// ---- What the lab shows ----

/** Differences smaller than this are treated as exact. */
export const EXACT = 1e-12

export interface DeviceReading {
  id: string
  /** Share of all particles that reach the device. */
  enters: number
  /**
   * Chance that a particle entering the device leaves by + or −; they add
   * to 1. Null when no particles reach the device.
   */
  plus: number | null
  minus: number | null
  /** Shares of all particles in each output beam. */
  plusShare: number
  minusShare: number
  /** Polarization r (0 to 1) and spin direction α (degrees) of the particles entering. */
  r: number | null
  alpha: number | undefined
}

export interface JunctionReading {
  id: string
  rule: JunctionRule
  /** Share of all particles that reach the junction (both beams). */
  enters: number
  /**
   * Of the particles entering the junction, the share that leave in the
   * combined beam (1 for a perfect recombination) and the share lost (the
   * two missed beams added). Null when no particles reach it.
   */
  combined: number | null
  lost: number | null
  combinedShare: number
  lostShare: number
}

export interface BenchReading {
  analysis: Analysis
  experiment: Experiment
  devices: Map<string, DeviceReading>
  junctions: Map<string, JunctionReading>
  /** Share of all particles in each channel, by channel key ("d1.plus"). */
  share: Map<string, number>
  /**
   * Where particles end, for firing: every open channel and every junction's
   * lost beam, with the model's exact share and the index of the model
   * counter it corresponds to.
   */
  ends: { kind: 'open' | 'lost'; channel: string; part: string; share: number; counters: number[] }[]
}

/** Calculate a bench exactly with the model. */
export function readBench(bench: Bench): BenchReading {
  const rules = junctionRules(bench)
  const experiment = benchToExperiment(bench, rules)
  const analysis = analyzeExperiment(experiment)
  const fraction = (id: string) => analysis.beamById.get(id)?.fraction ?? 0
  const share = new Map<string, number>()
  for (const c of allChannels(bench)) share.set(channelKey(c), fraction(channelKey(c)))

  const devices = new Map<string, DeviceReading>()
  const junctions = new Map<string, JunctionReading>()
  for (const p of bench.parts) {
    if (p.kind === 'device') {
      const inBeam = analysis.beamById.get(channelKey(p.input))!
      const enters = inBeam.fraction
      const plusShare = fraction(`${p.id}.plus`)
      const minusShare = fraction(`${p.id}.minus`)
      const reached = enters >= EMPTY_BEAM
      const plus = reached ? plusShare / enters : null
      devices.set(p.id, {
        id: p.id,
        enters,
        plus,
        minus: plus === null ? null : 1 - plus,
        plusShare,
        minusShare,
        r: inBeam.polarization,
        alpha: inBeam.direction,
      })
    } else {
      const enters = fraction(channelKey(p.inputs[0])) + fraction(channelKey(p.inputs[1]))
      const combinedShare = fraction(`${p.id}.out`)
      const lostShare = fraction(`${p.id}.missedPlus`) + fraction(`${p.id}.missedMinus`)
      const reached = enters >= EMPTY_BEAM
      junctions.set(p.id, {
        id: p.id,
        rule: rules.get(p.id)!,
        enters,
        combined: reached ? combinedShare / enters : null,
        lost: reached ? lostShare / enters : null,
        combinedShare,
        lostShare,
      })
    }
  }

  const counterIndex = new Map<string, number>()
  analysis.counters.forEach((c, i) => counterIndex.set(`${c.source.piece}.${c.source.port}`, i))
  const ends: BenchReading['ends'] = []
  for (const c of openChannels(bench)) {
    const key = channelKey(c)
    ends.push({ kind: 'open', channel: key, part: c.part, share: fraction(key), counters: [counterIndex.get(key)!] })
  }
  for (const p of bench.parts) {
    if (p.kind !== 'junction') continue
    const j = junctions.get(p.id)!
    ends.push({
      kind: 'lost',
      channel: `${p.id}.lost`,
      part: p.id,
      share: j.lostShare,
      counters: [counterIndex.get(`${p.id}.missedPlus`)!, counterIndex.get(`${p.id}.missedMinus`)!],
    })
  }
  return { analysis, experiment, devices, junctions, share, ends }
}

/**
 * A probability as the lab shows it: at most one decimal, "–" when no
 * particles arrive, and never rounded into a false 0% or 100%: values that
 * are not exactly 0 or 1 (within 1e-12) show as "<0.1%" or ">99.9%".
 */
export function formatPercent(p: number | null): string {
  if (p === null) return '–'
  if (p <= EXACT) return '0%'
  if (p >= 1 - EXACT) return '100%'
  const pct = p * 100
  if (pct < 0.05) return '<0.1%'
  if (pct >= 99.95) return '>99.9%'
  return `${Number(pct.toFixed(1))}%`
}

/** The device's name on the bench: SG_z, SG_x, or SG_θ. */
export function deviceName(d: BenchDevice): string {
  return d.type === 'z' ? 'SG_z' : d.type === 'x' ? 'SG_x' : 'SG_θ'
}

// ---- Ready-made benches ----

const dev = (id: string, type: DeviceType, input: Channel, angle?: number): BenchDevice => ({
  id,
  kind: 'device',
  type,
  angle: angle ?? (type === 'z' ? 0 : type === 'x' ? 90 : 45),
  input,
})
const ch = (part: string, port: Channel['port']): Channel => ({ part, port })

export interface BenchExample {
  id: string
  name: string
  bench: Bench
}

/** The opening state: the oven and one SG_z. */
export const OPENING_BENCH: Bench = { parts: [dev('d1', 'z', OVEN_CHANNEL)] }

export const BENCH_EXAMPLES: BenchExample[] = [
  {
    id: 'z-z',
    name: 'Z → Z',
    bench: { parts: [dev('d1', 'z', OVEN_CHANNEL), dev('d2', 'z', ch('d1', 'plus'))] },
  },
  {
    id: 'z-x-z',
    name: 'Z → X → Z',
    bench: {
      parts: [dev('d1', 'z', OVEN_CHANNEL), dev('d2', 'x', ch('d1', 'plus')), dev('d3', 'z', ch('d2', 'plus'))],
    },
  },
  {
    id: 'z-x-theta',
    name: 'Z → X → θ',
    bench: {
      parts: [
        dev('d1', 'z', OVEN_CHANNEL),
        dev('d2', 'x', ch('d1', 'plus')),
        dev('d3', 'theta', ch('d2', 'plus'), 60),
      ],
    },
  },
  {
    id: 'z-x-combine-z',
    name: 'Z → X → combine → Z',
    bench: {
      parts: [
        dev('d1', 'z', OVEN_CHANNEL),
        dev('d2', 'x', ch('d1', 'plus')),
        { id: 'j1', kind: 'junction', inputs: [ch('d2', 'plus'), ch('d2', 'minus')] },
        dev('d3', 'z', ch('j1', 'out')),
      ],
    },
  },
  {
    id: 'z-x-z-combine-z',
    name: 'Z → X → Z on one path → combine → Z',
    bench: {
      parts: [
        dev('d1', 'z', OVEN_CHANNEL),
        dev('d2', 'x', ch('d1', 'plus')),
        dev('d3', 'z', ch('d2', 'plus')),
        { id: 'j1', kind: 'junction', inputs: [ch('d3', 'plus'), ch('d2', 'minus')] },
        dev('d4', 'z', ch('j1', 'out')),
      ],
    },
  },
]
