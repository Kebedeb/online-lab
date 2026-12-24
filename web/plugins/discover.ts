import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  SimJsonError,
  validateSimDefinition,
  type Area,
  type Simulation,
} from '../src/simulations/schema.ts'

export const AREAS: readonly Area[] = ['ee', 'physics']

/** Folders that hold shared code, never a simulation. */
const SKIPPED = new Set(['shared'])

function folders(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !SKIPPED.has(d.name))
    .map((d) => d.name)
    .sort()
}

/**
 * Find every simulation in <root>/ee/ and <root>/physics/, at either depth:
 *
 *   <area>/<simulation>/sim.json
 *   <area>/<topic>/<simulation>/sim.json
 *
 * A folder with a sim.json is a simulation. A folder without one is a topic,
 * and is searched one level down. shared/ folders are skipped at both
 * levels. A missing ee/ or physics/ folder is treated as empty. Any invalid
 * file throws a SimJsonError naming it. Sorted by area, then topic (no
 * topic first), then name.
 */
export function discoverSimulations(root: string): { simulations: Simulation[]; files: string[] } {
  const simulations: Simulation[] = []
  const files: string[] = []

  const read = (file: string, place: { area: Area; topic?: string; slug: string }) => {
    files.push(file)
    const shown = relative(root, file).replaceAll('\\', '/')
    let data: unknown
    try {
      data = JSON.parse(readFileSync(file, 'utf8'))
    } catch (err) {
      throw new SimJsonError(shown, [`not valid JSON: ${(err as Error).message}`])
    }
    const sim: Simulation = { ...validateSimDefinition(data, shown), area: place.area, slug: place.slug }
    if (place.topic) sim.topic = place.topic
    simulations.push(sim)
  }

  for (const area of AREAS) {
    const areaDir = join(root, area)
    if (!existsSync(areaDir)) continue
    for (const name of folders(areaDir)) {
      const file = join(areaDir, name, 'sim.json')
      if (existsSync(file)) {
        read(file, { area, slug: name })
        continue
      }
      // A topic: look one level down.
      for (const slug of folders(join(areaDir, name))) {
        const nested = join(areaDir, name, slug, 'sim.json')
        if (existsSync(nested)) read(nested, { area, topic: name, slug })
      }
    }
  }
  simulations.sort(
    (a, b) =>
      a.area.localeCompare(b.area) ||
      (a.topic ?? '').localeCompare(b.topic ?? '') ||
      a.name.localeCompare(b.name),
  )
  return { simulations, files }
}
