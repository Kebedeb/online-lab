import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  SimJsonError,
  validateSimDefinition,
  type Area,
  type Simulation,
} from '../src/simulations/schema.ts'

export const AREAS: readonly Area[] = ['ee', 'physics']

/**
 * Find every <root>/ee/<folder>/sim.json and <root>/physics/<folder>/sim.json,
 * check each one, and return them sorted by area then name. Folders without a
 * sim.json (such as shared/) are skipped. A missing ee/ or physics/ folder is
 * treated as empty. Any invalid file throws a SimJsonError naming it.
 */
export function discoverSimulations(root: string): { simulations: Simulation[]; files: string[] } {
  const simulations: Simulation[] = []
  const files: string[] = []
  for (const area of AREAS) {
    const areaDir = join(root, area)
    if (!existsSync(areaDir)) continue
    const folders = readdirSync(areaDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
    for (const slug of folders) {
      const file = join(areaDir, slug, 'sim.json')
      if (!existsSync(file)) continue
      files.push(file)
      const shown = relative(root, file).replaceAll('\\', '/')
      let data: unknown
      try {
        data = JSON.parse(readFileSync(file, 'utf8'))
      } catch (err) {
        throw new SimJsonError(shown, [`not valid JSON: ${(err as Error).message}`])
      }
      simulations.push({ ...validateSimDefinition(data, shown), area, slug })
    }
  }
  simulations.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name))
  return { simulations, files }
}
