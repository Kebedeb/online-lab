// Vitest's describe/it/expect are globals here: this folder has no packages of its own.
import {
  BENCH_EXAMPLES,
  type Bench,
  type Channel,
  OPENING_BENCH,
  OVEN_CHANNEL,
  canCombine,
  formatPercent,
  junctionRules,
  openChannels,
  readBench,
} from '../src/bench'
import { addDevice, combine, removePart, setAngle, setType } from '../src/bench-edit'

const C = (part: string, port: Channel['port']): Channel => ({ part, port })
const example = (id: string) => BENCH_EXAMPLES.find((e) => e.id === id)!.bench
const deg = (d: number) => (d * Math.PI) / 180

/** Build a bench by the editor's own actions. */
function build(steps: ((b: Bench) => Bench)[]): Bench {
  return steps.reduce((b, s) => s(b), { parts: [] } as Bench)
}
const add = (at: Channel, type: 'z' | 'x' | 'theta', angle?: number) => (b: Bench) => {
  const r = addDevice(b, at, type)
  if (!r.id) throw new Error(`could not add at ${at.part}.${at.port}`)
  return angle === undefined ? r.bench : setAngle(r.bench, r.id, angle)
}
const join = (a: Channel, c: Channel) => (b: Bench) => {
  const r = combine(b, a, c)
  if (!r.id) throw new Error('could not combine')
  return r.bench
}

function expectSplit(bench: Bench, id: string, plus: number, minus: number) {
  const d = readBench(bench).devices.get(id)!
  expect(d.plus).toBeCloseTo(plus, 12)
  expect(d.minus).toBeCloseTo(minus, 12)
}

describe('channel percentages: the known-answer table', () => {
  it('one device, any angle: 50, 50', () => {
    for (const angle of [0, 30, 45, 90, 123.4, 180]) {
      expectSplit(build([add(OVEN_CHANNEL, 'theta', angle)]), 'd1', 0.5, 0.5)
    }
    expectSplit(OPENING_BENCH, 'd1', 0.5, 0.5)
  })

  it('Z → Z: last 100, 0', () => {
    expectSplit(example('z-z'), 'd2', 1, 0)
  })

  it('Z → X → Z: every device 50, 50', () => {
    for (const id of ['d1', 'd2', 'd3']) expectSplit(example('z-x-z'), id, 0.5, 0.5)
  })

  it('Z → X → θ at 60°: last 93.3, 6.7, exactly cos²15° and sin²15°', () => {
    expectSplit(example('z-x-theta'), 'd3', Math.cos(deg(15)) ** 2, Math.sin(deg(15)) ** 2)
    expect(formatPercent(readBench(example('z-x-theta')).devices.get('d3')!.plus)).toBe('93.3%')
    expect(formatPercent(readBench(example('z-x-theta')).devices.get('d3')!.minus)).toBe('6.7%')
  })

  it('Z → X → combine → Z: combined 100, nothing lost, last 100, 0', () => {
    const r = readBench(example('z-x-combine-z'))
    const j = r.junctions.get('j1')!
    expect(j.combined).toBeCloseTo(1, 12)
    expect(j.lost).toBeCloseTo(0, 12)
    expect(j.rule).toEqual({ device: 'd2', plus: C('d2', 'plus'), minus: C('d2', 'minus') })
    expectSplit(example('z-x-combine-z'), 'd3', 1, 0)
  })

  it('Z → X → Z on one path → combine → Z: combined 5/6, lost 1/6, last 90, 10', () => {
    const r = readBench(example('z-x-z-combine-z'))
    const j = r.junctions.get('j1')!
    expect(j.rule.device).toBe('d2') // X separated the two beams, not the extra Z
    expect(j.combined).toBeCloseTo(5 / 6, 12)
    expect(j.lost).toBeCloseTo(1 / 6, 12)
    expectSplit(example('z-x-z-combine-z'), 'd4', 0.9, 0.1)
  })

  it("Z, + into X, then X's + combined with Z's −: combined 5/6, lost 1/6", () => {
    const bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'plus'), 'x'), join(C('d2', 'plus'), C('d1', 'minus'))])
    const j = readBench(bench).junctions.get('j1')!
    expect(j.rule).toEqual({ device: 'd1', plus: C('d2', 'plus'), minus: C('d1', 'minus') })
    expect(j.combined).toBeCloseTo(5 / 6, 12)
    expect(j.lost).toBeCloseTo(1 / 6, 12)
  })

  it('the same beams chosen in the other order give the same junction', () => {
    const bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'plus'), 'x'), join(C('d1', 'minus'), C('d2', 'plus'))])
    expect(readBench(bench).junctions.get('j1')!.combined).toBeCloseTo(5 / 6, 12)
  })

  it('Z → Z, then a device on the second one’s − channel: no particles reach it, so it shows –', () => {
    const bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'plus'), 'z'), add(C('d2', 'minus'), 'x')])
    const d = readBench(bench).devices.get('d3')!
    expect(d.plus).toBeNull()
    expect(formatPercent(d.plus)).toBe('–')
    expect(formatPercent(d.minus)).toBe('–')
  })

  it('the oven alone: one open beam carrying everything', () => {
    const r = readBench({ parts: [] })
    expect(r.ends).toHaveLength(1)
    expect(r.ends[0].share).toBeCloseTo(1, 12)
  })

  it('a junction follows its device when that device’s angle changes', () => {
    let bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'plus'), 'theta', 30), join(C('d2', 'plus'), C('d2', 'minus'))])
    for (const angle of [0, 30, 77.7, 180]) {
      bench = setAngle(bench, 'd2', angle)
      const r = readBench(bench)
      expect(r.experiment.pieces.find((p) => p.id === 'j1')).toMatchObject({ angle })
      expect(r.junctions.get('j1')!.combined).toBeCloseTo(1, 12)
    }
  })

  it('combining both channels of one device never loses particles, wherever it sits', () => {
    const benches: Bench[] = [
      build([add(OVEN_CHANNEL, 'z'), join(C('d1', 'plus'), C('d1', 'minus'))]),
      build([add(OVEN_CHANNEL, 'theta', 20), add(C('d1', 'minus'), 'theta', 133), join(C('d2', 'minus'), C('d2', 'plus'))]),
      build([
        add(OVEN_CHANNEL, 'x'),
        add(C('d1', 'plus'), 'z'),
        join(C('d2', 'plus'), C('d1', 'minus')),
        add(C('j1', 'out'), 'theta', 61),
        join(C('d3', 'plus'), C('d3', 'minus')),
      ]),
    ]
    for (const b of benches) {
      const r = readBench(b)
      const last = [...r.junctions.values()].at(-1)!
      expect(last.lost).toBeCloseTo(0, 12)
      expect(last.combined).toBeCloseTo(1, 12)
    }
  })
})

