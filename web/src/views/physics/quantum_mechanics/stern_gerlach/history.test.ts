import { describe, expect, it } from 'vitest'
import {
  type Bench,
  type Channel,
  MAX_BENCH_DEVICES,
  OPENING_BENCH,
  addDevice,
  canCombine,
  combine,
  createRandom,
  deviceCount,
  junctionRules,
  openChannels,
  readBench,
  removePart,
  resolveExperiment,
  setAngle,
  setType,
} from '@physics/quantum_mechanics/stern_gerlach/src'
import { change, endGroup, redo, startHistory, undo } from './history'

describe('undo and redo', () => {
  it('undo then redo returns exactly the same bench', () => {
    let h = startHistory(OPENING_BENCH)
    h = change(h, addDevice(h.present, { part: 'd1', port: 'plus' }, 'x').bench)
    const after = h.present
    h = redo(undo(h))
    expect(h.present).toBe(after)
    expect(undo(h).present).toBe(OPENING_BENCH)
  })

  it('one slider drag is one step', () => {
    let h = startHistory(OPENING_BENCH)
    h = change(h, setType(h.present, 'd1', 'theta'))
    const before = h.present
    for (const a of [50, 61, 72.5, 90]) h = change(h, setAngle(h.present, 'd1', a), 'drag-1')
    h = endGroup(h)
    expect(h.past).toHaveLength(2)
    expect(undo(h).present).toBe(before)
    // The next drag is its own step.
    h = change(h, setAngle(h.present, 'd1', 10), 'drag-2')
    expect(h.past).toHaveLength(3)
  })

  it('a new change clears redo', () => {
    let h = startHistory(OPENING_BENCH)
    h = change(h, setType(h.present, 'd1', 'x'))
    h = undo(h)
    h = change(h, setType(h.present, 'd1', 'theta'))
    expect(h.future).toHaveLength(0)
  })
})

/**
 * 2,000 random benches built only through the editor's actions, with undo and
 * redo mixed in. After every step the bench must be a valid experiment within
 * the limits, with every particle accounted for.
 */
describe('random benches built by the editor', () => {
  it('stay valid, within 4 devices, and add up to 1, after every step', () => {
    const random = createRandom(2026)
    const pick = <T,>(xs: T[]): T => xs[Math.floor(random() * xs.length)]
    let steps = 0
    let junctionsSeen = 0
    let lostSeen = 0
    let maxDevices = 0
    for (let n = 0; n < 2000; n++) {
      let h = startHistory(random() < 0.5 ? OPENING_BENCH : ({ parts: [] } as Bench))
      const length = 4 + Math.floor(random() * 14)
      for (let k = 0; k < length; k++) {
        const b = h.present
        const open = openChannels(b)
        const parts = b.parts
        const action = random()
        let next: Bench = b
        if (action < 0.32 && deviceCount(b) < MAX_BENCH_DEVICES) {
          next = addDevice(b, pick(open), pick(['z', 'x', 'theta'] as const)).bench
        } else if (action < 0.55) {
          const a = pick(open)
          const others = open.filter((c: Channel) => canCombine(b, a, c))
          if (others.length) next = combine(b, a, pick(others)).bench
        } else if (action < 0.68 && parts.length) {
          const d = pick(parts)
          if (d.kind === 'device') {
            if (random() < 0.5) next = setType(b, d.id, pick(['z', 'x', 'theta'] as const))
            else {
              next = setType(b, d.id, 'theta')
              const group = `drag-${n}-${k}`
              h = change(h, next)
              for (let i = 0; i < 3; i++) h = change(h, setAngle(h.present, d.id, random() * 180), group)
              h = endGroup(h)
              next = h.present
            }
          }
        } else if (action < 0.84 && parts.length) {
          next = removePart(b, pick(parts).id)
        } else if (action < 0.93) {
          h = undo(h)
          next = h.present
        } else {
          h = redo(h)
          next = h.present
        }
        if (next !== h.present) h = change(h, next)
        steps++

        const bench = h.present
        expect(deviceCount(bench)).toBeLessThanOrEqual(MAX_BENCH_DEVICES)
        maxDevices = Math.max(maxDevices, deviceCount(bench))
        // Every junction has a device that defines it (throws otherwise).
        const rules = junctionRules(bench)
        junctionsSeen += rules.size
        const reading = readBench(bench)
        expect(() => resolveExperiment(reading.experiment)).not.toThrow()
        const total = reading.ends.reduce((s, e) => s + e.share, 0)
        expect(Math.abs(total - 1)).toBeLessThan(1e-10)
        for (const d of reading.devices.values()) {
          if (d.plus !== null) expect(Math.abs(d.plus + d.minus! - 1)).toBeLessThan(1e-12)
        }
        for (const j of reading.junctions.values()) {
          if (j.combined !== null) expect(Math.abs(j.combined + j.lost! - 1)).toBeLessThan(1e-10)
          if (j.lost !== null && j.lost > 1e-9) lostSeen++
        }
      }
    }
    console.log(`${steps} steps; junctions seen ${junctionsSeen}; lost beams seen ${lostSeen}; most devices ${maxDevices}`)
    expect(junctionsSeen).toBeGreaterThan(1000)
    expect(lostSeen).toBeGreaterThan(100)
    expect(maxDevices).toBe(4)
  }, 60_000)
})
