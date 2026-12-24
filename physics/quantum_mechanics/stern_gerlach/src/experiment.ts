/**
 * An experiment as plain data: pieces and the connections between them. It
 * contains only strings and numbers, so it can be saved as JSON and loaded
 * again (the planned editor needs this).
 *
 *   {
 *     "pieces": [
 *       { "id": "oven", "kind": "oven" },
 *       { "id": "m1", "kind": "machine", "angle": 0 },
 *       { "id": "m2", "kind": "machine", "angle": 90 }
 *     ],
 *     "connections": [
 *       { "from": { "piece": "oven", "port": "out" }, "to": { "piece": "m1", "port": "in" } },
 *       { "from": { "piece": "m1", "port": "plus" }, "to": { "piece": "m2", "port": "in" } }
 *     ]
 *   }
 *
 * Outputs that are not connected end at their own counter, added
 * automatically. Angles are in degrees, from +z toward +x, 0 to 180.
 */

export type PieceKind = 'oven' | 'machine' | 'combiner' | 'counter'

export interface OvenPiece {
  id: string
  kind: 'oven'
}

/** A Stern–Gerlach machine. 0° is SG_z, 90° is SG_x, anything else is SG_θ. */
export interface MachinePiece {
  id: string
  kind: 'machine'
  angle: number
}

/** A machine run backwards: brings a + beam and a − beam together. */
export interface CombinerPiece {
  id: string
  kind: 'combiner'
  angle: number
}

export interface CounterPiece {
  id: string
  kind: 'counter'
}

export type Piece = OvenPiece | MachinePiece | CombinerPiece | CounterPiece

export interface PortRef {
  piece: string
  port: string
}

export interface Connection {
  from: PortRef
  to: PortRef
}

export interface Experiment {
  pieces: Piece[]
  connections: Connection[]
}

/** Which ports each kind of piece has. */
export const PORTS: Record<PieceKind, { inputs: readonly string[]; outputs: readonly string[] }> = {
  oven: { inputs: [], outputs: ['out'] },
  machine: { inputs: ['in'], outputs: ['plus', 'minus'] },
  combiner: { inputs: ['plus', 'minus'], outputs: ['out', 'missedPlus', 'missedMinus'] },
  counter: { inputs: ['in'], outputs: [] },
}

/** At most this many machines and combiners together. */
export const MAX_DEVICES = 12

const PRESET_TOLERANCE = 1e-9

/** "z" for 0°, "x" for 90°, otherwise null. */
export function presetAxis(angle: number): 'z' | 'x' | null {
  if (Math.abs(angle) < PRESET_TOLERANCE) return 'z'
  if (Math.abs(angle - 90) < PRESET_TOLERANCE) return 'x'
  return null
}

export function formatAngle(angle: number): string {
  return `${Number(angle.toFixed(1))}°`
}

/**
 * The name a visitor sees: "SG_z", "SG_x", "SG_θ 60°", "Combiner x",
 * "Combiner θ 60°", "Oven", "Counter". The name follows the angle.
 */
export function typeName(piece: Piece): string {
  switch (piece.kind) {
    case 'oven':
      return 'Oven'
    case 'counter':
      return 'Counter'
    case 'machine': {
      const axis = presetAxis(piece.angle)
      return axis ? `SG_${axis}` : `SG_θ ${formatAngle(piece.angle)}`
    }
    case 'combiner': {
      const axis = presetAxis(piece.angle)
      return axis ? `Combiner ${axis}` : `Combiner θ ${formatAngle(piece.angle)}`
    }
  }
}

/** The name plus its id, for messages: "SG_x (m2)". */
export function pieceName(piece: Piece): string {
  return `${typeName(piece)} (${piece.id})`
}

/** How a port is named in words: "+ output", "− port", "missed beam from the + port". */
export function portName(kind: PieceKind, port: string): string {
  if (kind === 'machine') return port === 'plus' ? '+ output' : port === 'minus' ? '− output' : 'input'
  if (kind === 'combiner') {
    switch (port) {
      case 'plus':
        return '+ port'
      case 'minus':
        return '− port'
      case 'out':
        return 'combined beam'
      case 'missedPlus':
        return 'missed beam from the + port'
      case 'missedMinus':
        return 'missed beam from the − port'
    }
  }
  if (kind === 'oven') return 'beam'
  return 'input'
}

export class ExperimentError extends Error {
  readonly problems: string[]

