import {
  type Bench,
  type Channel,
  type JunctionRule,
  OVEN_ID,
  allChannels,
  channelKey,
  consumerOf,
} from '@physics/quantum_mechanics/stern_gerlach/src'

/*
 * Automatic placement of a bench, left to right:
 *   1. Columns: each part goes one column right of the furthest part feeding
 *      it. An open channel's end marker sits in the gap right after its part.
 *   2. Order within a column: long beams get invisible waypoints, then a few
 *      sweeps sort each column by where its beams come from and go to (+
 *      above −), keeping the order with the fewest crossings.
 *   3. Heights: each part sits as close as possible to the beams feeding it
 *      without overlapping its neighbours (a least-squares fit).
 *
 * Every part's slot is tall enough for its probability labels, which sit
 * above and below the part (a junction's to its right, where every beam
 * leaving its column runs straight before it bends). So labels never touch
 * beams or each other, at any size.
 *
 * Placement depends only on how parts are connected, never on angles: the
 * picture stays still while a slider moves. Labels are reserved at their
 * widest ("− >99.9%") for the same reason.
 */

export type NodeKind = 'oven' | 'device' | 'junction' | 'end'
export type BeamKind = 'source' | 'plus' | 'minus' | 'combined'

export interface LayoutNode {
  id: string
  kind: NodeKind
  /** For an end marker: the open channel it ends. */
  channel?: Channel
  layer: number
  x: number
  y: number
  w: number
  h: number
}

export interface LayoutBeam {
  /** The channel's key, e.g. "d1.plus". */
  id: string
  kind: BeamKind
  from: string
  to: string
  /** Points along the beam, x increasing. */
  points: [number, number][]
}

export interface Sizes {
  /** Font size of the probabilities, in px. */
  label: number
  /** Font size of a lost beam's label. */
  lostLabel: number
  /** Scale of devices and gaps (1 = normal). */
  g: number
}

