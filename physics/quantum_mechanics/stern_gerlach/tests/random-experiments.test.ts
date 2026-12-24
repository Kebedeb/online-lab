// Vitest's describe/it/expect are globals here: this folder has no packages of its own.
import { abs2 } from '../src/complex'
import { analyzeExperiment, machineSplit, plusChance } from '../src/analyze'
import { type Experiment, MAX_DEVICES, PORTS } from '../src/experiment'
import { createRandom } from '../src/random'
import { randomExperiment } from './random-experiment'

const COUNT = 1500

function experiments(seed: number, count: number): Experiment[] {
  const random = createRandom(seed)
  return Array.from({ length: count }, () => randomExperiment(random))
}

describe(`${COUNT} random valid experiments (seed 2026)`, () => {
  const all = experiments(2026, COUNT)

  it('the generator makes varied experiments, with combiners and missed beams in use', () => {
    const withCombiner = all.filter((e) => e.pieces.some((p) => p.kind === 'combiner')).length
    const missedReused = all.filter((e) => e.connections.some((c) => c.from.port.startsWith('missed'))).length
    const largest = Math.max(...all.map((e) => e.pieces.filter((p) => p.kind !== 'oven' && p.kind !== 'counter').length))
    console.log(`with a combiner: ${withCombiner}, reusing a missed beam: ${missedReused}, largest: ${largest} pieces`)
    expect(withCombiner).toBeGreaterThan(COUNT / 2)
    expect(missedReused).toBeGreaterThan(50)
    expect(largest).toBe(12)
  })

  it('counter fractions add up to 1, and the oven’s two states stay orthogonal', () => {
    let worstTotal = 0
    let worstOverlap = 0
    for (const e of all) {
      const a = analyzeExperiment(e)
      worstTotal = Math.max(worstTotal, Math.abs(a.total - 1))
      worstOverlap = Math.max(worstOverlap, Math.sqrt(abs2(a.ovenOverlap)))
      for (const c of a.counters) expect(c.fraction).toBeGreaterThanOrEqual(0)
    }
    console.log(`worst |total − 1| = ${worstTotal.toExponential(2)}, worst |overlap| = ${worstOverlap.toExponential(2)}`)
    expect(worstTotal).toBeLessThan(1e-10)
    expect(worstOverlap).toBeLessThan(1e-10)
  })

  it('P(+) = ½[1 + r cos(θ − α)] matches the split of every machine that atoms reach', () => {
    let checked = 0
    let worst = 0
    for (const e of all) {
      const a = analyzeExperiment(e)
      for (const p of e.pieces) {
        if (p.kind !== 'machine') continue
        const split = machineSplit(a, p.id)
        if (split === null) continue
        const inBeam = a.beams.find((b) => b.to.piece === p.id)!
        const predicted = plusChance(p.angle, inBeam.polarization!, inBeam.direction)
        worst = Math.max(worst, Math.abs(predicted - split))
        checked++
      }
    }
    console.log(`checked ${checked} machines, worst difference ${worst.toExponential(2)}`)
    expect(checked).toBeGreaterThan(COUNT)
    expect(worst).toBeLessThan(1e-9)
  })

  it('every beam has a polarization between 0 and 1', () => {
    for (const e of all.slice(0, 300)) {
      for (const b of analyzeExperiment(e).beams) {
        if (b.polarization === null) continue
        expect(b.polarization).toBeGreaterThanOrEqual(0)
        expect(b.polarization).toBeLessThanOrEqual(1)
      }
    }
  })
})

describe('recombining both outputs of a machine at its own angle', () => {
  it('always gives back the beam that entered the machine', () => {
    let checked = 0
    for (const e of experiments(7, 600)) {
      const connected = new Set(e.connections.map((c) => `${c.from.piece}.${c.from.port}`))
      for (const p of e.pieces) {
        if (p.kind !== 'machine') continue
        if (PORTS.machine.outputs.some((port) => connected.has(`${p.id}.${port}`))) continue
        const tested: Experiment = {
          pieces: [...e.pieces, { id: 'undo', kind: 'combiner', angle: p.angle }],
          connections: [
            ...e.connections,
            { from: { piece: p.id, port: 'plus' }, to: { piece: 'undo', port: 'plus' } },
            { from: { piece: p.id, port: 'minus' }, to: { piece: 'undo', port: 'minus' } },
          ],
        }
        const devices = tested.pieces.filter((x) => x.kind === 'machine' || x.kind === 'combiner').length
        if (devices > MAX_DEVICES) continue // stay within the piece limit
        const a = analyzeExperiment(tested)
        const before = a.beams.find((b) => b.to.piece === p.id)!
        const after = a.beamById.get('undo.out')!
        expect(after.fraction).toBeCloseTo(before.fraction, 12)
        expect(a.beamById.get('undo.missedPlus')!.fraction).toBeCloseTo(0, 12)
        expect(a.beamById.get('undo.missedMinus')!.fraction).toBeCloseTo(0, 12)
        if (before.polarization !== null) {
          expect(after.spin.x).toBeCloseTo(before.spin.x, 9)
          expect(after.spin.y).toBeCloseTo(before.spin.y, 9)
          expect(after.spin.z).toBeCloseTo(before.spin.z, 9)
        }
        checked++
      }
    }
    console.log(`recombined ${checked} machines`)
    expect(checked).toBeGreaterThan(300)
  })
})
