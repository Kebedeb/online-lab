// Provided by plugins/simulations-plugin.ts. Use ./index.ts, which adds the type.
declare module 'virtual:simulations' {
  export const simulations: unknown[]
}

// Provided by plugins/katex-plugin.ts: TeX rendered to HTML at build time.
declare module '*.tex?katex' {
  const html: string
  export default html
}

// Provided by plugins/pyodide-plugin.ts: the Pyodide version, and the size in
// bytes of each file served under <base>pyodide/.
declare module 'virtual:python-files' {
  export const version: string
  export const sizes: Record<string, number>
}

declare module 'virtual:credits' {
  /** Third-party software the site ships (web/plugins/licenses-plugin.ts). */
  export const credits: {
    id: string
    name: string
    use: string
    version: string
    license: string
    source: string
    /** File name under <base>licenses/. */
    file: string
  }[]
}