  constructor(problems: string[]) {
    super(`This experiment cannot run:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    this.name = 'ExperimentError'
    this.problems = problems
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A beam from one output port to one input port. */
export interface Beam {
  /** "<piece>.<port>" of the output it leaves. */
  id: string
  from: PortRef
  to: PortRef
}

/**
 * A checked experiment, with a counter added at every free output and the
 * pieces in an order where each one comes after everything feeding it.
 */
export interface ResolvedExperiment {
  pieces: Piece[]
  /** Counters added for free outputs. */
  autoCounters: Set<string>
  /** Piece ids, oven first; every piece comes after the pieces feeding it. */
  order: string[]
  beams: Beam[]
  byId: Map<string, Piece>
}

function describeValue(v: unknown): string {
  return v === undefined ? 'nothing' : JSON.stringify(v)
}

/**
 * Check the plain data and every rule. Returns every problem found, each
 * naming the piece in words a visitor can follow. An empty list means the
 * experiment is valid.
 */
export function checkExperiment(data: unknown): string[] {
  try {
    resolveExperiment(data)
    return []
  } catch (err) {
    if (err instanceof ExperimentError) return err.problems
    throw err
  }
}

/** Check an experiment and prepare it for calculation. Throws ExperimentError. */
export function resolveExperiment(data: unknown): ResolvedExperiment {
  const problems: string[] = []
  const fail = (): never => {
    throw new ExperimentError(problems)
  }

  if (!isRecord(data)) {
    problems.push('An experiment must be an object with "pieces" and "connections".')
    fail()
  }
  const raw = data as Record<string, unknown>
  if (!Array.isArray(raw.pieces)) problems.push('The experiment has no list of pieces.')
  if (!Array.isArray(raw.connections)) problems.push('The experiment has no list of connections.')
  if (problems.length) fail()

  // ---- The pieces themselves ----
  const pieces: Piece[] = []
  const byId = new Map<string, Piece>()
  ;(raw.pieces as unknown[]).forEach((p, n) => {
    if (!isRecord(p)) {
      problems.push(`Piece number ${n + 1} is not a piece.`)
      return
    }
    const id = p.id
    if (typeof id !== 'string' || id.trim() === '') {
      problems.push(`Piece number ${n + 1} has no id.`)
      return
    }
    if (byId.has(id)) {
      problems.push(`Two pieces have the same id "${id}". Each piece needs its own id.`)
      return
    }
    const kind = p.kind
    if (kind === 'oven' || kind === 'counter') {
      const piece: Piece = { id, kind }
      pieces.push(piece)
      byId.set(id, piece)
    } else if (kind === 'machine' || kind === 'combiner') {
      const angle = p.angle
      const what = kind === 'machine' ? 'Machine' : 'Combiner'
      if (typeof angle !== 'number' || !Number.isFinite(angle)) {
        problems.push(`${what} "${id}" needs an angle in degrees, got ${describeValue(angle)}.`)
        return
      }
      if (angle < 0 || angle > 180) {
        problems.push(
          `${what} "${id}" is set to ${formatAngle(angle)}. Use an angle from 0° to 180°: turning a further 180° only swaps its + and − sides.`,
        )
        return
      }
      const piece: Piece = { id, kind, angle }
      pieces.push(piece)
      byId.set(id, piece)
    } else {
      problems.push(`Piece "${id}" is of an unknown kind ${describeValue(kind)}.`)
    }
  })

  const ovens = pieces.filter((p) => p.kind === 'oven')
  if (ovens.length === 0) problems.push('The experiment needs an oven to send out atoms.')
  if (ovens.length > 1) {
    problems.push(`The experiment has ${ovens.length} ovens (${ovens.map((o) => o.id).join(', ')}). Use exactly one.`)
  }
  const devices = pieces.filter((p) => p.kind === 'machine' || p.kind === 'combiner').length
  if (devices > MAX_DEVICES) {
    problems.push(
      `The experiment has ${devices} machines and combiners. The limit is ${MAX_DEVICES}, so the picture stays readable.`,
    )
  }
  if (problems.length) fail()

  // ---- Connections ----
  const usedOutputs = new Map<string, Connection>()
  const usedInputs = new Map<string, Connection>()
  const connections: Connection[] = []
  ;(raw.connections as unknown[]).forEach((c, n) => {
    const where = `Connection number ${n + 1}`
    if (!isRecord(c) || !isRecord(c.from) || !isRecord(c.to)) {
      problems.push(`${where} needs a "from" and a "to", each with a piece and a port.`)
      return
    }
    const ends = [c.from, c.to].map((end) => ({ piece: end.piece, port: end.port }))
    if (ends.some((e) => typeof e.piece !== 'string' || typeof e.port !== 'string')) {
      problems.push(`${where} needs a "from" and a "to", each with a piece and a port.`)
      return
    }
    const from = ends[0] as PortRef
    const to = ends[1] as PortRef
    const src = byId.get(from.piece)
    const dst = byId.get(to.piece)
    if (!src) problems.push(`${where} starts at a piece "${from.piece}" that does not exist.`)
    if (!dst) problems.push(`${where} ends at a piece "${to.piece}" that does not exist.`)
    if (!src || !dst) return
    if (!PORTS[src.kind].outputs.includes(from.port)) {
      problems.push(
        PORTS[src.kind].outputs.length === 0
          ? `${pieceName(src)} has no outputs, so no beam can start there.`
          : `${pieceName(src)} has no output called "${from.port}". Its outputs are ${PORTS[src.kind].outputs.join(', ')}.`,
      )
      return
    }
    if (!PORTS[dst.kind].inputs.includes(to.port)) {
      problems.push(
        PORTS[dst.kind].inputs.length === 0
          ? `${pieceName(dst)} cannot take a beam in: it only sends atoms out.`
          : `${pieceName(dst)} has no input called "${to.port}". Its inputs are ${PORTS[dst.kind].inputs.join(', ')}.`,
      )
      return
    }
    const outKey = `${from.piece}.${from.port}`
    const inKey = `${to.piece}.${to.port}`
    if (usedOutputs.has(outKey)) {
      problems.push(
        `The ${portName(src.kind, from.port)} of ${pieceName(src)} is connected twice. A beam cannot be copied, so each output goes to one place.`,
      )
      return
    }
    if (usedInputs.has(inKey)) {
      problems.push(
        `The ${portName(dst.kind, to.port)} of ${pieceName(dst)} receives two beams. Each input takes one beam; use a combiner to bring two together.`,
      )
      return
    }
    const conn = { from, to }
    usedOutputs.set(outKey, conn)
    usedInputs.set(inKey, conn)
    connections.push(conn)
  })
  if (problems.length) fail()

  // ---- Loops and reachability ----
  const next = new Map<string, string[]>()
  const indegree = new Map<string, number>()
  for (const p of pieces) {
    next.set(p.id, [])
    indegree.set(p.id, 0)
  }
  for (const c of connections) {
    next.get(c.from.piece)!.push(c.to.piece)
    indegree.set(c.to.piece, indegree.get(c.to.piece)! + 1)
  }
  // Kahn's algorithm, in the order pieces were listed, so results are stable.
  const order: string[] = []
  const left = new Map(indegree)
  const queue = pieces.filter((p) => left.get(p.id) === 0).map((p) => p.id)
  while (queue.length) {
    const id = queue.shift()!
    order.push(id)
    for (const to of next.get(id)!) {
      left.set(to, left.get(to)! - 1)
      if (left.get(to) === 0) queue.push(to)
    }
  }
  if (order.length < pieces.length) {
    const inLoop = pieces.filter((p) => !order.includes(p.id))
    problems.push(
      `${inLoop.map(pieceName).join(', ')} ${inLoop.length === 1 ? 'feeds' : 'feed'} back into ${inLoop.length === 1 ? 'itself' : 'each other'}. Beams cannot go round in a loop.`,
    )
    fail()
  }

  const oven = ovens[0]
  const reached = new Set<string>([oven.id])
  for (const id of order) {
    if (!reached.has(id)) continue
    for (const to of next.get(id)!) reached.add(to)
  }
  for (const p of pieces) {
    if (reached.has(p.id)) continue
    const fed = indegree.get(p.id)! > 0
    problems.push(
      fed
        ? `${pieceName(p)} is only fed by pieces that no atoms reach. Connect it to a beam that starts at the oven.`
        : `${pieceName(p)} has no beam coming in. Connect it to a beam from the oven, or remove it.`,
    )
  }
  if (problems.length) fail()

  // ---- A counter at every free output ----
  const resolved = [...pieces]
  const autoCounters = new Set<string>()
  const beams: Beam[] = []
  const finalOrder = [...order]
  for (const c of connections) beams.push({ id: `${c.from.piece}.${c.from.port}`, from: c.from, to: c.to })
  for (const id of order) {
    const p = byId.get(id)!
    for (const port of PORTS[p.kind].outputs) {
      const key = `${id}.${port}`
      if (usedOutputs.has(key)) continue
      let counterId = key
      for (let k = 2; byId.has(counterId); k++) counterId = `${key}~${k}`
      const counter: CounterPiece = { id: counterId, kind: 'counter' }
      resolved.push(counter)
      byId.set(counterId, counter)
      autoCounters.add(counterId)
      finalOrder.push(counterId)
      beams.push({ id: key, from: { piece: id, port }, to: { piece: counterId, port: 'in' } })
    }
  }

  return { pieces: resolved, autoCounters, order: finalOrder, beams, byId }
}