describe('combining', () => {
  it('needs two different open channels that some device separated', () => {
    expect(canCombine(OPENING_BENCH, C('d1', 'plus'), C('d1', 'minus'))).toBe(true)
    expect(canCombine(OPENING_BENCH, C('d1', 'plus'), C('d1', 'plus'))).toBe(false)
    expect(combine(OPENING_BENCH, C('d1', 'plus'), C('d1', 'plus')).id).toBeNull()
    // The oven alone has nothing to combine with.
    expect(openChannels({ parts: [] })).toHaveLength(1)
  })

  it('a combined beam can be combined again', () => {
    const bench = build([
      add(OVEN_CHANNEL, 'z'),
      add(C('d1', 'plus'), 'x'),
      join(C('d2', 'plus'), C('d2', 'minus')),
      join(C('j1', 'out'), C('d1', 'minus')),
    ])
    const r = readBench(bench)
    expect(r.junctions.get('j2')!.rule.device).toBe('d1')
    // Everything is put back together: the oven's beam, unchanged.
    expect(r.junctions.get('j2')!.combined).toBeCloseTo(1, 12)
  })

  it('at most 4 devices; junctions do not count', () => {
    let bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'plus'), 'x'), add(C('d2', 'plus'), 'z')])
    bench = join(C('d3', 'plus'), C('d2', 'minus'))(bench)
    bench = add(C('j1', 'out'), 'z')(bench)
    expect(addDevice(bench, C('d4', 'plus'), 'x').id).toBeNull()
    expect(combine(bench, C('d4', 'plus'), C('d4', 'minus')).id).toBe('j2')
  })
})

describe('editing', () => {
  it('a new SG_θ starts at 45°; SG_θ keeps its name at 0° and 90°', () => {
    let b = add(OVEN_CHANNEL, 'theta')({ parts: [] })
    expect(b.parts[0]).toMatchObject({ type: 'theta', angle: 45 })
    b = setAngle(b, 'd1', 90)
    expect(b.parts[0]).toMatchObject({ type: 'theta', angle: 90 })
    b = setType(b, 'd1', 'z')
    expect(b.parts[0]).toMatchObject({ type: 'z', angle: 0 })
    b = setType(b, 'd1', 'theta')
    expect(b.parts[0]).toMatchObject({ type: 'theta', angle: 45 })
  })

  it('angles stay between 0° and 180°, with one decimal', () => {
    const b = add(OVEN_CHANNEL, 'theta')({ parts: [] })
    expect(setAngle(b, 'd1', 200).parts[0]).toMatchObject({ angle: 180 })
    expect(setAngle(b, 'd1', -3).parts[0]).toMatchObject({ angle: 0 })
    expect(setAngle(b, 'd1', 12.345).parts[0]).toMatchObject({ angle: 12.3 })
    expect(setAngle(b, 'd1', Number.NaN)).toBe(b)
  })
})

