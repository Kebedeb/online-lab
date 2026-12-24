import { readFileSync } from 'node:fs'
import katex from 'katex'
import type { Plugin } from 'vite'

const SUFFIX = '.tex?katex'

/**
 * Render TeX to HTML at build time, so the browser gets finished markup and
 * never downloads KaTeX's JavaScript (about half of the site's script).
 * Only KaTeX's stylesheet and fonts are still needed.
 *
 *   import html from './equation.tex?katex'
 *
 * Linked symbols are written \htmlData{sym=<key>}{<symbol>}; see
 * src/common/LinkedEquation.tsx. A TeX error stops the build.
 */
export function renderTex(tex: string): string {
  return katex.renderToString(tex.trim(), {
    displayMode: true,
    output: 'html',
    throwOnError: true,
    // \htmlData is a KaTeX extension; allow it and nothing else.
    strict: (code: string) => (code === 'htmlExtension' ? 'ignore' : 'warn'),
    trust: (ctx) => ctx.command === '\\htmlData',
  })
}

export function katexPlugin(): Plugin {
  return {
    name: 'katex-prerender',
    load(id) {
      if (!id.endsWith(SUFFIX)) return undefined
      const file = id.slice(0, -'?katex'.length)
      this.addWatchFile(file)
      return `export default ${JSON.stringify(renderTex(readFileSync(file, 'utf8')))};`
    },
  }
}
