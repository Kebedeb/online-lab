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

The lab's page is `web/src/views/physics/quantum_mechanics/wavefunctions/`,
with three tabs: "Bound states" (step 2 of the plan) and "Superposition"
(step 3), in `StatesLab.tsx`, and "Moving particle" (step 4), in
`MovingLab.tsx`. All three can measure the particle's position.
`web/.../wavefunctions/solver.node.test.ts` runs the solver through Pyodide
and compares it with ordinary Python (`tests/reference.json`).
`src/potentials.ts` is a TypeScript copy of the potentials, so the page can
draw them before Python has loaded, and `src/drawing.ts` holds the rules for
drawing a potential by hand (below). `src/hydrogen.ts` holds hydrogen's exact
levels and `src/mix.ts` the arithmetic of mixes and measurements, both in
TypeScript because they need no solve.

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
- **Quick** uses N = 100 (while a handle is dragged), **accurate** N = 200
  (when it is let go). Wells that need more box states to hold all their
  levels get more (`states_for`), up to 200 quick and 400 accurate: a level
  near the rim has wavenumber about k = √(2m·depth)/ħ, and needs
  N ≥ 1.05 · kL / (π/2). A solve that hits the cap says so (`complete` is
  false), and the page tells the visitor that some levels near the rim are
  not shown.

**The region.** For the infinite well the walls are the well itself. For
every other potential the region is wider than the potential's interesting
part, so the walls have no effect on the bound levels: for example the finite
well gets max(width, 1.5 nm/√m) on each side, m in electron masses
(`_margin`; the same for stepped, double and several wells). A level just
below the rim reaches far out of the well, and a lighter particle reaches
further, so the room grows as 1/√m. Barriers, steps and empty
space get extra room the size of the view on each side, so a moving packet
has room beyond the visible graph.

**Results** (`solve`): the energies; ψ normalized on an even grid that
covers the view and the region, with the region's ends on grid points (ψ = 0
outside the region); V on the same grid; which levels are truly bound; and
which are resolved.

