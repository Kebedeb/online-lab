/** The potentials and their settings, with the same limits as potentials.py. */

export interface Setting {
  name: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
}

const s = (name: string, label: string, unit: string, min: number, max: number, value: number, step = 0.01): Setting => ({
  name,
  label,
  unit,
  min,
  max,
  step,
  value,
})

const view = s('view', 'Visible half-width', 'nm', 2, 40, 10, 0.5)

export const KINDS: { kind: string; label: string; settings: Setting[] }[] = [
  { kind: 'infinite', label: 'Infinite well', settings: [s('width', 'Width', 'nm', 0.1, 10, 1)] },
  { kind: 'finite', label: 'Finite well', settings: [s('width', 'Width', 'nm', 0.1, 10, 1), s('depth', 'Depth', 'eV', 0.1, 50, 10, 0.1)] },
  {
    kind: 'stepped',
    label: 'Stepped well',
    settings: [
      s('width', 'Width', 'nm', 0.2, 10, 2),
      s('depth_left', 'Depth, left part', 'eV', 0, 50, 10, 0.1),
      s('depth_right', 'Depth, right part', 'eV', 0, 50, 5, 0.1),
      s('step_at', 'Step position (share of width)', '', 0.1, 0.9, 0.5),
    ],
  },
  { kind: 'harmonic', label: 'Harmonic oscillator', settings: [s('k', 'Spring constant k', 'eV/nm²', 0.5, 100, 8, 0.1)] },
  { kind: 'v-shaped', label: 'V-shaped well', settings: [s('slope', 'Slope', 'eV/nm', 0.5, 100, 10, 0.1)] },
  { kind: 'morse', label: 'Morse', settings: [s('depth', 'Depth', 'eV', 0.5, 20, 5, 0.1), s('a', 'Width parameter a', '1/nm', 0.5, 10, 4)] },
  { kind: 'poschl-teller', label: 'Pöschl–Teller', settings: [s('lam', 'λ', '', 0.5, 20, 6), s('a', 'Width parameter a', '1/nm', 0.5, 10, 2.5)] },
  {
    kind: 'double',
    label: 'Double well',
    settings: [s('width', 'Width of each', 'nm', 0.1, 5, 1), s('depth', 'Depth', 'eV', 0.1, 50, 10, 0.1), s('separation', 'Distance between centers', 'nm', 0.1, 10, 1.2)],
  },
  {
    kind: 'several',
    label: 'Several wells',
    settings: [
      s('count', 'Number of wells', '', 1, 8, 4, 1),
      s('width', 'Width of each', 'nm', 0.1, 3, 0.4),
      s('depth', 'Depth', 'eV', 0.1, 50, 10, 0.1),
      s('spacing', 'Distance between centers', 'nm', 0.1, 5, 0.6),
      s('field', 'Electric field (slope)', 'eV/nm', -10, 10, 0, 0.1),
    ],
  },
  { kind: 'hydrogen', label: 'Hydrogen', settings: [s('l', 'ℓ', '', 0, 3, 0, 1), s('radius', 'Largest distance', 'nm', 1, 20, 3, 0.1)] },
  { kind: 'barrier', label: 'Barrier', settings: [s('height', 'Height', 'eV', -30, 30, 6, 0.1), s('width', 'Width', 'nm', 0.01, 5, 0.2), view] },
  { kind: 'step', label: 'Step', settings: [s('height', 'Height', 'eV', -30, 30, 3, 0.1), view] },
  {
    kind: 'two-barriers',
    label: 'Two barriers',
    settings: [s('height', 'Height', 'eV', -30, 30, 6, 0.1), s('width', 'Width of each', 'nm', 0.01, 5, 0.2), s('gap', 'Gap', 'nm', 0.05, 10, 1), view],
  },
  { kind: 'empty', label: 'Empty space', settings: [view] },
  { kind: 'drawn', label: 'Drawn', settings: [] },
]

export const MASS = s('mass', 'Mass', 'electron masses', 0.1, 10, 1, 0.1)
