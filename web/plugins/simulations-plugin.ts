import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { AREAS, discoverSimulations } from './discover.ts'

const VIRTUAL_ID = 'virtual:simulations'
const RESOLVED_ID = '\0' + VIRTUAL_ID

/**
 * Provides `import { simulations } from 'virtual:simulations'`: the list of
 * simulations found in the repository's ee/ and physics/ folders at build
 * time, with or without a topic folder (see discover.ts). An invalid sim.json
 * stops the build with an error naming the file. In the dev server, adding,
 * changing or removing any sim.json under ee/ or physics/, at any depth,
 * reloads the page.
 */
export function simulationsPlugin(root = resolve(import.meta.dirname, '..', '..')): Plugin {
  return {
    name: 'simulations',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined
      const { simulations, files } = discoverSimulations(root)
      for (const file of files) this.addWatchFile(file)
      return `export const simulations = ${JSON.stringify(simulations)};`
    },
    configureServer(server) {
      const dirs = AREAS.map((a) => resolve(root, a))
      server.watcher.add(dirs)
      const onChange = (file: string) => {
        if (!file.endsWith('sim.json')) return
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID)
        if (mod) server.moduleGraph.invalidateModule(mod)
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('add', onChange)
      server.watcher.on('change', onChange)
      server.watcher.on('unlink', onChange)
    },
  }
}
