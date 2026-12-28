// Fetches and checks the Python package files the site serves (NumPy for
// Pyodide). Runs after `npm ci` / `npm install`, and by hand with
// `npm run fetch:python`. Does nothing when the cached files already match.
import { ensurePackageFiles, IntegrityError } from './pyodide-files.ts'

try {
  await ensurePackageFiles()
} catch (e) {
  console.error(`\n${(e as Error).message}\n`)
  // A wrong file must stop everything. A failed download stops too: the build
  // would fail later anyway, with a less clear message.
  process.exit(e instanceof IntegrityError ? 2 : 1)
}
