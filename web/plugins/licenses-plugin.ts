import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import type { Plugin } from 'vite'
import { cacheDir, pyodideDir, pyodideVersion, servedPackages } from './pyodide-files.ts'

/*
 * The third-party software the site ships, with their license texts, served
 * under <base>licenses/ and listed by `virtual:credits` for the credits page
 * (#/credits).
 *
 * License texts come from the packages themselves where they include one,
 * from NumPy's wheel, and otherwise from web/licenses/ (copied from each
 * project's repository at the release the site uses; see web/licenses/README.md).
 */

const WEB = resolve(import.meta.dirname, '..')
const VIRTUAL_ID = 'virtual:credits'
const RESOLVED_ID = '\0' + VIRTUAL_ID

export interface Credit {
  id: string
  name: string
  /** What the site uses it for. */
  use: string
  version: string
  license: string
  source: string
  /** File name under <base>licenses/. */
  file: string
}

function packageDir(name: string): string {
  const require = createRequire(join(WEB, 'package.json'))
  return dirname(require.resolve(`${name}/package.json`))
}

function packageVersion(name: string): string {
  return JSON.parse(readFileSync(join(packageDir(name), 'package.json'), 'utf8')).version as string
}

/** One file from a zip archive (a wheel), without an unzip package. */
export function readFromZip(zip: Buffer, wanted: string): Buffer {
  // End of central directory: signature 0x06054b50, within the last 64 kB.
  let eocd = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a zip file.')
  const count = zip.readUInt16LE(eocd + 10)
  let p = zip.readUInt32LE(eocd + 16)
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip directory.')
    const method = zip.readUInt16LE(p + 10)
    const size = zip.readUInt32LE(p + 20)
    const nameLen = zip.readUInt16LE(p + 28)
    const extraLen = zip.readUInt16LE(p + 30)
    const commentLen = zip.readUInt16LE(p + 32)
    const local = zip.readUInt32LE(p + 42)
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen)
    if (name === wanted) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(start, start + size)
      if (method === 0) return Buffer.from(data)
      if (method === 8) return inflateRawSync(data)
      throw new Error(`Unsupported zip compression ${method} for ${wanted}.`)
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  throw new Error(`${wanted} is not in the archive.`)
}

function numpyPackage() {
  const pkg = servedPackages().find((p) => p.name === 'numpy')
  if (!pkg) throw new Error('NumPy is not among the served Python packages.')
  return pkg
}

function pythonVersion(): string {
  const lock = JSON.parse(readFileSync(join(pyodideDir(), 'pyodide-lock.json'), 'utf8')) as { info: { python: string } }
  return lock.info.python
}

/** Every credit, and how to read its license text. */
export function credits(): { credit: Credit; read: () => Buffer }[] {
  const numpy = numpyPackage()
  const fromWeb = (file: string) => () => readFileSync(join(WEB, 'licenses', file))
  const fromPackage = (name: string, file = 'LICENSE') => () => readFileSync(join(packageDir(name), file))
  return [
    {
      credit: {
        id: 'pyodide',
        name: 'Pyodide',
        use: 'Runs Python in the browser (simulations written in Python)',
        version: pyodideVersion(),
        license: 'Mozilla Public License 2.0',
        source: 'https://github.com/pyodide/pyodide',
        file: 'pyodide.txt',
      },
      read: fromWeb('pyodide-LICENSE.txt'),
    },
    {
      credit: {
        id: 'python',
        name: 'Python (CPython) and its standard library',
        use: 'The Python language, inside Pyodide',
        version: pythonVersion(),
        license: 'Python Software Foundation License',
        source: 'https://github.com/python/cpython',
        file: 'python.txt',
      },
      read: fromWeb('cpython-LICENSE.txt'),
    },
    {
      credit: {
        id: 'numpy',
        name: 'NumPy',
        use: 'Numerical arrays and linear algebra for Python simulations',
        version: numpy.version,
        license: 'BSD 3-Clause, with the licenses of the libraries it includes',
        source: 'https://github.com/numpy/numpy',
        file: 'numpy.txt',
      },
      read: () =>
        readFromZip(
          readFileSync(join(cacheDir(), numpy.file_name)),
          `numpy-${numpy.version}.dist-info/licenses/LICENSE.txt`,
        ),
    },
    {
      credit: {
        id: 'react',
        name: 'React and React DOM',
        use: 'Builds the pages',
        version: packageVersion('react'),
        license: 'MIT License',
        source: 'https://github.com/facebook/react',
        file: 'react.txt',
      },
      read: fromPackage('react'),
    },
    {
      credit: {
        id: 'katex',
        name: 'KaTeX',
        use: 'Typesets equations (at build time) and its math fonts',
        version: packageVersion('katex'),
        license: 'MIT License',
        source: 'https://github.com/KaTeX/KaTeX',
        file: 'katex.txt',
      },
      read: fromPackage('katex'),
    },
    {
      credit: {
        id: 'instrument-sans',
        name: 'Instrument Sans',
        use: 'The font for headings and text (packaged by Fontsource)',
        version: packageVersion('@fontsource-variable/instrument-sans'),
        license: 'SIL Open Font License 1.1',
        source: 'https://github.com/Instrument/instrument-sans',
        file: 'instrument-sans.txt',
      },
      read: fromPackage('@fontsource-variable/instrument-sans'),
    },
    {
      credit: {
        id: 'ibm-plex-mono',
        name: 'IBM Plex Mono',
        use: 'The font for numbers and readings (packaged by Fontsource)',
        version: packageVersion('@fontsource/ibm-plex-mono'),
        license: 'SIL Open Font License 1.1',
        source: 'https://github.com/IBM/plex',
        file: 'ibm-plex-mono.txt',
      },
      read: fromPackage('@fontsource/ibm-plex-mono'),
    },
  ]
}

/** Serves the license texts under <base>licenses/ and provides `virtual:credits`. */
export function licensesPlugin(): Plugin {
  let base = '/'
  return {
    name: 'licenses',
    configResolved(config) {
      base = config.base
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined
      return `export const credits = ${JSON.stringify(credits().map((c) => c.credit))}\n`
    },
    configureServer(server) {
      const prefix = `${base}licenses/`
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(prefix)) return next()
        const found = credits().find((c) => c.credit.file === path.slice(prefix.length))
        if (!found) {
          res.statusCode = 404
          res.end('Not one of the license texts this site serves.')
          return
        }
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(found.read())
      })
    },
    generateBundle() {
      for (const { credit, read } of credits()) {
        this.emitFile({ type: 'asset', fileName: `licenses/${credit.file}`, source: read() })
      }
    },
  }
}
