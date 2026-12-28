# Wavefunctions: the solver

The calculation behind the wavefunction lab (see `docs/quantum-lab-plan.md`).
Given a potential V(x) in one dimension, it finds the energy levels Eₙ and
wavefunctions ψₙ(x) of a particle, and builds states from them that move in
time:

  Ψ(x, t) = Σₙ cₙ ψₙ(x) e^(−iEₙt/ħ)

The solver is Python (NumPy only). It runs in the visitor's browser through
Pyodide and the site's Python runner (`web/src/runners/python/`). The sum
above is computed for every animation frame by `src/animate.ts`, in
TypeScript, because it must run 60 times a second.

There is no `sim.json` yet: the lab's page comes in step 2 of the plan. Until
then a plain test page shows the solver at `#/test/wavefunctions` (not
linked from anywhere).

## Units

| Quantity | Unit |
|---|---|
| Energy | eV |
| Position | nm |
| Time | fs |
| Mass | electron masses |

Constants (`src/units.py`): ħ²/2mₑ = 0.0380998212 eV nm², ħ = 0.6582119569 eV fs,
e²/4πε₀ = 1.43996 eV nm.

## Method

**Box states.** The potential is placed in a region [a, b] with hard walls
at both ends. Inside, every wavefunction is a sum of the box's own states

  φₙ(x) = √(2/L) sin(nπ(x − a)/L),  n = 1 … N,  L = b − a.

The Schrödinger equation becomes an N × N matrix H, whose eigenvalues are the
energies and whose eigenvectors are the amounts of each φₙ in each level
(`numpy.linalg.eigh`).

- Kinetic energy is exact: (ħ²/2m)(nπ/L)² on the diagonal.
- Potential energy: Hₘₙ = ∫ φₘ V φₙ dx, by the midpoint rule on 6N equal
  cells (about 6 sample points per box state; this is exact when V is
  constant). In a cell where V jumps (a well's edge), V is averaged over 64
  points in that cell; elsewhere the cell's middle value is used.
- Because 2 sin(mθ) sin(nθ) = cos((m−n)θ) − cos((m+n)θ), the whole matrix
  needs only 2N + 1 cosine sums of V, which one FFT gives. The same is done
  for drawing the levels on the grid (a sine sum per level). The numbers are
  the same as multiplying out the sampled box states (a test checks this);
  in the browser it is about four times faster.
- **Quick** uses N = 100 (while a slider is dragged), **accurate** N = 200
  (when it is let go).

**The region.** For the infinite well the walls are the well itself. For
every other potential the region is wider than the potential's interesting
part, so the walls have no effect on the bound levels: for example the finite
well gets max(1.5 nm, its width) on each side. Barriers, steps and empty
space get extra room the size of the view on each side, so a moving packet
has room beyond the visible graph.

**Results** (`solve`): the energies; ψ normalized on an even grid that
covers the view and the region, with the region's ends on grid points (ψ = 0
outside the region); V on the same grid; which levels are truly bound; and
which are resolved.

- **Bound**: below the potential's limit (where it levels off, e.g. 0 for a
  finite well, D for Morse; for a potential that keeps rising, V at the
  region's ends) and, unless the walls are real, less than 10⁻⁶ of the
  probability in the outer 1% of the region. For hydrogen only the outer end
  counts, since r = 0 is physical. Levels are counted from the lowest and
  stop at the first that is not bound.
- **Resolved**: kinetic energy below (ħ²/2m)(N π / 2L)², i.e. a wavenumber
  at most half the highest box state's. A packet that needs higher levels is
  reported as partly unresolved. On a 5 eV packet meeting a sharp barrier,
  "almost nothing unresolved" coincides with a chance of passing within
  0.003 of exact (tested).
- **Signs**: each level's first sizeable lobe from the left is positive, so a
  level does not flip sign while a slider moves.

## Potentials

| Kind | Settings (unit, range) |
|---|---|
| `infinite` | width (nm, 0.1–10) |
| `finite` | width (0.1–10), depth (eV, 0.1–50) |
| `stepped` | width (0.2–10), depth_left, depth_right (0–50), step_at (share of width, 0.1–0.9) |
| `harmonic` | k (eV/nm², 0.5–100): V = ½kx² |
| `v-shaped` | slope (eV/nm, 0.5–100): V = slope·\|x\| |
| `morse` | depth D (eV, 0.5–20), a (1/nm, 0.5–10): V = D(1 − e^(−ax))² |
| `poschl-teller` | λ (0.5–20), a (1/nm): V = −(ħ²a²/2m) λ(λ+1) / cosh²(ax) |
| `double` | width of each (0.1–5), depth, separation of centers (≥ width) |
| `several` | count (1–8), width, depth, spacing, field (eV/nm, −10 to 10, a constant slope) |
| `hydrogen` | ℓ (0–3), radius (nm, 1–20, default 3): the radial equation for u = rR, V = −e²/4πε₀r + ħ²ℓ(ℓ+1)/2mr² |
| `barrier`, `step`, `two-barriers`, `empty` | height (eV, −30 to 30), widths, gap; view (half-width, 2–40 nm) |
| `drawn` | points [x, V]: 2–5,000, x in order, total width 0.1–40 nm, \|V\| ≤ 100 eV; a repeated x is a vertical jump |

