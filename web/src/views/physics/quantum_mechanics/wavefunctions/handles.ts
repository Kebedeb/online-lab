/**
 * Draggable handles on the energy graph: where each setting's handle sits
 * (in nm and eV), and what value a dragged position gives. The settings are
 * the one source of truth: handles and typed numbers both read and write
 * them, so they always agree. Values are kept within range by clampSettings.
 */
import { HBAR2_2M, type Settings, type Shape } from '@physics/quantum_mechanics/wavefunctions/src/potentials'

export interface Handle {
  /** The setting it changes. */
  id: string
  x: number
  y: number
  /** The direction it moves in. */
  axis: 'x' | 'y'
  /**
   * The setting for a pointer at (x, y). Made when the drag starts, from the
   * settings of that moment, so the handle follows the pointer exactly even
   * though the potential's size changes during the drag.
   */
  value: (x: number, y: number) => number
}

const ACOSH_SQRT2 = Math.acosh(Math.SQRT2)
const MORSE_HALF = -Math.log(1 - Math.SQRT1_2)

export function handlesFor(s: Settings, shape: Shape, axis: [number, number]): Handle[] {
  const n = (id: string) => Number(s[id])
  const m = Number(s.mass)
  const mid = (axis[0] + axis[1]) / 2
  switch (s.kind) {
    case 'infinite': {
      const half = n('width') / 2
      return [{ id: 'width', x: half, y: mid, axis: 'x', value: (x) => 2 * Math.abs(x) }]
    }
    // The wells below have their floor at 0 eV and their surroundings (the
    // rim) at +depth, so a depth handle sits on the rim, on the left, away
    // from the level labels: dragging it up makes the well deeper, and it
    // follows the pointer exactly.
    case 'finite': {
      const half = n('width') / 2
      const d = n('depth')
      return [
        { id: 'width', x: half, y: d / 2, axis: 'x', value: (x) => 2 * Math.abs(x) },
        { id: 'depth', x: (shape.view[0] - half) / 2, y: d, axis: 'y', value: (_x, y) => y },
      ]
    }
    case 'stepped': {
      // The deeper part's floor is 0 eV and the rim is at its depth: the rim
      // handle sets that depth. The shallower part keeps a handle on its own
      // floor (rim − its depth). Dragging that floor below 0 makes it the
      // deeper part; its floor then stays at 0 and the rim rises instead.
      const w = n('width')
      const half = w / 2
      const xs = -half + n('step_at') * w
      const d1 = n('depth_left')
      const d2 = n('depth_right')
      const top = Math.max(d1, d2)
      const leftDeeper = d1 >= d2
      const shallow = leftDeeper ? d2 : d1
      const rim: Handle = {
        id: leftDeeper ? 'depth_left' : 'depth_right',
        x: leftDeeper ? (shape.view[0] - half) / 2 : (half + shape.view[1]) / 2,
        y: top,
        axis: 'y',
        // Never below the other part, so the two handles keep their roles.
        value: (_x, y) => Math.max(y, shallow),
      }
      const floor: Handle = {
        id: leftDeeper ? 'depth_right' : 'depth_left',
        x: leftDeeper ? (xs + half) / 2 : (-half + xs) / 2,
        y: top - shallow,
        axis: 'y',
        value: (_x, y) => top - y,
      }
      return [
        rim,
        floor,
        { id: 'step_at', x: xs, y: top - (d1 + d2) / 2, axis: 'x', value: (x) => (x + half) / w },
        { id: 'width', x: half, y: top - d2 / 2, axis: 'x', value: (x) => 2 * Math.abs(x) },
      ]
    }
    case 'harmonic': {
      const k = n('k')
      const xh = 0.7 * shape.view[1]
      return [{ id: 'k', x: xh, y: 0.5 * k * xh * xh, axis: 'y', value: (_x, y) => (2 * y) / (xh * xh) }]
    }
    case 'v-shaped': {
      const F = n('slope')
      const xh = 0.7 * shape.view[1]
      return [{ id: 'slope', x: xh, y: F * xh, axis: 'y', value: (_x, y) => y / xh }]
    }
    case 'morse': {
      const D = n('depth')
      const a = n('a')
      return [
        { id: 'depth', x: 0.8 * shape.view[1], y: D * (1 - Math.exp(-a * 0.8 * shape.view[1])) ** 2, axis: 'y', value: (_x, y) => y / (1 - Math.exp(-a * 0.8 * shape.view[1])) ** 2 },
        { id: 'a', x: MORSE_HALF / a, y: D / 2, axis: 'x', value: (x) => MORSE_HALF / Math.max(x, 1e-6) },
      ]
    }
    case 'poschl-teller': {
      const lam = n('lam')
      const a = n('a')
      const V0 = (HBAR2_2M / m) * a * a * lam * (lam + 1)
      return [
        {
          id: 'lam',
          x: 0,
          y: -V0,
          axis: 'y',
          value: (_x, y) => (-1 + Math.sqrt(1 + (4 * Math.max(-y, 0) * m) / (HBAR2_2M * a * a))) / 2,
        },
        // Where the well is half as deep: x = acosh(sqrt 2) / a.
        { id: 'a', x: ACOSH_SQRT2 / a, y: -V0 / 2, axis: 'x', value: (x) => ACOSH_SQRT2 / Math.max(x, 1e-6) },
      ]
    }
    case 'double': {
      const w = n('width')
      const d = n('depth')
      const c = n('separation') / 2
      return [
        { id: 'depth', x: (shape.view[0] - c - w / 2) / 2, y: d, axis: 'y', value: (_x, y) => y },
        { id: 'width', x: c + w / 2, y: d / 2, axis: 'x', value: (x) => 2 * (x - c) },
        { id: 'separation', x: -c, y: 0, axis: 'x', value: (x) => -2 * x },
      ]
    }
    case 'several': {
      // Floors at F·x (0 eV at the center), rim at depth + F·x.
      const count = n('count')
      const w = n('width')
      const d = n('depth')
      const sp = n('spacing')
      const F = n('field')
      const last = ((count - 1) / 2) * sp
      const left = -last - w / 2
      const xd = left + 0.3 * (shape.view[0] - left)
      const out: Handle[] = [
        { id: 'depth', x: xd, y: d + F * xd, axis: 'y', value: (_x, y) => y - F * xd },
        { id: 'width', x: last + w / 2, y: d / 2 + F * (last + w / 2), axis: 'x', value: (x) => 2 * (x - last) },
      ]
      if (count > 1) {
        const share = (count - 1) / 2
        out.push({ id: 'spacing', x: -last, y: -F * last, axis: 'x', value: (x) => -x / share })
      }
      // At the far left of the rim, away from the level labels on the right.
      const xe = 0.92 * shape.view[0]
      out.push({ id: 'field', x: xe, y: d + F * xe, axis: 'y', value: (_x, y) => (y - d) / xe })
      return out
    }
    case 'hydrogen':
      // Nothing to change: hydrogen's levels come from their formulas.
      return []
    // The Moving particle tab's surroundings (0 eV is the travel level).
    case 'barrier': {
      const h = n('height')
      const w = n('width')
      return [
        { id: 'height', x: 0, y: h, axis: 'y', value: (_x, y) => y },
        { id: 'width', x: w / 2, y: h / 2, axis: 'x', value: (x) => 2 * Math.abs(x) },
      ]
    }
    case 'open-well': {
      const d = n('depth')
      const w = n('width')
      return [
        { id: 'depth', x: 0, y: -d, axis: 'y', value: (_x, y) => -y },
        { id: 'width', x: w / 2, y: -d / 2, axis: 'x', value: (x) => 2 * Math.abs(x) },
      ]
    }
    case 'step': {
      const h = n('height')
      return [{ id: 'height', x: 0.5 * shape.view[1], y: h, axis: 'y', value: (_x, y) => y }]
    }
    case 'two-barriers': {
      const h = n('height')
      const w = n('width')
      const g = n('gap')
      return [
        { id: 'height', x: -g / 2 - w / 2, y: h, axis: 'y', value: (_x, y) => y },
        { id: 'width', x: g / 2 + w, y: h / 2, axis: 'x', value: (x) => x - g / 2 },
        { id: 'gap', x: g / 2, y: h / 4, axis: 'x', value: (x) => 2 * Math.max(0, x) },
      ]
    }
    default:
      return []
  }
}
