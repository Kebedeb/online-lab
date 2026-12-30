/**
 * The same potentials as potentials.py, in TypeScript, so the lab can draw a
 * changed potential at once, before the solver has answered (and while it
 * is still loading). The solver stays the only source of energies and
 * wavefunctions. tests/potentials.test.ts checks this file against values
 * written by the Python code. Imports nothing from the website.
 *
 * Units: eV, nm, electron masses.
 */
import settingsTable from './settings.json'

export const HBAR2_2M = 0.0380998212 // eV nm², for one electron mass
export const COULOMB = 1.43996 // e²/4πε₀ in eV nm

export interface SettingSpec {
  id: string
  label: string
  unit: string
  min: number
  max: number
  default: number
  step: number
  integer?: boolean
}

export interface KindSpec {
  kind: string
  name: string
  settings: SettingSpec[]
}

export const KINDS = settingsTable.kinds as KindSpec[]
export const MASS = settingsTable.mass as SettingSpec
/** The Moving particle tab's surroundings (0 eV is the level the particle travels at), and its particle's settings. */
export const MOVING_KINDS = settingsTable.moving.kinds as KindSpec[]
export const PARTICLE = settingsTable.moving.particle as SettingSpec[]
/** Half-width of the Moving particle tab's graph (nm), and the hidden room on each side (as in potentials.py's ROOM). */
export const MOVING_VIEW = 6
export const ROOM = 1

/** The settings of one potential: its kind, mass, and named values. */
export interface Settings {
  kind: string
  mass: number
  [name: string]: number | string | number[][]
}

export interface Shape {
  kind: string
  V: (x: number) => number
  /** Where the solver works; its ends are hard walls. */
  region: [number, number]
  /** What the graph shows. */
  view: [number, number]
  jumps: number[]
  /** The energy where the potential levels off; null when it keeps rising, Infinity between real walls. */
  limit: number | null
  /** True when the region's ends are part of the physics (infinite well, drawn). */
  walls: boolean
  /** Hydrogen: position is the distance from the nucleus. */
  radial: boolean
}

export function kindSpec(kind: string): KindSpec {
  const spec = KINDS.find((k) => k.kind === kind) ?? MOVING_KINDS.find((k) => k.kind === kind)
  if (!spec) throw new Error(`Unknown potential ${kind}.`)
  return spec
}

/** The opening values of a kind. */
export function defaultSettings(kind: string, mass = MASS.default): Settings {
  const out: Settings = { kind, mass }
  for (const s of kindSpec(kind).settings) out[s.id] = s.default
  return out
}

/** A setting's value, or its default when it is missing (as in potentials.py). */
function num(s: Settings, id: string): number {
  if (s[id] !== undefined) return Number(s[id])
  const spec = kindSpec(String(s.kind)).settings.find((x) => x.id === id)
  if (!spec) throw new Error(`${String(s.kind)} has no setting ${id}.`)
  return spec.default
}
const box = (x: number, lo: number, hi: number) => (x >= lo && x < hi ? 1 : 0)
/** Room between a well and the walls: as potentials.py's _margin (the guarantee is explained there). */
const wellMargin = (w: number, m: number) => Math.max(w, 1.5 / Math.sqrt(m))

function wells(centers: number[], w: number, d: number) {
  const half = w / 2
  const jumps = centers.flatMap((c) => [c - half, c + half])
  const V = (x: number) => {
    // Floors at 0 eV, the surroundings at d.
    let v = d
    for (const c of centers) v -= d * box(x, c - half, c + half)
    return v
  }
  return { V, jumps }
}

/** Open surroundings, as potentials.py's _open: the region is the view with ROOM view-widths more on each side. */
function open(kind: string, V: (x: number) => number, jumps: number[], half = MOVING_VIEW): Shape {
  const pad = ROOM * 2 * half
  return { kind, V, region: [-half - pad, half + pad], view: [-half, half], jumps, limit: null, walls: false, radial: false }
}

