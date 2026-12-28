/// <reference types="vitest/config" />
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { katexPlugin } from './plugins/katex-plugin.ts'
import { licensesPlugin } from './plugins/licenses-plugin.ts'
import { pyodidePlugin } from './plugins/pyodide-plugin.ts'
import { simulationsPlugin } from './plugins/simulations-plugin.ts'
import { SITE_NAME } from './src/site.ts'

/**
 * GitHub Pages serves the site from a subpath such as /repo-name/.
 * Set BASE_PATH when building for it, e.g. BASE_PATH=/repo-name/ npm run build.
 * It defaults to "/" for local work.
 */
function basePath(): string {
  const raw = process.env.BASE_PATH?.trim() || '/'
  if (raw.includes(':')) {
    // Git Bash on Windows rewrites "/name/" into "C:/Program Files/Git/name/".
    throw new Error(
      `BASE_PATH looks like a Windows file path (${raw}). In Git Bash, write it ` +
        'without the leading slash, e.g. BASE_PATH=online-lab npm run build.',
    )
  }
  const withLead = raw.startsWith('/') ? raw : `/${raw}`
  return withLead.endsWith('/') ? withLead : `${withLead}/`
}

/** The repository root: web/, physics/ and ee/ sit side by side in it. */
const REPO = resolve(import.meta.dirname, '..')

// https://vite.dev/config/
export default defineConfig({
  base: basePath(),
  resolve: {
    // Views import their models as '@physics/<topic>/<simulation>/src/...'.
    alias: {
      '@physics': resolve(REPO, 'physics'),
      '@ee': resolve(REPO, 'ee'),
    },
  },
  // Pyodide is loaded as plain files from <base>pyodide/ (see
  // plugins/pyodide-plugin.ts), never bundled.
  optimizeDeps: { exclude: ['pyodide'] },
  server: {
    // Models live outside web/. Let the dev server read them, and nothing
    // else in the repository (setting this replaces Vite's default).
    fs: {
      allow: [resolve(REPO, 'web'), resolve(REPO, 'physics'), resolve(REPO, 'ee')],
    },
  },
  plugins: [
    react(),
    simulationsPlugin(),
    katexPlugin(),
    pyodidePlugin(),
    licensesPlugin(),
    {
      name: 'site-name',
      transformIndexHtml: (html) => html.replaceAll('%SITE_NAME%', SITE_NAME),
    },
  ],
  test: {
    environment: 'node',
    // Show the measured numbers that the physics tests print.
    silent: false,
    // Look for tests from the repository root, so the models' own tests in
    // physics/ and ee/ run too.
    dir: REPO,
    include: [
      'web/src/**/*.test.{ts,tsx}',
      'web/plugins/**/*.test.ts',
      'physics/**/tests/**/*.test.ts',
      'ee/**/tests/**/*.test.ts',
    ],
    // Model folders have no packages of their own, so their tests cannot
    // import 'vitest'; describe, it and expect are provided as globals.
    globals: true,
  },
})
