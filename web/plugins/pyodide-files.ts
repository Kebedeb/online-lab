import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

/**
 * The files Python needs in the browser, all served from our own site under
 * <base>/pyodide/. Nothing is fetched from another website by a visitor.
 *
 * Pyodide's engine and standard library come from the `pyodide` npm package.
 * NumPy's file is not in that package: it is fetched once (after `npm ci`, or
 * at build or dev-server start if missing) from Pyodide's own package
 * location for the exact pinned version, checked against the SHA-256 in
 * Pyodide's lock file, and kept in web/.cache/ (not in git).
 */

/** Python packages served with the site. NumPy has no dependencies. */
export const PYTHON_PACKAGES = ['numpy'] as const

/** Files copied from the npm package as they are. */
export const ENGINE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip'] as const

const WEB = resolve(import.meta.dirname, '..')

export function pyodideDir(): string {
  const require = createRequire(join(WEB, 'package.json'))
  return dirname(require.resolve('pyodide/package.json'))
}

export function pyodideVersion(): string {
  return JSON.parse(readFileSync(join(pyodideDir(), 'package.json'), 'utf8')).version as string
}

/** Where downloaded package files are kept, one folder per Pyodide version. */
export function cacheDir(): string {
  return join(WEB, '.cache', 'pyodide', pyodideVersion())
}

interface LockPackage {
  name: string
  version: string
  file_name: string
  sha256: string
  depends: string[]
}
interface Lock {
  info: Record<string, unknown>
  packages: Record<string, LockPackage>
}

function readLock(): Lock {
  return JSON.parse(readFileSync(join(pyodideDir(), 'pyodide-lock.json'), 'utf8')) as Lock
}

/** The packages we serve, with every dependency, from Pyodide's lock file. */
export function servedPackages(): LockPackage[] {
  const lock = readLock()
  const out = new Map<string, LockPackage>()
  const visit = (name: string) => {
    if (out.has(name)) return
    const pkg = lock.packages[name]
    if (!pkg) throw new Error(`Pyodide ${pyodideVersion()} has no package named "${name}".`)
    out.set(name, pkg)
    pkg.depends.forEach(visit)
  }
  PYTHON_PACKAGES.forEach(visit)
  return [...out.values()]
}

/**
 * Pyodide's lock file with only the packages we serve, so a request for any
 * other package fails at once instead of trying to download it.
 */
export function trimmedLock(): string {
  const lock = readLock()
  const keep = new Set(servedPackages().map((p) => p.name))
  lock.packages = Object.fromEntries(Object.entries(lock.packages).filter(([name]) => keep.has(name)))
  return JSON.stringify(lock)
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

/** Pyodide's own package location for this version (the default it would use). */
export function packageSourceUrl(fileName: string): string {
  return `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion()}/full/${fileName}`
}

/** A file whose SHA-256 does not match Pyodide's lock file. */
export class IntegrityError extends Error {}

function mismatch(fileName: string, expected: string, actual: string, from: string): IntegrityError {
  return new IntegrityError(
    [
      `${fileName} does not match Pyodide's lock file, so it was not used.`,
      `  expected SHA-256 ${expected}`,
      `  actual SHA-256   ${actual}`,
      `  from ${from}`,
      'The file may be damaged or changed. Run "npm run fetch:python" to download it again.',
      "If it still does not match, do not work around this: the file is not the one Pyodide's release lists.",
    ].join('\n'),
  )
}

/**
 * Make sure every served package file is in the cache and matches its SHA-256.
 * Downloads only what is missing. A cached file that no longer matches is
 * deleted and the build stops.
 */
export async function ensurePackageFiles(log: (msg: string) => void = console.log): Promise<string[]> {
  const dir = cacheDir()
  mkdirSync(dir, { recursive: true })
  const paths: string[] = []
  for (const pkg of servedPackages()) {
    const path = join(dir, pkg.file_name)
    if (existsSync(path)) {
      const actual = sha256(readFileSync(path))
      if (actual !== pkg.sha256) {
        rmSync(path)
        throw mismatch(pkg.file_name, pkg.sha256, actual, path)
      }
      paths.push(path)
      continue
    }
    const url = packageSourceUrl(pkg.file_name)
    log(`Downloading ${pkg.file_name} for Pyodide ${pyodideVersion()} from ${url}`)
    let res: Response
    try {
      res = await fetch(url)
    } catch (e) {
      throw new Error(`Could not download ${url}: ${(e as Error).message}. Check the internet connection and try again.`, {
        cause: e,
      })
    }
    if (!res.ok) throw new Error(`Could not download ${url}: HTTP ${res.status} ${res.statusText}.`)
    const data = Buffer.from(await res.arrayBuffer())
    const actual = sha256(data)
    if (actual !== pkg.sha256) throw mismatch(pkg.file_name, pkg.sha256, actual, url)
    // Write under a temporary name first, so a half-written file is never used.
    writeFileSync(`${path}.part`, data)
    renameSync(`${path}.part`, path)
    log(`  ${(data.length / 1e6).toFixed(1)} MB, SHA-256 matches Pyodide's lock file.`)
    paths.push(path)
  }
  return paths
}

/** Every file served under <base>/pyodide/, by its name there. */
export function servedFiles(): Map<string, () => Buffer> {
  const files = new Map<string, () => Buffer>()
  for (const name of ENGINE_FILES) files.set(name, () => readFileSync(join(pyodideDir(), name)))
  files.set('pyodide-lock.json', () => Buffer.from(trimmedLock()))
  for (const pkg of servedPackages()) files.set(pkg.file_name, () => readFileSync(join(cacheDir(), pkg.file_name)))
  return files
}
