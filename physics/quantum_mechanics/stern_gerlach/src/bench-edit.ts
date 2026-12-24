import {
  type Bench,
  type BenchDevice,
  type BenchPart,
  type Channel,
  type DeviceType,
  MAX_BENCH_DEVICES,
  OVEN_ID,
  canCombine,
  combiningRule,
  consumerOf,
  deviceCount,
  openChannels,
  sameChannel,
} from './bench'

/*
 * The lab's editing actions. Each takes a bench and returns a new one; the
 * old bench is never changed, so undo can keep it. An action that is not
 * allowed returns the bench unchanged (the same object).
 */

/** A new SG_θ starts here. */
export const NEW_THETA_ANGLE = 45

function nextId(bench: Bench, prefix: 'd' | 'j'): string {
  let n = 0
  for (const p of bench.parts) {
    if (p.id.startsWith(prefix)) n = Math.max(n, Number(p.id.slice(1)) || 0)
  }
  return `${prefix}${n + 1}`
}

const isOpen = (bench: Bench, c: Channel) => openChannels(bench).some((o) => sameChannel(o, c))

/** Attach a device of the given type to an open channel. Returns the new bench and the device's id. */
export function addDevice(bench: Bench, at: Channel, type: DeviceType): { bench: Bench; id: string | null } {
  if (deviceCount(bench) >= MAX_BENCH_DEVICES || !isOpen(bench, at)) return { bench, id: null }
  const id = nextId(bench, 'd')
  const angle = type === 'z' ? 0 : type === 'x' ? 90 : NEW_THETA_ANGLE
  const device: BenchDevice = { id, kind: 'device', type, angle, input: at }
  return { bench: { parts: [...bench.parts, device] }, id }
}

/** Join two open channels into one beam. `a` is the one chosen first. */
export function combine(bench: Bench, a: Channel, b: Channel): { bench: Bench; id: string | null } {
  if (!isOpen(bench, a) || !isOpen(bench, b) || !canCombine(bench, a, b)) return { bench, id: null }
  const id = nextId(bench, 'j')
  return { bench: { parts: [...bench.parts, { id, kind: 'junction', inputs: [a, b] }] }, id }
}

/** Change a device's type. SG_z sets 0°, SG_x 90°, and SG_θ starts at 45° unless it already was one. */
export function setType(bench: Bench, id: string, type: DeviceType): Bench {
  const d = bench.parts.find((p) => p.id === id)
  if (!d || d.kind !== 'device' || d.type === type) return bench
  const angle = type === 'z' ? 0 : type === 'x' ? 90 : NEW_THETA_ANGLE
  return replace(bench, { ...d, type, angle })
}

/** Set an SG_θ's angle, kept between 0° and 180° and rounded to 0.1°. */
export function setAngle(bench: Bench, id: string, angle: number): Bench {
  const d = bench.parts.find((p) => p.id === id)
  if (!d || d.kind !== 'device' || d.type !== 'theta' || !Number.isFinite(angle)) return bench
  const clean = Math.round(Math.min(180, Math.max(0, angle)) * 10) / 10
  if (clean === d.angle) return bench
  return replace(bench, { ...d, angle: clean })
}

function replace(bench: Bench, part: BenchPart): Bench {
  return { parts: bench.parts.map((p) => (p.id === part.id ? part : p)) }
}

/** Every reference to channel `from` now points at `to`. */
function redirect(parts: BenchPart[], from: Channel, to: Channel): BenchPart[] {
  const fix = (c: Channel) => (sameChannel(c, from) ? to : c)
  return parts.map((p) =>
    p.kind === 'device' ? { ...p, input: fix(p.input) } : { ...p, inputs: [fix(p.inputs[0]), fix(p.inputs[1])] },
  )
}

function exists(parts: BenchPart[], c: Channel): boolean {
  return c.part === OVEN_ID || parts.some((p) => p.id === c.part)
}

/**
 * A channel has disappeared: remove what it fed. A device loses its input,
 * so it goes, with everything after it. A junction left with one beam goes,
 * and whatever followed it attaches to that beam.
 */
function cut(parts: BenchPart[], c: Channel): BenchPart[] {
  const consumer = consumerOf({ parts }, c)
  if (!consumer) return parts
  let rest = parts.filter((p) => p.id !== consumer.id)
  if (consumer.kind === 'device') {
    rest = cut(rest, { part: consumer.id, port: 'plus' })
    return cut(rest, { part: consumer.id, port: 'minus' })
  }
  const other = sameChannel(consumer.inputs[0], c) ? consumer.inputs[1] : consumer.inputs[0]
  const out: Channel = { part: consumer.id, port: 'out' }
  if (exists(rest, other) && !sameChannel(other, c)) return redirect(rest, out, other)
  return cut(rest, out)
}

/**
 * Remove a device or junction and close the gap.
 *
 * Device: whatever was on its + channel attaches to the beam that entered
 * it (or, if + had nothing on it, whatever was on −). The other branch is
 * removed. Junction: whatever followed it attaches to the beam from its +
 * side; the other beam becomes open.
 */
export function removePart(bench: Bench, id: string): Bench {
  const target = bench.parts.find((p) => p.id === id)
  if (!target) return bench
  let parts = bench.parts.filter((p) => p.id !== id)
  if (target.kind === 'device') {
    const plus: Channel = { part: id, port: 'plus' }
    const minus: Channel = { part: id, port: 'minus' }
    const keep = consumerOf(bench, plus) ? plus : minus
    const drop = keep === plus ? minus : plus
    parts = redirect(parts, keep, target.input)
    parts = cut(parts, drop)
  } else {
    const rule = combiningRule(bench, target.inputs[0], target.inputs[1])
    const plusSide = rule ? rule.plus : target.inputs[0]
    parts = redirect(parts, { part: id, port: 'out' }, plusSide)
  }
  return { parts }
}
