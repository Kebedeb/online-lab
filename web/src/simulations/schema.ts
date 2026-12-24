/**
 * The shape of a simulation's sim.json, as described in plan.md, and the
 * check that a file matches it. Pure: no file system, no DOM.
 *
 * Required, from plan.md:
 *   name, language, inputs[{ id, label, unit, min, max, default }],
 *   outputs[{ id, label, unit }]
 *
 * Optional, added by the website (never required):
 *   description: one plain sentence shown in the simulation list.
 *
 * Unknown extra fields are allowed and ignored, so a simulation can carry
 * notes for its own use without breaking the site.
 */

export type Area = 'ee' | 'physics'

export interface SimInput {
  id: string
  label: string
  unit: string
  min: number
  max: number
  default: number
}

export interface SimOutput {
  id: string
  label: string
  unit: string
}

export interface SimDefinition {
  name: string
  language: string
  inputs: SimInput[]
  outputs: SimOutput[]
  description?: string
}

/** A discovered simulation: its sim.json plus where it was found. */
export interface Simulation extends SimDefinition {
  area: Area
  /** Topic folder, e.g. "quantum_mechanics"; absent for <area>/<simulation>/. */
  topic?: string
  /** Folder name, e.g. "simulation_1". */
  slug: string
}

/** A topic folder's name for people: "quantum_mechanics" becomes "Quantum mechanics". */
export function topicLabel(folder: string): string {
  const words = folder.replace(/[_-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Where a simulation lives: "physics/quantum_mechanics/stern_gerlach" or "ee/rc_circuit". */
export function simulationPath(sim: Pick<Simulation, 'area' | 'topic' | 'slug'>): string {
  return [sim.area, sim.topic, sim.slug].filter(Boolean).join('/')
}

export class SimJsonError extends Error {
  readonly file: string
  readonly problems: string[]

  constructor(file: string, problems: string[]) {
    super(`${file} is not a valid sim.json:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    this.name = 'SimJsonError'
    this.file = file
    this.problems = problems
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Check parsed JSON against the sim.json shape. Collects every problem it
 * finds and throws one SimJsonError naming the file, or returns the typed
 * definition.
 */
export function validateSimDefinition(data: unknown, file: string): SimDefinition {
  const problems: string[] = []
  if (!isRecord(data)) {
    throw new SimJsonError(file, ['the file must contain one JSON object { ... }'])
  }

  const text = (obj: Record<string, unknown>, key: string, where: string, allowEmpty = false) => {
    const v = obj[key]
    if (typeof v !== 'string') {
      problems.push(`${where}"${key}" must be text, got ${v === undefined ? 'nothing' : JSON.stringify(v)}`)
      return ''
    }
    if (!allowEmpty && v.trim() === '') problems.push(`${where}"${key}" must not be empty`)
    return v
  }
  const num = (obj: Record<string, unknown>, key: string, where: string) => {
    const v = obj[key]
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      problems.push(`${where}"${key}" must be a number, got ${v === undefined ? 'nothing' : JSON.stringify(v)}`)
      return Number.NaN
    }
    return v
  }

  const name = text(data, 'name', '')
  const language = text(data, 'language', '')

  let description: string | undefined
  if (data.description !== undefined) {
    description = text(data, 'description', '')
  }

  const inputs: SimInput[] = []
  if (!Array.isArray(data.inputs)) {
    problems.push('"inputs" must be a list [ ... ]')
  } else {
    data.inputs.forEach((raw: unknown, n: number) => {
      const where = `inputs[${n}]: `
      if (!isRecord(raw)) {
        problems.push(`${where}must be an object { ... }`)
        return
      }
      const input: SimInput = {
        id: text(raw, 'id', where),
        label: text(raw, 'label', where),
        // A unit may be empty for a quantity without units.
        unit: text(raw, 'unit', where, true),
        min: num(raw, 'min', where),
        max: num(raw, 'max', where),
        default: num(raw, 'default', where),
      }
      if (input.min >= input.max) problems.push(`${where}"min" must be less than "max"`)
      if (input.default < input.min || input.default > input.max) {
        problems.push(`${where}"default" must be between "min" and "max"`)
      }
      inputs.push(input)
    })
  }

  const outputs: SimOutput[] = []
  if (!Array.isArray(data.outputs)) {
    problems.push('"outputs" must be a list [ ... ]')
  } else {
    data.outputs.forEach((raw: unknown, n: number) => {
      const where = `outputs[${n}]: `
      if (!isRecord(raw)) {
        problems.push(`${where}must be an object { ... }`)
        return
      }
      outputs.push({
        id: text(raw, 'id', where),
        label: text(raw, 'label', where),
        unit: text(raw, 'unit', where, true),
      })
    })
  }

  const seen = new Set<string>()
  for (const { id } of [...inputs, ...outputs]) {
    if (id && seen.has(id)) problems.push(`id "${id}" is used more than once`)
    seen.add(id)
  }

  if (problems.length > 0) throw new SimJsonError(file, problems)
  const def: SimDefinition = { name, language, inputs, outputs }
  if (description !== undefined) def.description = description
  return def
}
