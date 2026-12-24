/**
 * Damped 2D wave equation on a rectangular grid:
 *
 *   u_tt = c² (u_xx + u_yy) − γ u_t
 *
 * Second-order central differences in space and time (leapfrog). With grid
 * spacing h and time step Δt, the update for an interior node is
 *
 *   u⁺ = (2u − (1 − γΔt/2) u⁻ + C² ∇²_h u) / (1 + γΔt/2),   C = cΔt/h
 *
 * where ∇²_h is the five-point Laplacian times h². The scheme is stable for
 * C ≤ 1/√2 (the 2D CFL limit); this class refuses anything larger.
 *
 * Pure calculation: no DOM, no drawing, no timers.
 */

export type EdgeMode = 'fixed' | 'absorbing'

export interface WaveOptions {
  /** Number of nodes along x, including both edges. At least 3. */
  nx: number
  /** Number of nodes along y, including both edges. At least 3. */
  ny: number
  /** Grid spacing, same in x and y (length units). */
  h: number
  /** Fixed time step (seconds). */
  dt: number
  /** Wave speed (length units per second). */
  c: number
  /** Damping rate γ (1/s). */
  gamma: number
  /**
   * `fixed`: u = 0 on every edge node (a clamped membrane).
   * `absorbing`: second-order Mur condition, so waves mostly leave the grid
   * instead of bouncing back.
   */
  edges: EdgeMode
}

/** Largest Courant number cΔt/h for which the 2D scheme is stable. */
export const MAX_COURANT = 1 / Math.SQRT2

/** Fastest wave speed that is stable for this grid spacing and time step. */
export function maxStableSpeed(h: number, dt: number): number {
  return (MAX_COURANT * h) / dt
}

function assertFinitePositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite number above 0, got ${value}`)
  }
}

export class WaveModel {
  readonly nx: number
  readonly ny: number
  readonly h: number
  readonly dt: number
  readonly edges: EdgeMode

  /** Simulated time in seconds since the last reset. */
  time = 0

  private _c = 0
  private _gamma = 0
  private prev: Float32Array
  private curr: Float32Array
  private next: Float32Array

  constructor(options: WaveOptions) {
    const { nx, ny, h, dt, edges } = options
    if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 3 || ny < 3) {
      throw new RangeError(`grid must be at least 3×3 whole nodes, got ${nx}×${ny}`)
    }
    assertFinitePositive('h', h)
    assertFinitePositive('dt', dt)
    this.nx = nx
    this.ny = ny
    this.h = h
    this.dt = dt
    this.edges = edges
    const n = nx * ny
    this.prev = new Float32Array(n)
    this.curr = new Float32Array(n)
    this.next = new Float32Array(n)
    this.setParams(options.c, options.gamma)
  }

  get c(): number {
    return this._c
  }

  get gamma(): number {
    return this._gamma
  }

  /** Largest wave speed this grid accepts. */
  get maxSpeed(): number {
    return maxStableSpeed(this.h, this.dt)
  }

  /** Physical size of the grid, edge node to edge node. */
  get width(): number {
    return (this.nx - 1) * this.h
  }

  get height(): number {
    return (this.ny - 1) * this.h
  }

  /**
   * Change wave speed and damping. Throws RangeError for values that would
   * make the scheme unstable or meaningless; the model is left unchanged.
   */
  setParams(c: number, gamma: number): void {
    if (!Number.isFinite(c) || c < 0) {
      throw new RangeError(`wave speed must be a finite number ≥ 0, got ${c}`)
    }
    if (!Number.isFinite(gamma) || gamma < 0) {
      throw new RangeError(`damping must be a finite number ≥ 0, got ${gamma}`)
    }
    const courant = (c * this.dt) / this.h
    // A tiny allowance so the exact limit itself is accepted despite rounding.
    if (courant > MAX_COURANT * (1 + 1e-12)) {
      throw new RangeError(
        `unstable: c·Δt/h = ${courant.toFixed(4)} exceeds 1/√2 ≈ ${MAX_COURANT.toFixed(4)}; ` +
          `the fastest stable speed here is ${this.maxSpeed.toPrecision(4)}`,
      )
    }
    this._c = c
    this._gamma = gamma
  }

  /** Current displacement, row-major: index = j·nx + i. Do not modify. */
  get field(): Float32Array {
    return this.curr
  }

  /** Zero the field and the clock. */
  reset(): void {
    this.prev.fill(0)
    this.curr.fill(0)
    this.next.fill(0)
    this.time = 0
  }

  /**
   * Set the state from a function of position and time, evaluated at t = 0
   * (current) and t = −Δt (previous). Used for tests with exact solutions.
   */
  setFromFunction(f: (x: number, y: number, t: number) => number): void {
    const { nx, ny, h, dt } = this
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        this.curr[k] = f(i * h, j * h, 0)
        this.prev[k] = f(i * h, j * h, -dt)
      }
    }
    if (this.edges === 'fixed') {
      this.clampEdges(this.curr)
      this.clampEdges(this.prev)
    }
    this.time = 0
  }

  /**
   * Add a smooth Gaussian bump of the given height centred at (x, y), in
   * length units. It is added to both the current and the previous state, so
   * it is a pure displacement with no velocity kick: the surface is lifted and
   * released, which keeps the result smooth.
   */
  disturb(x: number, y: number, amplitude: number, radius: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(amplitude)) return
    if (!(radius > 0) || !Number.isFinite(radius)) return
    const { nx, ny, h } = this
    const reach = 3 * radius
    const i0 = Math.max(1, Math.floor((x - reach) / h))
    const i1 = Math.min(nx - 2, Math.ceil((x + reach) / h))
    const j0 = Math.max(1, Math.floor((y - reach) / h))
    const j1 = Math.min(ny - 2, Math.ceil((y + reach) / h))
    const inv = 1 / (2 * radius * radius)
    for (let j = j0; j <= j1; j++) {
      const dy = j * h - y
      for (let i = i0; i <= i1; i++) {
        const dx = i * h - x
        const bump = amplitude * Math.exp(-(dx * dx + dy * dy) * inv)
        const k = j * nx + i
        this.curr[k] += bump
        this.prev[k] += bump
      }
    }
  }

  /** Advance by `steps` fixed time steps. */
  step(steps = 1): void {
    const { nx, ny, dt } = this
    const courant = (this._c * dt) / this.h
    const c2 = courant * courant
    const half = 0.5 * this._gamma * dt
    const a = 1 - half
    const invB = 1 / (1 + half)

    for (let s = 0; s < steps; s++) {
      const u = this.curr
      const um = this.prev
      const up = this.next

      for (let j = 1; j < ny - 1; j++) {
        const row = j * nx
        for (let i = 1; i < nx - 1; i++) {
          const k = row + i
          const uk = u[k]
          const lap = u[k + 1] + u[k - 1] + u[k + nx] + u[k - nx] - 4 * uk
          up[k] = (2 * uk - a * um[k] + c2 * lap) * invB
        }
      }

      if (this.edges === 'fixed') {
        this.clampEdges(up)
      } else {
        this.applyMur(up, u, um, courant)
      }

      // Rotate buffers: prev ← curr ← next ← old prev (overwritten next step)
      this.prev = u
      this.curr = up
      this.next = um
      this.time += dt
    }
  }

  private clampEdges(buf: Float32Array): void {
    const { nx, ny } = this
    for (let i = 0; i < nx; i++) {
      buf[i] = 0
      buf[(ny - 1) * nx + i] = 0
    }
    for (let j = 0; j < ny; j++) {
      buf[j * nx] = 0
      buf[j * nx + nx - 1] = 0
    }
  }

  /**
   * Second-order absorbing edges (Mur 1981, the discrete Engquist–Majda
   * condition; Taflove & Hagness, "Computational Electrodynamics", eq. 7.27).
   * For the left edge, with b the edge node, n the node just inside it, and
   * C = cΔt/h:
   *
   *   b⁺ = −n⁻ + (C−1)/(C+1)·(n⁺ + b⁻) + 2/(C+1)·(b + n)
   *        + C²/(2(C+1))·(δ²b + δ²n)
   *
   * where δ² is the second difference along the edge. It absorbs waves at
   * every angle far better than the first-order version, which reflected
   * about 17% at 45°. The four corners, where it does not apply, use the
   * first-order condition along the diagonal. Damping is ignored at the edge
   * itself, a small error for the gentle damping used on the home page.
   */
  private applyMur(up: Float32Array, u: Float32Array, um: Float32Array, courant: number): void {
    const { nx, ny } = this
    const k1 = (courant - 1) / (courant + 1)
    const k2 = 2 / (courant + 1)
    const k3 = (courant * courant) / (2 * (courant + 1))
    const last = (ny - 1) * nx

    // edge node b, inner neighbour n, step s along the edge
    const edge = (b: number, n: number, s: number) => {
      up[b] =
        -um[n] +
        k1 * (up[n] + um[b]) +
        k2 * (u[b] + u[n]) +
        k3 * (u[b + s] - 2 * u[b] + u[b - s] + u[n + s] - 2 * u[n] + u[n - s])
    }
    for (let i = 1; i < nx - 1; i++) {
      edge(i, i + nx, 1) // bottom
      edge(last + i, last + i - nx, 1) // top
    }
    for (let j = 1; j < ny - 1; j++) {
      const row = j * nx
      edge(row, row + 1, nx) // left
      edge(row + nx - 1, row + nx - 2, nx) // right
    }

    // Corners: first-order condition along the diagonal (distance h√2).
    const kd = (courant - Math.SQRT2) / (courant + Math.SQRT2)
    const corner = (b: number, n: number) => {
      up[b] = u[n] + kd * (up[n] - u[b])
    }
    corner(0, nx + 1)
    corner(nx - 1, 2 * nx - 2)
    corner(last, last - nx + 1)
    corner(last + nx - 1, last - 2)
  }
}
