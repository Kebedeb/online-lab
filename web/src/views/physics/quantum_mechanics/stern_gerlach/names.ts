import {
  type Bench,
  type BenchReading,
  type Channel,
  OVEN_ID,
  consumerOf,
  deviceName,
  formatAngle,
  formatPercent,
  openChannels,
  sameChannel,
} from '@physics/quantum_mechanics/stern_gerlach/src'

/*
 * Names a visitor sees. Devices are numbered 1, 2, … and junctions lettered
 * A, B, … in the order particles meet them, so the table can refer to them.
 */

export interface Names {
  /** "1", "2", … for devices; "A", "B", … for junctions. */
  tag: Map<string, string>
  /** "SG_z 1", "SG_θ 3", "Junction A", "Oven". */
  part: (id: string) => string
  /** "SG_z 1 +", "Junction A combined", "Oven beam". */
  channel: (c: Channel) => string
}

export function letter(n: number): string {
  return String.fromCharCode(65 + n)
}

export function makeNames(bench: Bench): Names {
  const tag = new Map<string, string>()
  let devices = 0
  let junctions = 0
  for (const p of bench.parts) tag.set(p.id, p.kind === 'device' ? String(++devices) : letter(junctions++))
  const byId = new Map(bench.parts.map((p) => [p.id, p]))
  const part = (id: string) => {
    if (id === OVEN_ID) return 'Oven'
    const p = byId.get(id)
    if (!p) return id
    return p.kind === 'device' ? `${deviceName(p)} ${tag.get(id)}` : `Junction ${tag.get(id)}`
  }
  const channel = (c: Channel) => {
    if (c.part === OVEN_ID) return 'Oven beam'
    const p = byId.get(c.part)
    if (p?.kind === 'junction') return `${part(c.part)} combined`
    return `${part(c.part)} ${c.port === 'plus' ? '+' : '−'}`
  }
  return { tag, part, channel }
}

/** The bench in words, for screen readers: every part, channel and connection. */
export function describeBench(bench: Bench, reading: BenchReading, names: Names): string[] {
  const open = openChannels(bench)
  const where = (c: Channel) => {
    if (open.some((o) => sameChannel(o, c))) return 'open'
    const to = consumerOf(bench, c)
    return to ? `to ${names.part(to.id)}` : 'open'
  }
  const lines = [`Oven: beam 100%, ${where({ part: OVEN_ID, port: 'out' })}.`]
  for (const p of bench.parts) {
    if (p.kind === 'device') {
      const d = reading.devices.get(p.id)!
      lines.push(
        `${names.part(p.id)}, axis at ${formatAngle(p.angle)}: + ${formatPercent(d.plus)}, ${where({ part: p.id, port: 'plus' })}; − ${formatPercent(d.minus)}, ${where({ part: p.id, port: 'minus' })}.`,
      )
    } else {
      const j = reading.junctions.get(p.id)!
      const lost = j.lost !== null && j.lost > 1e-12 ? `; lost ${formatPercent(j.lost)}` : ''
      lines.push(
        `${names.part(p.id)} joins ${names.channel(j.rule.plus)} and ${names.channel(j.rule.minus)}: combined ${formatPercent(j.combined)}, ${where({ part: p.id, port: 'out' })}${lost}.`,
      )
    }
  }
  return lines
}
