// Vitest's describe/it/expect are globals here: this folder has no packages of its own.
import { EXAMPLES, row } from '../src/examples'
import { SternGerlachModel } from '../src/model'

const N = 100_000

describe('simulated atoms', () => {
  const cases = [
    ...EXAMPLES.map((e, n) => ({ name: e.name, experiment: e.experiment, seed: 11 + n })),
    { name: 'row 0°, 180°', experiment: row(0, 180), seed: 99 },
  ]

  it.each(cases)('$name: 100,000 atoms agree with the exact fractions within 5σ', ({ experiment, seed }) => {
    const model = new SternGerlachModel()
    model.start({ experiment, seed })
    const hits = model.step(N)
    const { atoms, counters } = model.results()

    expect(atoms).toBe(N)
    expect(hits).toHaveLength(N)
    expect(counters.reduce((s, c) => s + c.count, 0)).toBe(N) // every atom counted once

    let worst = 0
    for (const c of counters) {
      if (c.exact < 1e-12) {
        expect(c.count).toBe(0) // impossible counters stay at 0
        continue
      }
      const sigma = Math.sqrt((c.exact * (1 - c.exact)) / N)
      const z = Math.abs(c.count / N - c.exact) / sigma
      worst = Math.max(worst, z)
      expect(z).toBeLessThan(5)
    }
    console.log(`worst deviation ${worst.toFixed(2)}σ`)
  })

  it('the same seed gives the same atoms; another seed gives others', () => {
    const run = (seed: number) => {
      const m = new SternGerlachModel()
      m.start({ experiment: EXAMPLES[0].experiment, seed })
      return m.step(200)
    }
    expect(run(5)).toEqual(run(5))
    expect(run(5)).not.toEqual(run(6))
  })

  it('starting again resets the counts', () => {
    const m = new SternGerlachModel()
    m.start({ experiment: row(0), seed: 1 })
    m.step(10)
    m.start({ experiment: row(0), seed: 1 })
    expect(m.results().atoms).toBe(0)
    expect(m.results().counters.every((c) => c.count === 0)).toBe(true)
  })

  it('cannot step before start', () => {
    expect(() => new SternGerlachModel().step(1)).toThrow(/start/)
  })
})