describe('removing closes the gap', () => {
  const ids = (b: Bench) => b.parts.map((p) => p.id)

  it("what was on the + channel attaches to the beam that entered; the − branch goes", () => {
    const bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'plus'), 'x'), add(C('d1', 'minus'), 'theta', 30)])
    const after = removePart(bench, 'd1')
    expect(ids(after)).toEqual(['d2'])
    expect(after.parts[0]).toMatchObject({ input: OVEN_CHANNEL })
  })

  it('if + had nothing on it, what was on − attaches instead', () => {
    const bench = build([add(OVEN_CHANNEL, 'z'), add(C('d1', 'minus'), 'x')])
    const after = removePart(bench, 'd1')
    expect(after.parts).toEqual([{ ...bench.parts[1], input: OVEN_CHANNEL }])
  })

  it('removing the last device leaves the oven with one open beam at 100%', () => {
    const after = removePart(OPENING_BENCH, 'd1')
    expect(after.parts).toEqual([])
    expect(readBench(after).ends[0]).toMatchObject({ kind: 'open', channel: 'oven.out' })
    expect(readBench(after).ends[0].share).toBeCloseTo(1, 12)
  })

  it('both channels into one junction: the junction goes and nothing after it is lost', () => {
    const bench = example('z-x-combine-z') // d2's + and − both go to j1, then d3
    const after = removePart(bench, 'd2')
    expect(ids(after)).toEqual(['d1', 'd3'])
    expect(after.parts[1]).toMatchObject({ input: C('d1', 'plus') })
  })

  it('a removed branch leaves a junction with one beam: the junction goes, what followed attaches to that beam', () => {
    // d1 splits; d1+ → d2; j1 joins d2+ and d1−; d3 after j1. Removing d1 keeps the + branch (d2)
    // and drops d1−, so j1 has only d2+ left.
    const bench = build([
      add(OVEN_CHANNEL, 'z'),
      add(C('d1', 'plus'), 'x'),
      join(C('d2', 'plus'), C('d1', 'minus')),
      add(C('j1', 'out'), 'theta', 10),
    ])
    const after = removePart(bench, 'd1')
    expect(ids(after)).toEqual(['d2', 'd3'])
    expect(after.parts[0]).toMatchObject({ input: OVEN_CHANNEL })
    expect(after.parts[1]).toMatchObject({ input: C('d2', 'plus') })
  })

  it("removing a junction: what followed attaches to its + side; the other beam opens", () => {
    // j1's + side is d2's + (the rule), even though d1's − was chosen first.
    const bench = build([
      add(OVEN_CHANNEL, 'z'),
      add(C('d1', 'plus'), 'x'),
      join(C('d1', 'minus'), C('d2', 'plus')),
      add(C('j1', 'out'), 'z'),
    ])
    expect(junctionRules(bench).get('j1')!.plus).toEqual(C('d2', 'plus'))
    const after = removePart(bench, 'j1')
    expect(ids(after)).toEqual(['d1', 'd2', 'd3'])
    expect(after.parts[2]).toMatchObject({ input: C('d2', 'plus') })
    expect(openChannels(after).map((c) => `${c.part}.${c.port}`)).toContain('d1.minus')
  })

  it('a removed device takes everything after its dropped branch', () => {
    const bench = build([
      add(OVEN_CHANNEL, 'z'),
      add(C('d1', 'plus'), 'x'),
      add(C('d1', 'minus'), 'x'),
      add(C('d3', 'plus'), 'z'),
    ])
    expect(ids(removePart(bench, 'd1'))).toEqual(['d2'])
  })
})

describe('formatPercent', () => {
  it.each([
    [null, '–'],
    [0, '0%'],
    [1e-13, '0%'],
    [1e-6, '<0.1%'],
    [0.0004999, '<0.1%'],
    [0.0006, '0.1%'],
    [0.5, '50%'],
    [Math.cos(deg(15)) ** 2, '93.3%'],
    [5 / 6, '83.3%'],
    [0.9994, '99.9%'],
    [0.9996, '>99.9%'],
    [1 - 1e-6, '>99.9%'],
    [1 - 1e-13, '100%'],
    [1, '100%'],
  ])('%s → %s', (p, text) => {
    expect(formatPercent(p)).toBe(text)
  })
})
