import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'
import { SimJsonError, simulationPath, topicLabel, validateSimDefinition } from '../src/simulations/schema.ts'
import { discoverSimulations } from './discover.ts'
import { simulationsPlugin } from './simulations-plugin.ts'

const fixtures = resolve(import.meta.dirname, '__fixtures__')

describe('discoverSimulations', () => {
  it('finds simulations with and without a topic, and skips shared/ and folders without sim.json', () => {
    const { simulations } = discoverSimulations(join(fixtures, 'valid'))
    // Area first, then topic (none first), then name.
    expect(simulations.map(simulationPath)).toEqual([
      'ee/rc_circuit',
      'ee/circuits/filter',
      'physics/pendulum',
      'physics/quantum_mechanics/spin',
    ])
    expect(simulations[1]).toMatchObject({ area: 'ee', topic: 'circuits', slug: 'filter', name: 'Low-pass filter' })
    expect(simulations[0]).not.toHaveProperty('topic')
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
    const pendulum = simulations[2]
    expect(pendulum.description).toBeUndefined()
    expect(pendulum).not.toHaveProperty('notes')
  })

  it('names a nested file in its error', () => {
    expect(() => discoverSimulations(join(fixtures, 'invalid-nested'))).toThrow(
      /ee\/circuits\/bad_nested\/sim\.json[\s\S]*"name" must not be empty/,
    )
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

describe('topicLabel', () => {
  it('turns a folder name into words', () => {
    expect(topicLabel('quantum_mechanics')).toBe('Quantum mechanics')
    expect(topicLabel('circuits')).toBe('Circuits')
    expect(topicLabel('signal-processing')).toBe('Signal processing')
  })
})

describe('live reload in the development server', () => {
  it('reloads the page when a nested sim.json changes, and serves the new list', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sims-live-'))
    const simDir = join(root, 'physics', 'quantum_mechanics', 'spin')
    mkdirSync(simDir, { recursive: true })
    const write = (name: string) =>
      writeFileSync(
        join(simDir, 'sim.json'),
        JSON.stringify({ name, language: 'typescript', inputs: [], outputs: [] }),
      )
    write('Before')
    const server = await createServer({
      configFile: false,
      root,
      logLevel: 'silent',
      plugins: [simulationsPlugin(root)],
      server: { middlewareMode: true, ws: false },
    })
    try {
      const load = async () => {
        const mod = await server.ssrLoadModule('virtual:simulations')
        return (mod.simulations as { name: string; topic?: string }[]).map((s) => `${s.topic}:${s.name}`)
      }
      expect(await load()).toEqual(['quantum_mechanics:Before'])

      const reloaded = new Promise<void>((done) => {
        const send = server.ws.send.bind(server.ws)
        server.ws.send = ((payload: { type: string }) => {
          if (payload.type === 'full-reload') done()
          return send(payload as never)
        }) as typeof server.ws.send
      })
      // Give the file watcher a moment to start, then change the file.
      await new Promise((r) => setTimeout(r, 300))
      write('After')
      await reloaded
      expect(await load()).toEqual(['quantum_mechanics:After'])
    } finally {
      await server.close()
      rmSync(root, { recursive: true, force: true })
    }
  }, 20_000)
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
