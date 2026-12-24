import { type Connection, type Experiment, MAX_DEVICES, PORTS, type Piece } from '../src/experiment'
import type { Random } from '../src/random'

/**
 * Build a random valid experiment: pieces are added one at a time, each fed
 * by outputs that are still free, so there are no loops and everything is
 * reachable from the oven. Combiners take one or two free beams, in either
 * order, including missed beams of other combiners.
 */
export function randomExperiment(random: Random, maxDevices = MAX_DEVICES): Experiment {
  const pieces: Piece[] = [{ id: 'oven', kind: 'oven' }]
  const connections: Connection[] = []
  const free: { piece: string; port: string }[] = [{ piece: 'oven', port: 'out' }]
  const pick = <T,>(list: T[]): T => list.splice(Math.floor(random() * list.length), 1)[0]
  const angle = () => {
    const u = random()
    if (u < 0.2) return 0
    if (u < 0.4) return 90
    if (u < 0.45) return 180
    return Math.round(random() * 1800) / 10
  }
  const devices = 1 + Math.floor(random() * maxDevices)
  for (let n = 1; n <= devices && free.length > 0; n++) {
    const kind = n > 1 && random() < 0.4 ? 'combiner' : 'machine'
    const id = `${kind === 'machine' ? 'm' : 'c'}${n}`
    pieces.push({ id, kind, angle: angle() })
    if (kind === 'machine') {
      connections.push({ from: pick(free), to: { piece: id, port: 'in' } })
    } else {
      const ports = random() < 0.5 ? ['plus', 'minus'] : ['minus', 'plus']
      const take = free.length >= 2 && random() < 0.75 ? 2 : 1
      for (let k = 0; k < take; k++) connections.push({ from: pick(free), to: { piece: id, port: ports[k] } })
    }
    for (const port of PORTS[kind].outputs) free.push({ piece: id, port })
  }
  // Now and then, end a beam at a counter placed by hand.
  let k = 0
  while (free.length > 0 && random() < 0.3) {
    const id = `counter${++k}`
    pieces.push({ id, kind: 'counter' })
    connections.push({ from: pick(free), to: { piece: id, port: 'in' } })
  }
  return { pieces, connections }
}
