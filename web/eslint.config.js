// @ts-check
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  {
    files: ['**/*.{ts,tsx,js}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    // The website: runs in the browser.
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    // Models in ../physics and ../ee, linted by "npm run lint" from the
    // repository root (these patterns are relative to it then). No browser
    // globals; their tests use Vitest's globals.
    files: ['physics/**/*.ts', 'ee/**/*.ts'],
    languageOptions: { globals: globals.vitest },
  },
  {
    // Build tooling and tests of it: run in Node.
    files: ['plugins/**/*.ts', 'vite.config.ts', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
])
