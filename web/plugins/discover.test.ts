import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SimJsonError, validateSimDefinition } from '../src/simulations/schema.ts'
import { discoverSimulations } from './discover.ts'

const fixtures = resolve(import.meta.dirname, '__fixtures__')

describe('discoverSimulations', () => {
  it('finds valid files in ee/ and physics/ and skips folders without sim.json', () => {
    const { simulations } = discoverSimulations(join(fixtures, 'valid'))
    expect(simulations.map((s) => `${s.area}/${s.slug}`)).toEqual([
      'ee/rc_circuit',
      'physics/pendulum',
    ])
    const rc = simulations[0]
    expect(rc.name).toBe('RC circuit')
    expect(rc.description).toBe('A capacitor charging through a resistor.')
    expect(rc.inputs[0]).toEqual({
      id: 'voltage',
      label: 'Voltage',
      unit: 'V',
      min: 0,
      max: 10,
      default: 5,
    })
    // description is optional, and unknown fields are dropped.
    expect(simulations[1].description).toBeUndefined()
    expect(simulations[1]).not.toHaveProperty('notes')
  })

  it('returns an empty list when there are no sim.json files', () => {
    expect(discoverSimulations(join(fixtures, 'none')).simulations).toEqual([])
  })

  it('returns an empty list when ee/ and physics/ do not exist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sims-'))
    try {
      expect(discoverSimulations(dir).simulations).toEqual([])
    } finally {
      rmSync(dir, { recursive: true })
    }
  })

  it('names the file and lists every problem in an invalid sim.json', () => {
    let error: unknown
    try {
      discoverSimulations(join(fixtures, 'invalid'))
    } catch (err) {
      error = err
    }
    expect(error).toBeInstanceOf(SimJsonError)
    const e = error as SimJsonError
    expect(e.file).toBe('physics/bad/sim.json')
    expect(e.message).toContain('physics/bad/sim.json')
    expect(e.problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('"language" must be text'),
        expect.stringContaining('"min" must be less than "max"'),
        expect.stringContaining('"default" must be between'),
        expect.stringContaining('"outputs" must be a list'),
      ]),
    )
  })

  it('names the file when it is not valid JSON', () => {
    expect(() => discoverSimulations(join(fixtures, 'broken'))).toThrow(/ee\/broken\/sim\.json[\s\S]*not valid JSON/)
  })
})

describe('validateSimDefinition', () => {
  const good = {
    name: 'X',
    language: 'cpp',
    inputs: [{ id: 'a', label: 'A', unit: 'V', min: 0, max: 1, default: 0 }],
    outputs: [{ id: 'b', label: 'B', unit: 'A' }],
  }

  it('accepts exactly the fields from plan.md, with no description', () => {
    expect(validateSimDefinition(good, 'f')).toEqual(good)
  })

  it('rejects a description that is not text', () => {
    expect(() => validateSimDefinition({ ...good, description: 3 }, 'f')).toThrow(/"description" must be text/)
  })

  it('rejects ids used twice', () => {
    const dup = { ...good, outputs: [{ id: 'a', label: 'B', unit: '' }] }
    expect(() => validateSimDefinition(dup, 'f')).toThrow(/id "a" is used more than once/)
  })

  it('rejects input fields that are missing or of the wrong type', () => {
    const bad = { ...good, inputs: [{ id: 'a', label: 'A', min: '0', max: 1, default: 0 }] }
    expect(() => validateSimDefinition(bad, 'f')).toThrow(/inputs\[0\]: "unit" must be text[\s\S]*inputs\[0\]: "min" must be a number/)
  })

  it('rejects something that is not an object', () => {
    expect(() => validateSimDefinition([], 'f')).toThrow(SimJsonError)
  })
})
