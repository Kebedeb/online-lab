/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { katexPlugin } from './plugins/katex-plugin.ts'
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

// https://vite.dev/config/
export default defineConfig({
  base: basePath(),
  plugins: [
    react(),
    simulationsPlugin(),
    katexPlugin(),
    {
      name: 'site-name',
      transformIndexHtml: (html) => html.replaceAll('%SITE_NAME%', SITE_NAME),
    },
  ],
  test: {
    environment: 'node',
    // Show the measured numbers that the physics tests print.
    silent: false,
    include: ['src/**/*.test.{ts,tsx}', 'plugins/**/*.test.ts'],
  },
})
