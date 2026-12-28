/// <reference lib="webworker" />
// The Web Worker that runs Python, so the page never freezes. Pyodide is
// loaded as a plain file from our own site (<base>pyodide/pyodide.mjs).
import { createHost } from './host'
import type { ToWorker } from './protocol'

const scope = self as unknown as DedicatedWorkerGlobalScope

const host = createHost({
  importPyodide: async (indexURL) => {
    const mod = (await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`)) as typeof import('pyodide')
    return mod.loadPyodide as never
  },
  post: (message, transfer) => scope.postMessage(message, transfer),
})

scope.onmessage = (e: MessageEvent<ToWorker>) => {
  void host.handle(e.data)
}