export interface LostStub {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Layout {
  width: number
  height: number
  sizes: Sizes
  nodes: LayoutNode[]
  nodeById: Map<string, LayoutNode>
  beams: LayoutBeam[]
  /** Where each junction's lost beam runs; its label starts at the end. */
  lost: Map<string, LostStub>
  crossings: number
}

/** Width of one character of the probability font (IBM Plex Mono: 0.6 em). */
export const MONO = 0.6

export function partSize(kind: NodeKind, s: Sizes): { w: number; h: number } {
  switch (kind) {
    case 'oven':
      return { w: Math.max(76 * s.g, labelWidth(4, s.label) + 8), h: 52 * s.g }
    case 'device':
      // Never narrower than its widest probability ("+>99.9%" with a small gap), which sits over it.
      return { w: Math.max(108 * s.g, labelWidth(7, s.label) + SIGN_GAP * s.label + 4), h: 88 * s.g }
    case 'junction':
      return { w: Math.max(22, 26 * s.g), h: Math.max(22, 26 * s.g) }
    case 'end':
      return { w: 20, h: 20 }
  }
}

/** The gap between a channel's sign and its number, as a fraction of the font size. */
export const SIGN_GAP = 0.22

/** Width of a probability label of this many characters. */
export function labelWidth(chars: number, size: number): number {
  return chars * MONO * size
}

/** A label's baseline sits this far above (or its top this far below) its beam. */
export const LABEL_GAP = 8
/** Digits and signs reach about this far above the baseline, as a fraction of the font size. */
export const CAP = 0.78

/** Vertical position of a port relative to its part's center. */
export function portY(kind: NodeKind, port: string, side: 'in' | 'out', s: Sizes): number {
  const { h } = partSize(kind, s)
  if (kind === 'device' && side === 'out') return port === 'plus' ? -h / 4 : h / 4
  if (kind === 'junction' && side === 'in') return port === 'plus' ? -h / 4 : h / 4
  return 0
}

/** A lost beam leaves a junction down and to the right; its label starts a little past its end. */
const LOST_DX = 40
const LOST_DY = 26
export const LOST_LABEL_GAP = 16

/**
 * How far a part's labels reach to its right, so beams stay straight under
 * them. Device and oven labels sit above and below the part itself, so only
 * a junction has labels to its right.
 */
function labelBand(kind: NodeKind, s: Sizes, canLose: boolean): number {
  if (kind !== 'junction') return 0
  const combined = labelWidth(6, s.label) + 12 // ">99.9%"
  return canLose ? Math.max(combined, LOST_DX * s.g + LOST_LABEL_GAP + labelWidth(11, s.lostLabel)) : combined // "lost >99.9%"
}

/**
 * A junction joining exactly the two channels of one device restores that
 * device's beam at every angle, so it can never lose particles and needs no
 * room for a lost beam.
 */
export function canLose(rule: JunctionRule): boolean {
  return !(rule.plus.part === rule.device && rule.minus.part === rule.device)
}

/** Room above and below a part's center that it and its labels need. */
function slotHalf(kind: NodeKind, s: Sizes): { up: number; down: number } {
  const { h } = partSize(kind, s)
  const label = LABEL_GAP + CAP * s.label + 4
  switch (kind) {
    case 'device':
      // "+ 50%" above the box, "− 50%" below it.
      return { up: h / 2 + label, down: h / 2 + label }
    case 'junction':
      return { up: Math.max(h / 2, label), down: (h / 2) * 0.7 + LOST_DY * s.g + 0.35 * s.lostLabel + 6 }
    case 'oven':
      return { up: h / 2 + label, down: h / 2 }
    default:
      return { up: h / 2, down: h / 2 }
  }
}

interface Slot {
  id: string
  node: LayoutNode | null
  up: number
  down: number
  pos: number
}

interface Segment {
  from: Slot
  fromOff: number
  to: Slot
  toOff: number
}

const WAYPOINT = 8
const GAP = 14
const MARGIN = 16

/**
 * Place every part, end marker and beam of a bench.
 * `rules` gives each junction's + and − beams, which decide its port order.
 */
export function layoutBench(bench: Bench, rules: Map<string, JunctionRule>, s: Sizes): Layout {
  // ---- The graph: parts, end markers, and the beams between them ----
  interface Edge {
    channel: Channel
    to: string
    toPort: string
  }
  const kindOf = new Map<string, NodeKind>([[OVEN_ID, 'oven']])
  const order: string[] = [OVEN_ID]
  const edges: Edge[] = []
  for (const p of bench.parts) {
    kindOf.set(p.id, p.kind)
    order.push(p.id)
    if (p.kind === 'device') edges.push({ channel: p.input, to: p.id, toPort: 'in' })
    else {
      const rule = rules.get(p.id)!
      edges.push({ channel: rule.plus, to: p.id, toPort: 'plus' })
      edges.push({ channel: rule.minus, to: p.id, toPort: 'minus' })
    }
  }
  const endChannel = new Map<string, Channel>()
  for (const c of allChannels(bench)) {
    if (consumerOf(bench, c)) continue
    const id = `end:${channelKey(c)}`
    kindOf.set(id, 'end')
    endChannel.set(id, c)
    order.push(id)
    edges.push({ channel: c, to: id, toPort: 'in' })
  }

  // ---- 1. Columns ----
  const layerOf = new Map<string, number>([[OVEN_ID, 0]])
  for (const id of order) {
    if (id === OVEN_ID) continue
    const into = edges.filter((e) => e.to === id)
    if (kindOf.get(id) === 'end') layerOf.set(id, layerOf.get(into[0].channel.part)! + 1)
    else layerOf.set(id, Math.max(...into.map((e) => layerOf.get(e.channel.part)! + 2)))
  }
  const layers = Math.max(...layerOf.values()) + 1

  const nodes: LayoutNode[] = order.map((id) => {
    const kind = kindOf.get(id)!
    const node: LayoutNode = { id, kind, layer: layerOf.get(id)!, x: 0, y: 0, ...partSize(kind, s) }
    const channel = endChannel.get(id)
    if (channel) node.channel = channel
    return node
  })
  const nodeById = new Map(nodes.map((n) => [n.id, n]))

  // ---- 2. Order within columns ----
  const columns: Slot[][] = Array.from({ length: layers }, () => [])
  const slotOf = new Map<string, Slot>()
  for (const n of nodes) {
    const slot: Slot = { id: n.id, node: n, ...slotHalf(n.kind, s), pos: 0 }
    columns[n.layer].push(slot)
    slotOf.set(n.id, slot)
  }
  const unit = 100 // port offsets count as a fraction of one slot when ordering
  const chains = new Map<string, Slot[]>()
  const segments: Segment[] = []
  for (const e of edges) {
    const src = nodeById.get(e.channel.part)!
    const dst = nodeById.get(e.to)!
    const chain: Slot[] = [slotOf.get(src.id)!]
    for (let c = src.layer + 1; c < dst.layer; c++) {
      const w: Slot = { id: `${channelKey(e.channel)}@${c}`, node: null, up: WAYPOINT / 2, down: WAYPOINT / 2, pos: 0 }
      columns[c].push(w)
      chain.push(w)
    }
    chain.push(slotOf.get(dst.id)!)
    chains.set(channelKey(e.channel), chain)
    for (let k = 0; k + 1 < chain.length; k++) {
      segments.push({
        from: chain[k],
        fromOff: k === 0 ? portY(src.kind, e.channel.port, 'out', s) / unit : 0,
        to: chain[k + 1],
        toOff: k + 2 === chain.length ? portY(dst.kind, e.toPort, 'in', s) / unit : 0,
      })
    }
  }
  const incoming = new Map<Slot, Segment[]>()
  const outgoing = new Map<Slot, Segment[]>()
  for (const g of segments) {
    incoming.set(g.to, [...(incoming.get(g.to) ?? []), g])
    outgoing.set(g.from, [...(outgoing.get(g.from) ?? []), g])
  }

  const renumber = () => columns.forEach((col) => col.forEach((sl, i) => (sl.pos = i)))
  const firstSeen = new Map<Slot, number>()
  let seen = 0
  const visit = (sl: Slot) => {
    if (firstSeen.has(sl)) return
    firstSeen.set(sl, seen++)
    for (const g of [...(outgoing.get(sl) ?? [])].sort((a, b) => a.fromOff - b.fromOff)) visit(g.to)
  }
  columns[0].forEach(visit)
  columns.forEach((col) => col.sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0)))
  renumber()

  const colIndex = new Map<Slot, number>()
  columns.forEach((col, c) => col.forEach((sl) => colIndex.set(sl, c)))
  const countCrossings = () => {
    let total = 0
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const a = segments[i]
        const b = segments[j]
        if (colIndex.get(a.from) !== colIndex.get(b.from)) continue
        const da = a.from.pos + a.fromOff - (b.from.pos + b.fromOff)
        const db = a.to.pos + a.toOff - (b.to.pos + b.toOff)
        if (da * db < -1e-9) total++
      }
    }
    return total
  }
  const sortBy = (col: Slot[], key: (sl: Slot) => number | null) => {
    const keyed = col.map((sl) => ({ sl, k: key(sl) ?? sl.pos }))
    keyed.sort((a, b) => a.k - b.k || a.sl.pos - b.sl.pos)
    keyed.forEach(({ sl }, i) => {
      col[i] = sl
      sl.pos = i
    })
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  let best = columns.map((c) => [...c])
  let bestCrossings = countCrossings()
  for (let pass = 0; pass < 6 && bestCrossings > 0; pass++) {
    for (let c = 1; c < layers; c++) {
      sortBy(columns[c], (sl) => mean((incoming.get(sl) ?? []).map((g) => g.from.pos + g.fromOff - g.toOff)))
    }
    for (let c = layers - 2; c >= 0; c--) {
      sortBy(columns[c], (sl) => mean((outgoing.get(sl) ?? []).map((g) => g.to.pos + g.toOff - g.fromOff)))
    }
    const now = countCrossings()
    if (now < bestCrossings) {
      bestCrossings = now
      best = columns.map((c) => [...c])
    }
  }
  best.forEach((col, c) => (columns[c] = col))
  renumber()

  // ---- 3. Heights ----
  const y = new Map<Slot, number>()
  for (let c = 0; c < layers; c++) {
    const col = columns[c]
    const desired = col.map((sl) => {
      const ins = incoming.get(sl) ?? []
      if (ins.length === 0) return 0
      return ins.reduce((sum, g) => sum + y.get(g.from)! + (g.fromOff - g.toOff) * unit, 0) / ins.length
    })
    const placed = fitInOrder(desired, col, GAP * s.g)
    col.forEach((sl, i) => y.set(sl, placed[i]))
  }

  // ---- x positions: each column as wide as its widest part and its labels ----
  const colX: number[] = []
  const half: number[] = []
  const bandEnd: number[] = [] // beams leaving column c run straight until here
  const hasEnds: boolean[] = []
  let cursor = MARGIN
  for (let c = 0; c < layers; c++) {
    const col = columns[c]
    if (c % 2 === 0) {
      const w = Math.max(0, ...col.map((sl) => (sl.node ? sl.node.w : 0)))
      const band = Math.max(
        0,
        ...col.map((sl) => (sl.node ? labelBand(sl.node.kind, s, sl.node.kind === 'junction' && canLose(rules.get(sl.id)!)) : 0)),
      )
      half[c] = w / 2
      colX[c] = cursor + w / 2
      bandEnd[c] = colX[c] + w / 2 + band
      cursor = bandEnd[c]
    } else {
      // End markers sit just past the column before; then room for beams to bend.
      hasEnds[c] = col.some((sl) => sl.node?.kind === 'end')
      half[c] = 0
      colX[c] = cursor + (hasEnds[c] ? 34 : 26 * s.g)
      bandEnd[c] = colX[c]
      cursor = colX[c] + (hasEnds[c] ? 12 + 44 * s.g : 26 * s.g)
    }
  }

  let top = Infinity
  let bottom = -Infinity
  for (const col of columns) {
    for (const sl of col) {
      top = Math.min(top, y.get(sl)! - sl.up)
      bottom = Math.max(bottom, y.get(sl)! + sl.down)
    }
  }
  const shift = MARGIN - top
  for (const col of columns) {
    for (const sl of col) {
      y.set(sl, y.get(sl)! + shift)
      if (sl.node) {
        sl.node.x = colX[sl.node.layer]
        sl.node.y = y.get(sl)!
      }
    }
  }

  // ---- Beams ----
  const beams: LayoutBeam[] = edges.map((e) => {
    const key = channelKey(e.channel)
    const chain = chains.get(key)!
    const src = nodeById.get(e.channel.part)!
    const dst = nodeById.get(e.to)!
    const sy = src.y + portY(src.kind, e.channel.port, 'out', s)
    const knots: [number, number][] = [[src.x + src.w / 2, sy], [bandEnd[src.layer], sy]]
    for (let k = 1; k + 1 < chain.length; k++) {
      const c = colIndex.get(chain[k])!
      const wy = y.get(chain[k])!
      // Through a column of parts: straight across it and its labels.
      if (c % 2 === 0) knots.push([colX[c] - half[c] - 6, wy], [bandEnd[c], wy])
      // Level past a gap's end markers, so a passing beam never bends across one.
      else if (hasEnds[c]) knots.push([colX[c] - 12, wy], [colX[c] + 12, wy])
      else knots.push([colX[c], wy])
    }
    // Reach the target's height before entering its column, so a beam into a
    // narrow part never bends past a wider neighbour or its labels.
    const ty = dst.y + portY(dst.kind, e.toPort, 'in', s)
    if (dst.layer % 2 === 0 && dst.w / 2 < half[dst.layer]) knots.push([colX[dst.layer] - half[dst.layer] - 6, ty])
    knots.push([dst.x - dst.w / 2, ty])
    const kind: BeamKind =
      src.kind === 'oven' ? 'source' : src.kind === 'junction' ? 'combined' : e.channel.port === 'plus' ? 'plus' : 'minus'
    return { id: key, kind, from: src.id, to: dst.id, points: smoothThrough(knots) }
  })

  const lost = new Map<string, LostStub>()
  for (const n of nodes) {
    if (n.kind !== 'junction') continue
    const x0 = n.x + (n.w / 2) * 0.7
    const y0 = n.y + (n.h / 2) * 0.7
    lost.set(n.id, { x0, y0, x1: x0 + LOST_DX * s.g, y1: y0 + LOST_DY * s.g })
  }

  const width = Math.max(cursor, ...nodes.map((n) => n.x + n.w / 2)) + MARGIN
  const height = bottom + shift + MARGIN
  return { width, height, sizes: s, nodes, nodeById, beams, lost, crossings: bestCrossings }
}