- **Bound**: below the potential's limit (where it levels off, e.g. 0 for a
  finite well, D for Morse; for a potential that keeps rising, V at the
  region's ends). For potentials whose limit is a continuum edge (finite,
  stepped, Morse, Pöschl–Teller, double wells, and several wells without a
  field: `Potential.threshold`), that is the whole rule. The box's walls only
  raise energies (min-max principle), so any level found below the limit
  really is a bound level of the open potential. For the others, a level
  must also have less than 10⁻⁶ of its probability in the outer 1% of the
  region (for hydrogen only the outer end counts, since r = 0 is physical).
  Levels are counted from the lowest and stop at the first that is not bound.

  *Why the split.* The edge test used to apply to every potential, and it
  dropped real levels close to the rim: in a 0.6 nm, 10 eV finite well the
  4th level (9.8672 eV above the bottom, 0.133 eV below the rim) has
  1.5 × 10⁻⁶ of its probability near the walls, so it was thrown away. It is
  not a numerical artefact; the level's tail is simply long.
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
| `several` | count (1–8), width, depth, spacing, field (eV/nm, −10 to 10, a constant slope about the center) |
| `hydrogen` | ℓ (0–3), radius (nm, 1–20, default 3): the radial equation for u = rR, V = −e²/4πε₀r + ħ²ℓ(ℓ+1)/2mr² |
| `barrier`, `step`, `two-barriers`, `empty` | height (eV, −30 to 30), widths, gap; view (half-width, 2–40 nm) |
| `open-well` | depth (eV, 0–30), width (nm, 0.01–5): V = −depth inside, 0 outside (the Moving particle tab's Well) |
| `drawn` | points [x, V]: 2–5,000, x in order, total width 0.1–40 nm, \|V\| ≤ 100 eV; a repeated x is a vertical jump. With `open`: no walls, the potential goes on at the end heights beyond the drawing, inside a view of half-width `view` |

**Where 0 eV is.** The finite, stepped, double and several wells measure
energy from the bottom of the well: the floor is 0 eV and the surroundings
(the rim) are at +depth, so a level's energy is its height above the floor.
For a stepped well the deeper part's floor is 0 and the rim is at the larger
depth. With an electric field the wells tilt about the center: the floor
line through x = 0 is at 0 eV, so V = F·x along the floors and depth + F·x
outside. Hydrogen, Morse and Pöschl–Teller keep their usual zero (hydrogen
and Pöschl–Teller at 0 far away, Morse at its minimum). Moving the zero adds
the same constant to every energy and to the limit: level spacings,
wavefunctions and the number of levels are unchanged (`tests/test_zero.py`
checks this against the old zero, to 10⁻⁹ eV and 10⁻⁸ in ψ).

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
| Finite well 1 nm, 10 eV | within 5 × 10⁻⁴ eV (6 bound; the 6th, 9.7693 eV, is not in the plan's table but matches the formula) |
| Harmonic k = 8 | within 2 × 10⁻⁴ eV |
| V-shaped 10 eV/nm | within 5 × 10⁻⁴ eV (Airy zeros) |
| Morse D = 5, a = 4 | within 5 × 10⁻⁴ eV, exactly 3 bound |
| Pöschl–Teller λ = 6, a = 2.5 | within 5 × 10⁻⁴ eV (a 6th level at −0.2381 eV is also bound, as the formula says) |
| Hydrogen ℓ = 0 | ground state within 0.025 eV, the next three within 0.005 eV |
| Hydrogen ℓ = 1 | within 0.002 eV |
| Double well (1 nm, 10 eV, 1.2 nm apart) | ground-state split 0.0053 eV, shrinking as the wells move apart |
| Eight wells | a band of 8 levels from 1.303 to 1.411 eV, the next at about 4.92 |

Also tested: normalized and orthogonal within 10⁻¹⁰; level n has n − 1
nodes; quick within 0.01 eV of accurate for the finite and double wells;
500 random drawn potentials give finite, ordered energies; a single level
keeps |Ψ|² still and ψ₁ + ψ₂ repeats after h/(E₂ − E₁); probability stays 1
within 10⁻¹⁰ up to 10⁷ fs; a 5 eV packet (σ 1.2 nm) passes a 6 eV × 0.2 nm
barrier with chance 0.276 ± 0.003; 100,000 seeded measurements agree with
|Ψ|² (chi-squared).

## Levels near the rim (tested)

`tests/test_known_answers.py` compares the number of bound levels with the
exact count for a finite well, ⌈w·√(2m·depth)/(πħ)⌉, over 87 wells (80
random widths, depths and masses, plus corner cases), quick and accurate:

- never more levels than exact;
- every level more than **0.015 eV** below the rim is found, at any mass
  (measured: levels 0.0119 eV below the rim can be lost, levels 0.0143 eV
  below are always found). A level closer to the rim than that may be
  missing, and at most one;
- a level within about 0.075/m eV of the rim has an energy error up to about
  0.005 eV; further down the error is below 0.003 eV;
- the largest errors are in narrow, deep wells for light particles (for
  example 0.19 nm, 45 eV, 0.1 mₑ): up to 0.027 eV accurate and 0.086 eV
  quick, because a sharp edge converges slowly in box states;
- wells with more than about 25 levels can reach the 400-state cap; they
  are reported as incomplete, never silently short.

## Which levels are listed

A level is listed (shown on the page) when less than **10⁻³** of its weight
lies in the top 10% of the box states (`listed_levels` in `src/solver.py`).
A level with more than that is not converged in this basis. Weight in the
highest states is the direct sign of that, so this is the rule for the list.

The older rule compares a level's wavenumber with the highest box state's,
measured from the lowest V on the grid. It stays as `resolved` and still
decides whether a moving packet is resolved. As a rule for listing levels it
failed in two places:

- **Hydrogen**: the lowest V on the grid is about −1,150 eV near r = 0, so
  every ℓ = 0 level was marked unresolved and the graph was blank.
- **V-shaped well, quick**: it hid 20 of 30 levels that agree with the
  accurate solve to 10⁻⁴ eV.

A threshold of 10⁻⁶ hides real levels: at 10⁻⁶ the default finite well drops
from 6 levels to 2 in a quick solve, because sharp edges leave small weights
in the high states. With 10⁻³, none of 129 tested potentials loses any of its
first 30 levels, quick or accurate, and the worst energy error is no larger
than with the old rule.

`web/.../wavefunctions/levels.node.test.ts` runs the real solver in Pyodide.
It checks that every ready-made potential at its defaults, quick and
accurate, shows all its bound levels and at least one. It also checks 60
finite wells (width 0.2–10 nm, depth 0.5–50 eV, mass 0.1–5 mₑ): the shown
levels must equal the bound ones among the first 30, with at least one shown
when the depth is 5 eV or more. The 0.2 nm, 0.5 eV, 0.1 mₑ well has one
level, but only about 0.0064 eV below its rim, closer than the solver resolves
(0.015 eV); the page then says "The only level is too close to the rim to
show". Every finite, stepped, double and Pöschl–Teller well, and several wells
without a field, has at least one level, so the page never says "No bound
states" for them.

## Hydrogen on the page (`src/hydrogen.ts`)

The page does not solve hydrogen. It shows the six lowest ℓ = 0 levels from
the exact formulas:

  Eₙ = −13.606 eV / n²     (−13.606, −3.401, −1.512, −0.850, −0.544, −0.378 eV)

  u(r) = r·R(r) = 2/(n^(5/2) a₀^(3/2)) · r · e^(−ρ/2) · L¹ₙ₋₁(ρ),   ρ = 2r/(n a₀)

Here a₀ = 0.05292 nm, and L¹ is the associated Laguerre polynomial. The grid
runs from 0 to 10 nm in steps of 0.002 nm, fine enough near the nucleus.
`tests/hydrogen.test.ts` checks:

- the energies, to 0.001 eV;
- normalization and orthogonality, to 0.001;
- n − 1 nodes;
- ⟨r⟩ = 1.5 n² a₀, to 0.5%.

The graph's distance axis ends where 99.8% of the probability of the level
shown (for a mix, its highest level) lies closer to the nucleus. That is well under 1 nm for
n = 1 and about 6 nm for n = 6. The axis eases between the two when the level
changes. Hydrogen has no settings, cannot keep Ψ through a change, and has no
"measure this one", because u(r) is not a full position in one dimension.
The Python solver still offers hydrogen (with ℓ and a region) for its own
tests.

## Mixes (`src/mix.ts`)

A mix is a list of up to 10 levels, each with a share |cₙ|² and a phase. The
shares always total 100%:

- moving one share rescales the others in proportion;
- an added level gets 1/n of the total (n levels after adding), and the
  others are rescaled;
- removing one rescales the rest.

`tests/mix.test.ts` checks:

- **Infinite well, 1 nm, ψ₁ + ψ₂**: ⟨x⟩ starts 0.180 nm left of the center,
  is 0.180 nm right of it half a period later, and the period is
  h/(E₂ − E₁) = 3.666 fs.
- **Harmonic well, sloshing packet**: it returns to its start after one
  classical period 2π/ω.
- **Long times**: ⟨E⟩ and the total probability stay constant to 10⁻⁹.
- **Measurements**: 100,000 seeded ones (mulberry32, then inverse sampling
  of |Ψ|² on the grid) agree with a lopsided |Ψ|².

The **sloshing packet** is a Gaussian at rest with the ground state's width.
It is centered 2.5 widths to the left of ⟨x⟩ of the ground state and written
in the listed levels. It is offered only when those levels hold at least 95%
of it.

**Play rate.** At 1×:

- **One level**: turns once in 4 s.
- **A mix**: one full back-and-forth between its two largest shares,
  h/|Eₐ − E_b|, takes 4 s.
- **Re or Im shown**: playing slows so that no level with a share above 10⁻³
  turns more than 4 times a second. The "1 s = … fs" label always gives the
  real rate.

The fixed height of |Ψ|² is (Σ|cₙ| max|ψₙ|)², the most the mix can ever
reach.

## After a measurement, and "Keep Ψ" (wide region)

After a position measurement the state is a narrow hump at rest, at the
result. Its width σ is 2% of the visible width, so it looks the same and
costs the same in every well. It is made of many levels, including unbound
ones in an open well. Those have to be solved in a region wider than the
graph, or the hump would reflect from the edges of the solve's box, which
are not drawn. `collapse_wide` and `keep_wide` in `src/states.py`:

- **The region**: 4 times the visible width, around the view, with **300**
  box states and 4 grid points per state. A potential with walls (infinite
  well, drawn potential) keeps its own region; its walls are drawn, so a
  reflection from them is real.
- **The pause**: `escape_time` finds the first time when more than 10⁻³ of
  the probability is in the outer 15% of the wide region. The page pauses
  there and says "Left the graph", before anything can reflect from a
  hidden edge. Infinite and harmonic wells never pause.
- **Keep Ψ**: Ψ at the moment of a change is written in the new potential's
  levels in the same wide region, so a part that becomes unbound can leave
  the well. The page then pauses the same way. The share that the levels
  cannot hold is reported as **unrepresented**. It is about the cut, not
  about unbound parts. The page says so when it is more than 1%.

300 states are enough. For the default finite well, a 0.05 nm hump in a
12 nm region matches 1,000 states to within 1% of the peak up to 0.4 fs
(`tests/test_free.py`). That file also checks:

- **A collapse** in finite, double, stepped and Pöschl–Teller wells matches
  a region twice as wide, up to the pause.
- **The pause** comes before the edges are reached.
- **Keep Ψ** changes Ψ (in amplitude) by no more than the reported
  unrepresented share plus 10⁻³.
- **Energy** is conserved.

A solve takes 120–330 ms in Python on an ordinary laptop. In the browser,
from the click to the new state, it takes 170–220 ms.

## Moving particle (`src/moving.ts`, `states.solve_moving`)

The third tab sends one or two Gaussian packets through open surroundings:
empty space, a barrier, a step, a well (`open-well`), two barriers, or a
drawing with no walls. 0 eV is the level the particle travels at, so a well
goes below zero. The ranges the page offers are in `src/settings.json`
under `"moving"`.

**Region and states.** The graph shows −6 to 6 nm. The solver's region is
three times as wide (−18 to 18 nm): the hidden thirds give the packet room to
leave the graph. It uses 500 box states for 1 mₑ, √m times as many for
heavier particles, at most 707 (250 to 353 for the quick solve used while
dragging). The levels kept are those up to the highest energy a packet on the
page can reach, `moving_cut(m)`: wavenumber √(10 eV·m/(ħ²/2m)) + 6/(2·0.3 nm).
Measured: a region 3× the graph with 500 states transmits within 0.002 of the
exact answer at every row of the table below; a region twice as wide with
twice the states gives the same chances to 10⁻³.

**Packets without Python.** ψ(x) = (2πσ²)^(−1/4) exp(−(x − x₀)²/4σ² + ik₀x)
has a closed-form amount of each box state sin(k_j(x − a))·√(2/L):

    G(q) = (8πσ²)^(1/4) exp(−σ²(q + k₀)² + i(q + k₀)x₀)
    b_j  = √(2/L) (e^(−ik_j a) G(k_j) − e^(ik_j a) G(−k_j)) / 2i

The solver returns each level's box-state amounts (`vectors`), so the page
gets the packet's amounts of the levels as c = V·b, at once, without a
solve. Only a change of the surroundings needs Python. Two packets are added
with weights √(1 − s) and √s·e^(iφ) (s is the second one's share, φ its
phase), and their sum is normalized as a whole, which is right also when they
overlap. σ is the width of |Ψ|²; k₀ = √(2m(E − V(x₀)))/ħ, where E is the
"Particle energy" setting and V(x₀) the ground under the packet.

**Where a packet may start.** Inside the graph by 1.5σ, and 2σ clear of the
obstacle (for a drawing: its first and last height changes). Dragging stops
there. The kinetic energy is at least 0.5 eV.

**Chances.** The probability left of the obstacle, inside it (barrier, well,
drawing) or between two barriers, and right of it, over the whole region (so
parts already off the graph still count). A step has two sides; empty space
and a flat drawing have none. "Inside"/"Between" are not shown below 0.1%;
the shown ones are rounded to 0.1% by largest remainders so they total exactly
100.0%. When a one-packet run that headed for the obstacle ends, the sides
are named Reflected and Transmitted.

**When a run pauses.** Once less than 0.5% is on the graph. If part of it
lingers (a slow part, a resonance between two barriers), at the latest at
t₁ + 2·12 nm / v_max, where t₁ is when more than 10⁻⁴ first left the graph
and v_max = ħ(k₀ + 4/(2σ))/m: nothing reflected from the hidden region's
ends can be back on the graph sooner, so no reflection from a wall that is
not drawn is ever shown.

**Playing speed.** The fastest packet's center crosses the 12 nm graph in
6 s at normal speed (the "1 s = … fs" label is this rate), unless Re or Im
is shown, when no level with a share above 10⁻³ turns more than 4 times a
second, as on the other tabs.

**Tested** (`tests/test_moving.py`, `tests/moving.test.ts`,
`web/.../moving.node.test.ts` with the real solver through the page's code):

| Energy | Packet width | Barrier | Transmitted (exact) | Run |
|---|---|---|---|---|
| 5 eV | 0.6 nm | 6 eV, 0.2 nm | 0.2820 | within 0.003 |
| 5 eV | 0.4 nm | 6 eV, 0.2 nm | 0.2912 | within 0.003 |
| 2 eV | 0.6 nm | 3 eV, 0.2 nm | 0.3798 | within 0.003 |
| 10 eV | 0.6 nm | 12 eV, 0.2 nm | 0.1295 | within 0.005 |
| 1 eV | 0.6 nm | 1.5 eV, 0.3 nm | 0.3499 | within 0.003 |

"Exact" is the plane-wave transmission averaged over the packet's
wavenumbers (spread 1/(2σ)), from a transfer-matrix calculation in the test.
Also tested: steps above and below the energy, a step too high (all
reflected), a well, two barriers, eight corners (10 eV with a 0.3 nm packet,
masses 0.1 and 10, the widest and tallest barrier, all within 0.01), empty
space (speed and the width σ√(1 + (ħt/2mσ²)²) within 0.5%), two equal 5 eV
packets (fringes π/k₀ = 0.274 nm apart; 180° swaps bright and dark), total
probability and ⟨E⟩ constant to 10⁻⁹, and a drawing flat at its ends (no
reflection).

**Limits.** The barrier is at least 0.1 nm wide: at 0.05 nm and 15 eV the run
was 0.017 off. A packet wider than the room beside the obstacle is narrowed
to fit. Solve times (headless Chrome on the development laptop): 190–300 ms
for 1 mₑ, 560–620 ms for heavier particles, about 30 ms for a quick solve.

**Saved opening** (`src/moving-opening.json`, 157 KB): the 75 levels the
opening packet uses, on every other grid point as 16-bit numbers, and the
packet's amounts, so the opening appears and plays before Python has loaded.
It has no box-state amounts, so the particle can be changed only once the
opening has been solved again. `tests/test_moving_opening.py` checks it
against a fresh solve; rewrite it with `WRITE_REFERENCE=1`.

## Drawing a potential (`src/drawing.ts`)

A drawing is 160 columns over 4 nm, each with one energy from −10 to 10 eV,
between hard walls; it starts as a flat floor at 0 eV. A stroke fills every
column between two pointer samples, so a fast stroke leaves no gaps.
Smoothing averages neighbours (1-2-1) except across a step of 0.6 eV or
more, so drawn steps stay sharp. Erase returns columns to the floor.
`toPoints` turns the columns into the `drawn` potential's points, with a
repeated x at each step. Undo and Redo keep up to 100 drawings and cover
strokes, erasing and Clear all. `tests/drawing.test.ts` checks all of
this, including 200 random strokes that must give valid `drawn` settings.

By keyboard (`keyDraw`), the arrow keys move a cursor along the drawing and
raise or lower it there. The first change is a flat brush 7 columns wide.
After the cursor has moved on by at most 10 columns (one Shift step), the
next change joins the column changed last to this one with a straight line,
so moving along and setting heights draws a continuous line.
`tests/keyboard-drawing.test.ts` checks it.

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
- **Hydrogen, in the Python solver**, uses a region of 3 nm by default.
  Wider regions spread the 200 box states too thinly near r = 0 for the
  ground state (at 4 nm its error is 0.055 eV), and only levels that fit
  inside the region are bound. The page does not use this solve: it uses
  the exact levels (above).
- **After a measurement in an open well**, playing stops when the particle
  reaches the edge of the wide region ("Left the graph"). The page cannot
  follow it further.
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
