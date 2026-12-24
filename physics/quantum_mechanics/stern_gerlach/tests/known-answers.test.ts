// Vitest's describe/it/expect are globals here: this folder has no packages of its own.
import { type Analysis, analyzeExperiment } from '../src/analyze'
import { blockOnePath, changeOnePath, putBackTogether, row } from '../src/examples'
import type { Experiment } from '../src/experiment'

const EXACT = 12 // decimal places: within 1e-12

function at(analysis: Analysis, beamId: string): number {
  const beam = analysis.beamById.get(beamId)
  if (!beam) throw new Error(`no beam ${beamId}`)
  return beam.fraction
}

/** The fraction reaching the counter at the end of a free output. */
function counter(analysis: Analysis, id: string): number {
  const c = analysis.counters.find((x) => x.id === id)
  if (!c) throw new Error(`no counter ${id}; have ${analysis.counters.map((x) => x.id).join(', ')}`)
  return c.fraction
}

/** SG_z at 0°, its two outputs into a combiner at `angle`, either straight or swapped. */
function zIntoCombiner(angle: number, swapped = false): Experiment {
  return {
    pieces: [
      { id: 'oven', kind: 'oven' },
      { id: 'm1', kind: 'machine', angle: 0 },
      { id: 'c1', kind: 'combiner', angle },
    ],
    connections: [
      { from: { piece: 'oven', port: 'out' }, to: { piece: 'm1', port: 'in' } },
      { from: { piece: 'm1', port: 'plus' }, to: { piece: 'c1', port: swapped ? 'minus' : 'plus' } },
      { from: { piece: 'm1', port: 'minus' }, to: { piece: 'c1', port: swapped ? 'plus' : 'minus' } },
    ],
  }
}

const cos2 = (deg: number) => Math.cos((deg * Math.PI) / 180) ** 2
const sin2 = (deg: number) => Math.sin((deg * Math.PI) / 180) ** 2

