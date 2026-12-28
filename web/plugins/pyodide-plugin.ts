import type { Plugin } from 'vite'
import { ensurePackageFiles, pyodideVersion, servedFiles } from './pyodide-files.ts'

const VIRTUAL_ID = 'virtual:python-files'
const RESOLVED_ID = '\0' + VIRTUAL_ID

const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.whl': 'application/zip',
}

function typeOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return TYPES[name.slice(dot)] ?? 'application/octet-stream'
}

/**
 * Serves Python (Pyodide, its standard library, and NumPy) from the site
 * itself, under <base>pyodide/: from memory in the dev server, and as files in
 * dist/pyodide/ when building. Pages load it only when they ask for it
 * (see src/runners/python/).
 *
 * Also provides `virtual:python-files`: the Pyodide version and the size of
 * each served file, so loading can show real download progress. It is a few
 * bytes, and only the Python runner imports it.
 */
export function pyodidePlugin(): Plugin {
  let base = '/'
  return {
    name: 'pyodide-files',
    configResolved(config) {
      base = config.base
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined
      const sizes = Object.fromEntries([...servedFiles()].map(([name, read]) => [name, read().length]))
      return `export const version = ${JSON.stringify(pyodideVersion())}\nexport const sizes = ${JSON.stringify(sizes)}\n`
    },
    async buildStart() {
      // Downloads NumPy's file if it is missing, and checks it either way.
      await ensurePackageFiles((msg) => this.info(msg))
    },
    configureServer(server) {
      const prefix = `${base}pyodide/`
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(prefix)) return next()
        const read = servedFiles().get(path.slice(prefix.length))
        if (!read) {
          res.statusCode = 404
          res.end('Not one of the Python files this site serves.')
          return
        }
        const data = read()
        res.setHeader('Content-Type', typeOf(path))
        res.setHeader('Content-Length', data.length)
        res.end(data)
      })
    },
    generateBundle() {
      for (const [name, read] of servedFiles()) {
        this.emitFile({ type: 'asset', fileName: `pyodide/${name}`, source: read() })
      }
    },
  }
}
