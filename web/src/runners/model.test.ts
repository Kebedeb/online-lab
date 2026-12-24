import { describe, expect, it } from 'vitest'
import {
  type SternGerlachResults,
  type SternGerlachSettings,
  SternGerlachModel,
  row,
} from '@physics/quantum_mechanics/stern_gerlach/src'
import type { Model } from './model'

describe('the model agreement', () => {
  it('the Stern–Gerlach model fits it without importing it', () => {
    // This line is the real check: it only type-checks if the model fits.
    const model: Model<SternGerlachSettings, SternGerlachResults> = new SternGerlachModel()
    model.start({ experiment: row(0, 90), seed: 1 })
    model.step(10)
    const results = model.results()
    expect(results.atoms).toBe(10)
    expect(results.counters.map((c) => c.exact).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
  })
})
