import { describe, expect, it } from 'vitest'
import {
  BENCH_EXAMPLES,
  type Bench,
  MAX_BENCH_DEVICES,
  OPENING_BENCH,
  addDevice,
  canCombine,
  combine,
  createRandom,
  deviceCount,
  junctionRules,
  openChannels,
} from '@physics/quantum_mechanics/stern_gerlach/src'
import { CAP, LABEL_GAP, LOST_LABEL_GAP, type Layout, MONO, type Sizes, SIGN_GAP, canLose, layoutBench } from './layout'

/*
 * No labels, numbers, parts or beams overlap, for any bench the editor can
 * build. Labels are measured at their widest ("+>99.9%", "lost >99.9%").
 */

interface Box {
  what: string
  x0: number
  y0: number
  x1: number
  y1: number
}

function boxes(layout: Layout, lossy: Set<string>): { labels: Box[]; solids: Box[] } {
  const s = layout.sizes
  const cap = CAP * s.label
  const deviceLabel = 7 * MONO * s.label + SIGN_GAP * s.label
  const labels: Box[] = []
  const solids: Box[] = []
  for (const n of layout.nodes) {
    const box = { x0: n.x - n.w / 2, y0: n.y - n.h / 2, x1: n.x + n.w / 2, y1: n.y + n.h / 2 }
    solids.push({ what: n.id, ...box })
    if (n.kind === 'device') {
      const top = box.y0 - LABEL_GAP
      const bottom = box.y1 + LABEL_GAP + cap
      labels.push({ what: `${n.id} +`, x0: box.x1 - deviceLabel, y0: top - cap, x1: box.x1, y1: top })
      labels.push({ what: `${n.id} −`, x0: box.x1 - deviceLabel, y0: bottom - cap, x1: box.x1, y1: bottom })
    } else if (n.kind === 'oven' && layout.nodeById.has('end:oven.out')) {
      const top = box.y0 - LABEL_GAP
      labels.push({ what: 'oven', x0: box.x1 - 4 * MONO * s.label, y0: top - cap, x1: box.x1, y1: top })
    } else if (n.kind === 'junction') {
      const x = box.x1 + 6
      labels.push({ what: `${n.id} combined`, x0: x, y0: n.y - LABEL_GAP - cap, x1: x + 6 * MONO * s.label, y1: n.y - LABEL_GAP })
    }
  }
  // A junction joining both channels of one device never shows a lost beam.
  for (const [id, l] of layout.lost) {
    if (!lossy.has(id)) continue
    const x = l.x1 + LOST_LABEL_GAP
    const base = l.y1 + 0.35 * s.lostLabel
    labels.push({ what: `${id} lost`, x0: x, y0: base - CAP * s.lostLabel, x1: x + 11 * MONO * s.lostLabel, y1: base })
  }
  return { labels, solids }
}

const overlap = (a: Box, b: Box, pad = 0.5) => a.x0 < b.x1 - pad && b.x0 < a.x1 - pad && a.y0 < b.y1 - pad && b.y0 < a.y1 - pad
const inside = (x: number, y: number, b: Box, pad = 0.5) => x > b.x0 + pad && x < b.x1 - pad && y > b.y0 + pad && y < b.y1 - pad

function problems(bench: Bench, s: Sizes): string[] {
  const rules = junctionRules(bench)
  const layout = layoutBench(bench, rules, s)
  const lossy = new Set([...rules].filter(([, r]) => canLose(r)).map(([id]) => id))
  const { labels, solids } = boxes(layout, lossy)
  const out: string[] = []
  const all = [...labels, ...solids]
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (overlap(all[i], all[j])) out.push(`${all[i].what} overlaps ${all[j].what}`)
    }
  }
  // Beams may touch only the two parts they join; lost beams only their junction.
  const lines = [
    ...layout.beams.map((b) => ({ id: b.id, ends: [b.from, b.to], pts: b.points })),
    ...[...layout.lost].filter(([id]) => lossy.has(id)).map(([id, l]) => ({ id: `${id}.lost`, ends: [id], pts: [[l.x0, l.y0], [l.x1, l.y1]] as [number, number][] })),
  ]
  for (const line of lines) {
    for (let k = 0; k + 1 < line.pts.length; k++) {
      const [xa, ya] = line.pts[k]
      const [xb, yb] = line.pts[k + 1]
      for (let t = 0; t <= 1; t += 0.25) {
        const x = xa + (xb - xa) * t
        const y = ya + (yb - ya) * t
        for (const b of labels) if (inside(x, y, b)) out.push(`beam ${line.id} crosses label ${b.what}`)
        for (const b of solids) if (!line.ends.includes(b.what) && inside(x, y, b)) out.push(`beam ${line.id} crosses ${b.what}`)
      }
    }
  }
  return [...new Set(out)]
}

const DESKTOP: Sizes = { label: 28, lostLabel: 17, g: 1 }
const SIZES: Sizes[] = [DESKTOP, { label: 28, lostLabel: 17, g: 0.7 }, { label: 22, lostLabel: 14, g: 0.8 }, { label: 28, lostLabel: 17, g: 1.25 }]

describe('bench layout', () => {
  it('the opening bench and every example: nothing overlaps, at every size', () => {
    for (const s of SIZES) {
      expect(problems(OPENING_BENCH, s)).toEqual([])
      expect(problems({ parts: [] }, s)).toEqual([])
      for (const ex of BENCH_EXAMPLES) expect(problems(ex.bench, s), ex.name).toEqual([])
    }
  })

  it('1,000 random benches built by the editor: nothing overlaps', () => {
    const random = createRandom(99)
    const pick = <T,>(xs: T[]): T => xs[Math.floor(random() * xs.length)]
    let crossings = 0
    let worst = ''
    for (let n = 0; n < 1000; n++) {
      let bench: Bench = { parts: [] }
      const steps = 2 + Math.floor(random() * 10)
      for (let k = 0; k < steps; k++) {
        const open = openChannels(bench)
        if (random() < 0.55 && deviceCount(bench) < MAX_BENCH_DEVICES) {
          bench = addDevice(bench, pick(open), pick(['z', 'x', 'theta'] as const)).bench
        } else {
          const a = pick(open)
          const others = open.filter((c) => canCombine(bench, a, c))
          if (others.length) bench = combine(bench, a, pick(others)).bench
        }
      }
      const s = SIZES[n % SIZES.length]
      const found = problems(bench, s)
      if (found.length) worst = `${JSON.stringify(bench)} at ${JSON.stringify(s)}: ${found.join('; ')}`
      expect(found, worst).toEqual([])
      crossings += layoutBench(bench, junctionRules(bench), s).crossings
    }
    console.log(`average beam crossings per bench: ${(crossings / 1000).toFixed(2)}`)
  }, 60_000)

  it('placement does not depend on angles', () => {
    const a = BENCH_EXAMPLES[2].bench
    const b: Bench = { parts: a.parts.map((p) => (p.kind === 'device' && p.type === 'theta' ? { ...p, angle: 170 } : p)) }
    const la = layoutBench(a, junctionRules(a), DESKTOP)
    const lb = layoutBench(b, junctionRules(b), DESKTOP)
    expect(lb.nodes.map((n) => [n.x, n.y])).toEqual(la.nodes.map((n) => [n.x, n.y]))
  })
})