describe('known answers (fractions of all atoms)', () => {
  it.each([0, 30, 60, 90, 137.5, 180])('one machine at %s° gives 1/2 and 1/2', (angle) => {
    const a = analyzeExperiment(row(angle))
    expect(counter(a, 'm1.plus')).toBeCloseTo(1 / 2, EXACT)
    expect(counter(a, 'm1.minus')).toBeCloseTo(1 / 2, EXACT)
  })

  it('row 0°, 60°: last + is 3/8, last − is 1/8', () => {
    const a = analyzeExperiment(row(0, 60))
    expect(counter(a, 'm2.plus')).toBeCloseTo(3 / 8, EXACT)
    expect(counter(a, 'm2.minus')).toBeCloseTo(1 / 8, EXACT)
  })

  it('row 0°, 180°: last + is 0, last − is 1/2', () => {
    const a = analyzeExperiment(row(0, 180))
    expect(counter(a, 'm2.plus')).toBeCloseTo(0, EXACT)
    expect(counter(a, 'm2.minus')).toBeCloseTo(1 / 2, EXACT)
  })

  it('row 0°, 90°, 60°: last + is (1/4)cos²15°, last − is (1/4)sin²15°', () => {
    const a = analyzeExperiment(row(0, 90, 60))
    expect(counter(a, 'm3.plus')).toBeCloseTo(cos2(15) / 4, EXACT)
    expect(counter(a, 'm3.minus')).toBeCloseTo(sin2(15) / 4, EXACT)
    expect(counter(a, 'm3.plus')).toBeCloseTo(0.233253, 6)
    expect(counter(a, 'm3.minus')).toBeCloseTo(0.016747, 6)
  })

  it('put it back together: last + is 1/2, last − is 0, nothing missed', () => {
    const a = analyzeExperiment(putBackTogether())
    expect(counter(a, 'm3.plus')).toBeCloseTo(1 / 2, EXACT)
    expect(counter(a, 'm3.minus')).toBeCloseTo(0, EXACT)
    expect(counter(a, 'c1.missedPlus')).toBeCloseTo(0, EXACT)
    expect(counter(a, 'c1.missedMinus')).toBeCloseTo(0, EXACT)
  })

  it('put it back together, last machine at 60°: 3/8 and 1/8', () => {
    const a = analyzeExperiment(putBackTogether(60))
    expect(counter(a, 'm3.plus')).toBeCloseTo(3 / 8, EXACT)
    expect(counter(a, 'm3.minus')).toBeCloseTo(1 / 8, EXACT)
  })

  it('block one path: last + 1/8, last − 1/8, blocked 1/4', () => {
    const a = analyzeExperiment(blockOnePath())
    expect(counter(a, 'm3.plus')).toBeCloseTo(1 / 8, EXACT)
    expect(counter(a, 'm3.minus')).toBeCloseTo(1 / 8, EXACT)
    expect(counter(a, 'm2.minus')).toBeCloseTo(1 / 4, EXACT)
  })

  it('change one path: 9/32, 1/32, missed 1/16 and 0, SG_z in the changed path − 1/8', () => {
    const a = analyzeExperiment(changeOnePath())
    expect(counter(a, 'm3.plus')).toBeCloseTo(9 / 32, EXACT)
    expect(counter(a, 'm3.minus')).toBeCloseTo(1 / 32, EXACT)
    expect(counter(a, 'c1.missedPlus')).toBeCloseTo(1 / 16, EXACT)
    expect(counter(a, 'c1.missedMinus')).toBeCloseTo(0, EXACT)
    expect(counter(a, 'm4.minus')).toBeCloseTo(1 / 8, EXACT)
  })

  it('0°, both outputs into a combiner at 0°: combined beam is 1, unpolarized', () => {
    const a = analyzeExperiment(zIntoCombiner(0))
    expect(at(a, 'c1.out')).toBeCloseTo(1, EXACT)
    expect(a.beamById.get('c1.out')!.polarization).toBeCloseTo(0, EXACT)
    expect(a.beamById.get('c1.out')!.direction).toBeUndefined()
  })

  it('0°, both outputs into a combiner at 90°: combined 1/2, missed 1/4 and 1/4', () => {
    const a = analyzeExperiment(zIntoCombiner(90))
    expect(at(a, 'c1.out')).toBeCloseTo(1 / 2, EXACT)
    expect(at(a, 'c1.missedPlus')).toBeCloseTo(1 / 4, EXACT)
    expect(at(a, 'c1.missedMinus')).toBeCloseTo(1 / 4, EXACT)
  })

  it('0°, outputs swapped into a combiner at 0°: combined 0, missed 1/2 and 1/2', () => {
    const a = analyzeExperiment(zIntoCombiner(0, true))
    expect(at(a, 'c1.out')).toBeCloseTo(0, EXACT)
    expect(at(a, 'c1.missedPlus')).toBeCloseTo(1 / 2, EXACT)
    expect(at(a, 'c1.missedMinus')).toBeCloseTo(1 / 2, EXACT)
    expect(a.beamById.get('c1.out')!.polarization).toBeNull()
  })

  it.each([
    ['row 0°, 60°', row(0, 60)],
    ['row 0°, 180°', row(0, 180)],
    ['row 0°, 90°, 60°', row(0, 90, 60)],
    ['put it back together', putBackTogether()],
    ['put it back together, 60°', putBackTogether(60)],
    ['block one path', blockOnePath()],
    ['change one path', changeOnePath()],
  ])('%s: the first SG_z − counter gets 1/2', (_, experiment) => {
    expect(counter(analyzeExperiment(experiment), 'm1.minus')).toBeCloseTo(1 / 2, EXACT)
  })

  it('reports spin: SG_x + atoms point along +x, fully polarized', () => {
    const a = analyzeExperiment(row(0, 90))
    const beam = a.beamById.get('m2.plus')!
    expect(beam.polarization).toBeCloseTo(1, EXACT)
    expect(beam.direction).toBeCloseTo(90, 9)
    expect(a.beamById.get('m2.minus')!.direction).toBeCloseTo(-90, 9)
    expect(a.beamById.get('oven.out')!.polarization).toBeCloseTo(0, EXACT)
    expect(a.beamById.get('oven.out')!.direction).toBeUndefined()
  })
})