Every kind also takes `mass` (electron masses, 0.1–10). Values outside the
ranges are refused with a plain message naming the setting and its range.

## States (`src/states.py`)

Each state is a list of amounts cₙ over the levels of one solve, with Σ|cₙ|² = 1.
Each also reports **unrepresented**: the share of the wanted state that the
levels could not hold, and **unresolved**: the share in levels that are not
resolved.

- **Mix of levels** (`mix`): chosen bound levels with amounts and phases. A
  level that no longer exists (the well became shallower) is dropped, the
  rest are renormalized, and `dropped` says which.
- **Moving packet** (`packet`): a Gaussian centered at x with width σ (the
  standard deviation of |Ψ|², 0.02–10 nm), a central kinetic energy
  ħ²k₀²/2m and a direction.
- **Two packets** (`two_packets`): two of them with relative amount and phase.
- **Keep Ψ** (`carry`): the state at time t, carried into a changed potential
  exactly (through the old box states). With the potential unchanged it
  changes nothing.
- **Collapse** (`collapse`): after a position measurement, a narrow packet
  of fixed width 0.1 nm at the result, at rest.

Also: average position and energy, probability between two positions, and
seeded position measurements (`measure`, NumPy's `default_rng`: the same
seed gives the same results).

## Animation (`src/animate.ts`)

`superpose(levels, cRe, cIm, t, outRe, outIm)` writes Re Ψ and Im Ψ at time t
into typed arrays; `density` gives |Ψ|². Levels with no amount are skipped.
It is exact in time (no time steps), so probability stays 1 at any t. It
imports nothing.

## Accuracy (tested)

Expected values come from formulas or from root-finding of exact equations
(`tests/exact.py`), never copied from a table.

| Case | Accurate (200 states) |
|---|---|
| Infinite well, 1 nm | within 10⁻⁴ eV |
| Finite well 1 nm, 10 eV | within 5 × 10⁻⁴ eV (6 bound; the 6th, 9.7693 eV from the bottom, is not in the plan's table but matches the formula) |
| Harmonic k = 8 | within 2 × 10⁻⁴ eV |
| V-shaped 10 eV/nm | within 5 × 10⁻⁴ eV (Airy zeros) |
| Morse D = 5, a = 4 | within 5 × 10⁻⁴ eV, exactly 3 bound |
| Pöschl–Teller λ = 6, a = 2.5 | within 5 × 10⁻⁴ eV (a 6th level at −0.2381 eV is also bound, as the formula says) |
| Hydrogen ℓ = 0 | ground state within 0.025 eV, the next three within 0.005 eV |
| Hydrogen ℓ = 1 | within 0.002 eV |
| Double well (1 nm, 10 eV, 1.2 nm apart) | ground-state split 0.0053 eV, shrinking as the wells move apart |
| Eight wells | a band of 8 levels from 1.303 to 1.411 eV above the bottom, the next at about 4.92 |

Also tested: normalized and orthogonal within 10⁻¹⁰; level n has n − 1
nodes; quick within 0.01 eV of accurate for the finite and double wells;
500 random drawn potentials give finite, ordered energies; a single level
keeps |Ψ|² still and ψ₁ + ψ₂ repeats after h/(E₂ − E₁); probability stays 1
within 10⁻¹⁰ up to 10⁷ fs; a 5 eV packet (σ 1.2 nm) passes a 6 eV × 0.2 nm
barrier with chance 0.276 ± 0.003; 100,000 seeded measurements agree with
|Ψ|² (chi-squared).

## Limits

- **Eight wells, quick**: the lowest band is within 0.01 eV of accurate, but
  higher levels are off by up to 0.034 eV with 100 states. Quick is only for
  dragging; accurate follows when the slider is let go.
- **Packets need enough box states for their region.** The highest box
  state's wavenumber is Nπ/L, so the number needed grows with the region's
  length L, which for open potentials is three times the view's width. A
  5 eV electron (11.5 /nm) needs about 200 states over 24 nm, but cannot be
  held at all by 200 states over 60 nm (a ±10 nm view). The state reports
  both cases (`unrepresented`, `unresolved`). The moving-particle tab
  (step 4) has to choose N from the packet's energy and the region's size.
- **Hydrogen** uses a region of 3 nm by default: wider regions spread the
  200 box states too thinly near r = 0 for the ground state (at 4 nm its
  error is 0.055 eV). Only levels that fit inside the region are bound.
- **Tilted wells** (several wells with a field): each level sits mostly in
  one well, and its tails in the others are about 10⁻⁵ of its peak, so its
  nodes there cannot be counted reliably. The energies are still right.
- **Nearly equal levels** (wells far apart) may swap order or mix while a
  setting changes, because their splitting is smaller than the solve's own
  error.
- One dimension only, no spin, no time-dependent potentials.

## Running the tests

From the repository root, with Python 3.14 and the packages in
`physics/requirements-test.txt` (see `docs/running.md`):

```sh
python -m pytest physics/quantum_mechanics/wavefunctions
```

The TypeScript animation test, and the same solve through real Pyodide, run
with the site's tests (`npm test` in `web/`).
