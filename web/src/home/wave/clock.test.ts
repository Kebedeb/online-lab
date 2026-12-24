import { describe, expect, it } from 'vitest'
import { FixedStepClock } from './clock'

describe('FixedStepClock', () => {
  it('runs the same number of steps per second at any refresh rate', () => {
    for (const hz of [30, 60, 144]) {
      const clock = new FixedStepClock(1 / 240, 16)
      let steps = 0
      for (let f = 0; f < hz; f++) steps += clock.advance(1 / hz)
      expect(Math.abs(steps - 240)).toBeLessThanOrEqual(1)
    }
  })

  it('limits catch-up after a long pause and drops the rest', () => {
    const clock = new FixedStepClock(1 / 240, 8)
    expect(clock.advance(5)).toBe(8)
    expect(clock.advance(1 / 240 + 1e-9)).toBe(1)
  })

  it('ignores negative, zero and non-finite time', () => {
    const clock = new FixedStepClock(0.01, 4)
    expect(clock.advance(-1)).toBe(0)
    expect(clock.advance(0)).toBe(0)
    expect(clock.advance(Number.NaN)).toBe(0)
  })
})
