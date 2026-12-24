import type { Connection, Experiment, Piece } from './experiment'

/*
 * Ready-made experiments. They are plain data, exactly what the planned
 * editor will save and load.
 */

export interface Example {
  id: string
  name: string
  /** What it shows, in one sentence. */
  shows: string
  experiment: Experiment
}

const link = (from: string, fromPort: string, to: string, toPort = 'in'): Connection => ({
  from: { piece: from, port: fromPort },
  to: { piece: to, port: toPort },
})

const oven: Piece = { id: 'oven', kind: 'oven' }

/** Machines in a row at these angles, each + output feeding the next machine. */
export function row(...angles: number[]): Experiment {
  const pieces: Piece[] = [oven]
  const connections: Connection[] = []
  angles.forEach((angle, n) => {
    const id = `m${n + 1}`
    pieces.push({ id, kind: 'machine', angle })
    connections.push(n === 0 ? link('oven', 'out', id) : link(`m${n}`, 'plus', id))
  })
  return { pieces, connections }
}

/**
 * SG_z, its + output into SG_x, both SG_x outputs into a combiner at 90°,
 * then a last machine (SG_z unless another angle is given).
 */
export function putBackTogether(lastAngle = 0): Experiment {
  return {
    pieces: [
      oven,
      { id: 'm1', kind: 'machine', angle: 0 },
      { id: 'm2', kind: 'machine', angle: 90 },
      { id: 'c1', kind: 'combiner', angle: 90 },
      { id: 'm3', kind: 'machine', angle: lastAngle },
    ],
    connections: [
      link('oven', 'out', 'm1'),
      link('m1', 'plus', 'm2'),
      link('m2', 'plus', 'c1', 'plus'),
      link('m2', 'minus', 'c1', 'minus'),
      link('c1', 'out', 'm3'),
    ],
  }
}

/** The same, with the SG_x − path left unconnected: it ends at a counter. */
export function blockOnePath(): Experiment {
  const e = putBackTogether()
  return { pieces: e.pieces, connections: e.connections.filter((c) => !(c.from.piece === 'm2' && c.from.port === 'minus')) }
}

/**
 * Like "Put it back together", but the + path goes through an extra SG_z
 * (m4) and only its + output continues to the combiner.
 */
export function changeOnePath(): Experiment {
  return {
    pieces: [
      oven,
      { id: 'm1', kind: 'machine', angle: 0 },
      { id: 'm2', kind: 'machine', angle: 90 },
      { id: 'm4', kind: 'machine', angle: 0 },
      { id: 'c1', kind: 'combiner', angle: 90 },
      { id: 'm3', kind: 'machine', angle: 0 },
    ],
    connections: [
      link('oven', 'out', 'm1'),
      link('m1', 'plus', 'm2'),
      link('m2', 'plus', 'm4'),
      link('m4', 'plus', 'c1', 'plus'),
      link('m2', 'minus', 'c1', 'minus'),
      link('c1', 'out', 'm3'),
    ],
  }
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'three-in-a-row',
    name: 'Three in a row',
    shows: 'Each measurement resets the spin.',
    experiment: row(0, 90, 60),
  },
  {
    id: 'put-it-back-together',
    name: 'Put it back together',
    shows: 'Nothing recorded the path, so the atom is still +z.',
    experiment: putBackTogether(),
  },
  {
    id: 'block-one-path',
    name: 'Block one path',
    shows: 'Blocking a path changes the result.',
    experiment: blockOnePath(),
  },
  {
    id: 'change-one-path',
    name: 'Change one path',
    shows: 'What happens when beams no longer match.',
    experiment: changeOnePath(),
  },
]