/** The potential for these settings. Assumes the settings are within their ranges. */
export function shape(s: Settings): Shape {
  const m = s.mass === undefined ? MASS.default : Number(s.mass)
  const half = s.view === undefined ? MOVING_VIEW : Number(s.view)
  switch (s.kind) {
    case 'empty':
      return open('empty', () => 0, [], half)
    case 'barrier': {
      const h = num(s, 'height')
      const w = num(s, 'width')
      return open('barrier', (x) => h * box(x, -w / 2, w / 2), [-w / 2, w / 2], half)
    }
    case 'open-well': {
      const d = num(s, 'depth')
      const w = num(s, 'width')
      return open('open-well', (x) => (box(x, -w / 2, w / 2) ? -d : 0), [-w / 2, w / 2], half)
    }
    case 'step': {
      const h = num(s, 'height')
      return open('step', (x) => (x >= 0 ? h : 0), [0], half)
    }
    case 'two-barriers': {
      const h = num(s, 'height')
      const w = num(s, 'width')
      const g = num(s, 'gap')
      const [l1, r1, l2, r2] = [-g / 2 - w, -g / 2, g / 2, g / 2 + w]
      return open('two-barriers', (x) => h * (box(x, l1, r1) + box(x, l2, r2)), [l1, r1, l2, r2], half)
    }
    case 'infinite': {
      const w = num(s, 'width')
      const half = w / 2
      const pad = 0.2 * w
      return { kind: s.kind, V: () => 0, region: [-half, half], view: [-half - pad, half + pad], jumps: [], limit: Infinity, walls: true, radial: false }
    }
    case 'finite': {
      const w = num(s, 'width')
      const d = num(s, 'depth')
      const half = w / 2
      const margin = wellMargin(w, m)
      return {
        kind: s.kind,
        V: (x) => d - d * box(x, -half, half),
        region: [-half - margin, half + margin],
        view: [-half - 0.6 * margin, half + 0.6 * margin],
        jumps: [-half, half],
        limit: d,
        walls: false,
        radial: false,
      }
    }
    case 'stepped': {
      const w = num(s, 'width')
      const d1 = num(s, 'depth_left')
      const d2 = num(s, 'depth_right')
      const half = w / 2
      const xs = -half + num(s, 'step_at') * w
      const margin = wellMargin(w, m)
      // Measured from the deeper part's floor.
      const top = Math.max(d1, d2)
      return {
        kind: s.kind,
        V: (x) => top - d1 * box(x, -half, xs) - d2 * box(x, xs, half),
        region: [-half - margin, half + margin],
        view: [-half - 0.6 * margin, half + 0.6 * margin],
        jumps: [-half, xs, half],
        limit: top,
        walls: false,
        radial: false,
      }
    }
    case 'harmonic': {
      const k = num(s, 'k')
      const hw = Math.sqrt(((2 * HBAR2_2M) / m) * k)
      const h = 1.15 * Math.sqrt((2 * 25 * hw) / k)
      return { kind: s.kind, V: (x) => 0.5 * k * x * x, region: [-h, h], view: [-h / 1.15, h / 1.15], jumps: [], limit: null, walls: false, radial: false }
    }
    case 'v-shaped': {
      const F = num(s, 'slope')
      const scale = Math.cbrt((HBAR2_2M / m) * F * F)
      const top = scale * (1.5 * Math.PI * 25) ** (2 / 3)
      const h = (1.15 * top) / F
      return { kind: s.kind, V: (x) => F * Math.abs(x), region: [-h, h], view: [-h / 1.15, h / 1.15], jumps: [], limit: null, walls: false, radial: false }
    }
    case 'morse': {
      const D = num(s, 'depth')
      const a = num(s, 'a')
      const left = -Math.log(1 + Math.sqrt(40)) / a
      const right = Math.max(30 / a, 6)
      return {
        kind: s.kind,
        V: (x) => D * (1 - Math.exp(-a * x)) ** 2,
        region: [left, right],
        view: [left, Math.min(right, 6 / a)],
        jumps: [],
        limit: D,
        walls: false,
        radial: false,
      }
    }
    case 'poschl-teller': {
      const lam = num(s, 'lam')
      const a = num(s, 'a')
      const V0 = (HBAR2_2M / m) * a * a * lam * (lam + 1)
      const h = Math.max(10 / a, 2)
      const v = Math.min(h, 4 / a)
      return { kind: s.kind, V: (x) => -V0 / Math.cosh(a * x) ** 2, region: [-h, h], view: [-v, v], jumps: [], limit: 0, walls: false, radial: false }
    }
    case 'double': {
      const w = num(s, 'width')
      const sep = num(s, 'separation')
      const d = num(s, 'depth')
      const { V, jumps } = wells([-sep / 2, sep / 2], w, d)
      const edge = sep / 2 + w / 2
      const margin = wellMargin(w, m)
      return { kind: s.kind, V, region: [-edge - margin, edge + margin], view: [-edge - 0.6 * margin, edge + 0.6 * margin], jumps, limit: d, walls: false, radial: false }
    }
    case 'several': {
      const n = num(s, 'count')
      const w = num(s, 'width')
      const sp = num(s, 'spacing')
      const F = num(s, 'field')
      const centers = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * sp)
      const d = num(s, 'depth')
      const { V: Vw, jumps } = wells(centers, w, d)
      const edge = centers[n - 1] + w / 2
      const margin = wellMargin(w, m)
      const region: [number, number] = [-edge - margin, edge + margin]
      // The floor at the center (x = 0) is 0 eV.
      const limit = F === 0 ? d : d + Math.min(F * region[0], F * region[1])
      return { kind: s.kind, V: (x) => Vw(x) + F * x, region, view: [-edge - 0.6 * margin, edge + 0.6 * margin], jumps, limit, walls: false, radial: false }
    }
    case 'hydrogen': {
      const l = num(s, 'l')
      const R = num(s, 'radius')
      const c = (HBAR2_2M / m) * l * (l + 1)
      return {
        kind: s.kind,
        V: (r) => (r > 0 ? -COULOMB / r + c / (r * r) : -Infinity),
        region: [0, R],
        view: [0, R],
        jumps: [],
        limit: 0,
        walls: false,
        radial: true,
      }
    }
    case 'drawn': {
      const pts = s.points as number[][]
      const xs = pts.map((p) => p[0])
      const vs = pts.map((p) => p[1])
      const V = (q: number) => {
        // Straight lines between points, like numpy.interp.
        if (q <= xs[0]) return vs[0]
        if (q >= xs[xs.length - 1]) return vs[vs.length - 1]
        let lo = 0
        let hi = xs.length - 1
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1
          if (xs[mid] <= q) lo = mid
          else hi = mid
        }
        const span = xs[hi] - xs[lo]
        return span > 0 ? vs[lo] + ((vs[hi] - vs[lo]) * (q - xs[lo])) / span : vs[hi]
      }
      const region: [number, number] = [xs[0], xs[xs.length - 1]]
      const jumps = xs.filter((x, i) => i < xs.length - 1 && xs[i + 1] - x <= 1e-9 && vs[i] !== vs[i + 1])
      // Open: no walls; beyond each end the potential goes on at the height the drawing ends with.
      if (s.open) return open('drawn', V, jumps, half)
      return { kind: s.kind, V, region, view: region, jumps, limit: Infinity, walls: true, radial: false }
    }
    default:
      throw new Error(`Unknown potential ${s.kind}.`)
  }
}

/** Keeps each value within its range, whole where it must be, and wells apart. */
export function clampSettings(s: Settings): Settings {
  const out: Settings = { ...s, mass: Math.min(MASS.max, Math.max(MASS.min, Number(s.mass))) }
  if (s.kind === 'drawn') return out
  for (const spec of kindSpec(s.kind).settings) {
    let v = Number(s[spec.id])
    if (!Number.isFinite(v)) v = spec.default
    v = Math.min(spec.max, Math.max(spec.min, v))
    if (spec.integer) v = Math.round(v)
    out[spec.id] = v
  }
  // Wells may touch but never overlap.
  if (out.kind === 'double') out.separation = Math.max(Number(out.separation), Number(out.width))
  if (out.kind === 'several' && Number(out.count) > 1) out.spacing = Math.max(Number(out.spacing), Number(out.width))
  // The stepped well needs one part at least 0.1 eV deep.
  if (out.kind === 'stepped' && Math.max(Number(out.depth_left), Number(out.depth_right)) < 0.1) out.depth_left = 0.1
  return out
}