/**
 * Least-squares heights for items kept in order without overlapping:
 * minimize Σ(yᵢ − desiredᵢ)² with yᵢ ≥ yᵢ₋₁ + downᵢ₋₁ + upᵢ + gap. Shifting by
 * the running total of separations turns this into fitting a non-decreasing
 * sequence, solved exactly by pooling adjacent violators.
 */
export function fitInOrder(desired: number[], extents: { up: number; down: number }[], gap: number): number[] {
  const offset: number[] = []
  desired.forEach((_, i) => {
    offset.push(i === 0 ? 0 : offset[i - 1] + extents[i - 1].down + extents[i].up + gap)
  })
  const target = desired.map((d, i) => d - offset[i])
  const blocks: { value: number; count: number }[] = []
  for (const t of target) {
    blocks.push({ value: t, count: 1 })
    while (blocks.length > 1 && blocks[blocks.length - 2].value > blocks[blocks.length - 1].value) {
      const b = blocks.pop()!
      const a = blocks.pop()!
      const count = a.count + b.count
      blocks.push({ value: (a.value * a.count + b.value * b.count) / count, count })
    }
  }
  const z: number[] = []
  for (const b of blocks) for (let k = 0; k < b.count; k++) z.push(b.value)
  return z.map((v, i) => v + offset[i])
}

