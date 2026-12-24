// Vitest's describe/it/expect are globals here: this folder has no packages of its own.
import { row } from '../src/examples'
import { type Connection, type Experiment, ExperimentError, checkExperiment, resolveExperiment } from '../src/experiment'

const link = (from: string, fromPort: string, to: string, toPort = 'in'): Connection => ({
  from: { piece: from, port: fromPort },
  to: { piece: to, port: toPort },
})

function problems(data: unknown): string[] {
  return checkExperiment(data)
}

describe('rejecting experiments that break a rule', () => {
  it('accepts the ready-made shape', () => {
    expect(problems(row(0, 90))).toEqual([])
  })

  it('throws an ExperimentError listing the problems', () => {
    expect(() => resolveExperiment({ pieces: [], connections: [] })).toThrow(ExperimentError)
  })

  it('rejects something that is not an experiment', () => {
    expect(problems(null)[0]).toMatch(/must be an object with "pieces" and "connections"/)
    expect(problems({ pieces: [] })[0]).toMatch(/no list of connections/)
  })

  it('needs exactly one oven', () => {
    expect(problems({ pieces: [{ id: 'm1', kind: 'machine', angle: 0 }], connections: [] })).toContain(
      'The experiment needs an oven to send out atoms.',
    )
    const two = row(0)
    two.pieces.push({ id: 'oven2', kind: 'oven' })
    expect(problems(two)[0]).toMatch(/2 ovens \(oven, oven2\)\. Use exactly one/)
  })

  it('rejects two pieces with one id, and unknown kinds', () => {
    const e = row(0, 90)
    e.pieces.push({ id: 'm1', kind: 'machine', angle: 0 })
    expect(problems(e)[0]).toMatch(/Two pieces have the same id "m1"/)
    expect(problems({ pieces: [{ id: 'oven', kind: 'oven' }, { id: 'x', kind: 'laser' }], connections: [] })[0]).toMatch(
      /Piece "x" is of an unknown kind "laser"/,
    )
  })

  it('rejects angles that are missing or outside 0° to 180°', () => {
    const e = row(0, 90)
    ;(e.pieces[2] as { angle: unknown }).angle = 190
    expect(problems(e)[0]).toMatch(/Machine "m2" is set to 190°\. Use an angle from 0° to 180°/)
    ;(e.pieces[2] as { angle: unknown }).angle = 'ninety'
    expect(problems(e)[0]).toMatch(/Machine "m2" needs an angle in degrees/)
  })

  it('rejects connections to pieces or ports that do not exist', () => {
    const e = row(0)
    e.connections.push(link('m1', 'plus', 'ghost'))
    expect(problems(e)[0]).toMatch(/ends at a piece "ghost" that does not exist/)

    const f = row(0, 90)
    f.connections[1] = link('m1', 'up', 'm2')
    expect(problems(f)[0]).toMatch(/SG_z \(m1\) has no output called "up"\. Its outputs are plus, minus/)
  })

  it('rejects a beam into the oven, or out of a counter', () => {
    const e = row(0)
    e.connections.push(link('m1', 'plus', 'oven'))
    expect(problems(e)[0]).toMatch(/Oven \(oven\) cannot take a beam in/)

    const f = row(0)
    f.pieces.push({ id: 'k', kind: 'counter' }, { id: 'm9', kind: 'machine', angle: 90 })
    f.connections.push(link('m1', 'plus', 'k'), link('k', 'in', 'm9'))
    expect(problems(f)[0]).toMatch(/Counter \(k\) has no outputs/)
  })

  it('rejects copying a beam: one output connected twice', () => {
    const e = row(0, 90)
    e.pieces.push({ id: 'm3', kind: 'machine', angle: 60 })
    e.connections.push(link('m1', 'plus', 'm3'))
    expect(problems(e)[0]).toMatch(/The \+ output of SG_z \(m1\) is connected twice\. A beam cannot be copied/)
  })

  it('rejects two beams into one input, pointing to the combiner', () => {
    const e = row(0, 90)
    e.connections.push(link('m1', 'minus', 'm2'))
    expect(problems(e)[0]).toMatch(/The input of SG_x \(m2\) receives two beams\. .*use a combiner/)
  })

  it('rejects loops, naming the pieces in them', () => {
    const e: Experiment = {
      pieces: [
        { id: 'oven', kind: 'oven' },
        { id: 'c1', kind: 'combiner', angle: 90 },
        { id: 'm1', kind: 'machine', angle: 0 },
      ],
      connections: [link('oven', 'out', 'c1', 'plus'), link('c1', 'out', 'm1'), link('m1', 'plus', 'c1', 'minus')],
    }
    expect(problems(e)[0]).toMatch(/Combiner x \(c1\), SG_z \(m1\) feed back into each other\. Beams cannot go round in a loop/)
  })

  it('rejects pieces that no atoms reach', () => {
    const e = row(0)
    e.pieces.push({ id: 'm2', kind: 'machine', angle: 45 }, { id: 'm3', kind: 'machine', angle: 90 })
    e.connections.push(link('m2', 'plus', 'm3'))
    const found = problems(e)
    expect(found).toContain('SG_θ 45° (m2) has no beam coming in. Connect it to a beam from the oven, or remove it.')
    expect(found[1]).toMatch(/SG_x \(m3\) is only fed by pieces that no atoms reach/)
  })

  it('rejects a combiner with neither port connected', () => {
    const e = row(0)
    e.pieces.push({ id: 'c1', kind: 'combiner', angle: 0 })
    expect(problems(e)[0]).toMatch(/Combiner z \(c1\) has no beam coming in/)
  })

  it('limits experiments to 12 machines and combiners', () => {
    expect(problems(row(...Array(12).fill(0)))).toEqual([])
    expect(problems(row(...Array(13).fill(0)))[0]).toMatch(/13 machines and combiners\. The limit is 12/)
  })

  it('accepts a combiner with one empty port, and missed beams feeding other pieces', () => {
    const e = row(0)
    e.pieces.push({ id: 'c1', kind: 'combiner', angle: 90 }, { id: 'm2', kind: 'machine', angle: 0 })
    e.connections.push(link('m1', 'plus', 'c1', 'minus'), link('c1', 'missedMinus', 'm2'))
    expect(problems(e)).toEqual([])
  })

  it('survives a round trip through JSON', () => {
    const e = row(0, 90, 60)
    expect(resolveExperiment(JSON.parse(JSON.stringify(e))).order).toEqual(resolveExperiment(e).order)
  })
})
