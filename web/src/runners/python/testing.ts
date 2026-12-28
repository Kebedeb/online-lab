/**
 * For tests in Node only: runs the real host (real Pyodide, real NumPy) in the
 * test's own process, connected through a MessageChannel instead of a Worker.
 * Uses the NumPy file that the build checks and caches (web/.cache/), so
 * nothing is downloaded. Never imported by the site.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { MessageChannel } from 'node:worker_threads'
import { createRequire } from 'node:module'
import type { Channel, RunnerOptions } from './client'
import { createHost } from './host'
import type { FromWorker, ToWorker } from './protocol'

const WEB = resolve(import.meta.dirname, '../../..')

export function nodePyodide() {
  const require = createRequire(join(WEB, 'package.json'))
  const dir = dirname(require.resolve('pyodide/package.json'))
  const version = (require('pyodide/package.json') as { version: string }).version
  const packageCacheDir = join(WEB, '.cache', 'pyodide', version)
  if (!existsSync(packageCacheDir)) {
    throw new Error(`NumPy for Pyodide ${version} is not in ${packageCacheDir}. Run "npm run fetch:python" in web/.`)
  }
  return { indexURL: dir.replaceAll('\\', '/') + '/', packageCacheDir }
}

/** A connect() for PythonRunner that runs the host in this process. */
export function nodeConnect(): Channel {
  const { port1, port2 } = new MessageChannel()
  const host = createHost({
    importPyodide: async () => (await import('pyodide')).loadPyodide as never,
    post: (message: FromWorker, transfer) => port2.postMessage(message, transfer as never),
  })
  port2.on('message', (data: ToWorker) => void host.handle(data))
  const channel: Channel = {
    postMessage: (m, transfer) => port1.postMessage(m, transfer as never),
    onmessage: null,
    close: () => {
      port1.close()
      port2.close()
    },
  }
  port1.on('message', (data: FromWorker) => channel.onmessage?.({ data } as MessageEvent<FromWorker>))
  return channel
}

export function nodeRunnerOptions(): Pick<RunnerOptions, 'connect' | 'load'> {
  return { connect: nodeConnect, load: nodePyodide() }
}