/** A smooth curve through the knots, flat at each knot, sampled as points. */
function smoothThrough(knots: [number, number][]): [number, number][] {
  const out: [number, number][] = [knots[0]]
  for (let k = 0; k + 1 < knots.length; k++) {
    const [x0, y0] = out[out.length - 1]
    const [x1, y1] = knots[k + 1]
    if (x1 <= x0 + 0.01) continue
    const steps = Math.abs(y1 - y0) < 0.5 ? 1 : 18
    for (let i = 1; i <= steps; i++) {
      const u = i / steps
      const sm = u * u * (3 - 2 * u)
      out.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * sm])
    }
  }
  return out
}

/** The point on a beam at a given x, or null if the beam does not reach that x. */
export function pointAtX(points: [number, number][], x: number): [number, number] | null {
  if (x < points[0][0] || x > points[points.length - 1][0]) return null
  let lo = 0
  let hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid][0] <= x) lo = mid
    else hi = mid
  }
  const [xa, ya] = points[lo]
  const [xb, yb] = points[hi]
  const t = xb === xa ? 0 : (x - xa) / (xb - xa)
  return [x, ya + (yb - ya) * t]
}

export interface FitOptions {
  /** Probability font size in px. */
  label: number
  minG: number
  maxG: number
}

/**
 * The largest picture that fits the space: devices and gaps scale between
 * minG and maxG while the probabilities keep their size. If even minG does
 * not fit, `shrink` (< 1) says how much smaller everything would have to be.
 */
export function fitBench(
  bench: Bench,
  rules: Map<string, JunctionRule>,
  avail: { w: number; h: number },
  opts: FitOptions,
): { layout: Layout; shrink: number } {
  const make = (g: number) => layoutBench(bench, rules, { label: opts.label, lostLabel: Math.round(opts.label * 0.62), g })
  const fits = (l: Layout) => l.width <= avail.w && l.height <= avail.h
  const largest = make(opts.maxG)
  if (fits(largest)) return { layout: largest, shrink: 1 }
  let layout = make(opts.minG)
  if (!fits(layout)) return { layout, shrink: Math.min(avail.w / layout.width, avail.h / layout.height) }
  let lo = opts.minG
  let hi = opts.maxG
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2
    const l = make(mid)
    if (fits(l)) {
      lo = mid
      layout = l
    } else hi = mid
  }
  return { layout, shrink: 1 }
}
