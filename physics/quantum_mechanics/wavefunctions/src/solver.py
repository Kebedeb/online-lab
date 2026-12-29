"""Energy levels and wavefunctions of a one-dimensional potential.

Method: between the hard walls at a and b (L = b - a), every wavefunction is
written as a sum of N box states

    phi_k(x) = sqrt(2/L) sin(k pi (x - a) / L),   k = 1..N.

The Hamiltonian H = -(hbar^2/2m) d^2/dx^2 + V(x) in these states is

    H_kl = (hbar^2/2m) (k pi / L)^2 delta_kl + integral phi_k V phi_l dx.

The integral uses M = 6N equal cells. V is taken at the middle of each cell,
except in a cell that holds a jump of V, which gets V averaged over the cell
(averaging everywhere makes hydrogen worse; averaging nowhere makes square
wells worse). The midpoint rule is exact for products of box states, so
only V's sampling limits accuracy. numpy.linalg.eigh gives the energies and
the levels as sums of box states.

Results are sampled on an even grid whose spacing divides L exactly, with K
intervals in [a, b] and K > N. On such a grid the trapezoid rule integrates
products of box states exactly, so the sampled levels are normalized and
orthogonal to rounding error, and so is everything built from them.
"""

from dataclasses import dataclass

import numpy as np

from potentials import Potential
from units import HBAR2_2M

#: Box states for a quick solve (while someone drags) and an accurate one.
QUICK = 100
ACCURATE = 200

#: The most box states a quick or accurate solve grows to (see states_for).
#: In a browser on a laptop, 200 states take about 30 ms and 400 about 250 ms.
QUICK_MOST = 200
ACCURATE_MOST = 400

#: Cells per box state for the potential integral.
CELLS_PER_STATE = 6

#: Sub-samples used to average V over a cell that holds a jump.
JUMP_SUBSAMPLES = 64

#: Grid intervals per box state for the returned wavefunctions.
GRID_PER_STATE = 3


@dataclass
class Solution:
    potential: Potential
    mass: float
    n_states: int
    #: Energies, lowest first (eV).
    energies: np.ndarray
    #: Levels as sums of box states: column n holds level n's amounts.
    vectors: np.ndarray
    #: Even grid of positions (nm), covering the region and the view.
    x: np.ndarray
    #: Index range of the region in x: x[i0:i1] lies in [a, b].
    i0: int
    i1: int
    #: Grid spacing (nm).
    dx: float
    #: Potential on x (eV). +inf outside the region (the hard walls).
    V: np.ndarray
    #: Wavefunctions on x, one row per level. Zero outside the region.
    psi: np.ndarray
    #: True for levels that are truly bound (see bound_levels).
    bound: np.ndarray
    #: True for levels the box states resolve well (see resolved_levels).
    resolved: np.ndarray
    #: True for levels accurate enough to list on the page (see listed_levels).
    listed: np.ndarray = None
    #: False when the potential holds more bound levels than these box
    #: states can resolve, so the highest ones may be missing (see states_for).
    complete: bool = True

    @property
    def region(self):
        return self.potential.region

    def box_states(self, x):
        """The N box states at positions x, as columns (zero outside the region)."""
        a, b = self.region
        L = b - a
        k = np.arange(1, self.n_states + 1)
        x = np.asarray(x, dtype=float)
        out = np.sqrt(2 / L) * np.sin(np.outer(x - a, k) * (np.pi / L))
        out[(x < a) | (x > b)] = 0.0
        return out


def cell_values(potential, a, b, M):
    """V at the middle of M equal cells of [a, b], averaged in cells holding a jump."""
    h = (b - a) / M
    mid = a + (np.arange(M) + 0.5) * h
    Vc = np.asarray(potential.V(mid), dtype=float).copy()
    for xj in potential.jumps:
        j = int(np.floor((xj - a) / h))
        if 0 <= j < M:
            sub = a + j * h + (np.arange(JUMP_SUBSAMPLES) + 0.5) * (h / JUMP_SUBSAMPLES)
            Vc[j] = float(np.mean(potential.V(sub)))
    if not np.all(np.isfinite(Vc)):
        raise ValueError("The potential is infinite or undefined somewhere inside the region.")
    return mid, Vc


def hamiltonian(potential, mass, n_states, cells_per_state=CELLS_PER_STATE, Vc=None):
    """H[m, n] = kinetic energy on the diagonal + sum over cells of
    phi_m V phi_n h, with phi_n = sqrt(2/L) sin(n theta), theta = pi (j + 1/2) / M.

    Since 2 sin(m t) sin(n t) = cos((m - n) t) - cos((m + n) t), the potential
    part needs only the sums C_q = sum_j V_j cos(q theta_j) for q = 0 .. 2N,
    which one FFT gives. This is the same sum as the direct product of the
    sampled box states (tests/test_wavefunctions.py checks it), only faster:
    the direct product took about 100 ms of the 180 ms of an accurate solve
    in the browser.
    """
    a, b = potential.region
    L = b - a
    M = cells_per_state * n_states
    if M < 2 * n_states:
        raise ValueError("At least 2 cells per box state are needed.")
    if Vc is None:
        _, Vc = cell_values(potential, a, b, M)
    h = L / M
    q = np.arange(2 * n_states + 1)
    # sum_j V_j cos(q pi (j + 1/2) / M) = Re[exp(-i q pi / 2M) FFT_2M(V)_q]
    C = (np.exp(-1j * np.pi * q / (2 * M)) * np.fft.rfft(Vc, n=2 * M)[: q.size]).real
    k = np.arange(1, n_states + 1)
    H = (h / L) * (C[np.abs(k[:, None] - k[None, :])] - C[k[:, None] + k[None, :]])
    H[np.diag_indices(n_states)] += (HBAR2_2M / mass) * (k * np.pi / L) ** 2
    return H


def on_grid(vectors, K, L):
    """The levels at the K + 1 grid points a + i L / K of the region (i = 0 .. K):
    sqrt(2/L) sum_n vectors[n-1] sin(n pi i / K), one sine transform per level.
    Needs fewer box states than K. Rows are levels."""
    N = vectors.shape[0]
    if N >= K:
        raise ValueError("The grid needs more points than there are box states.")
    A = np.zeros((2 * K, vectors.shape[1]))
    A[1 : N + 1] = vectors
    # FFT_2K(A)_i = sum_n A_n exp(-i pi n i / K): minus its imaginary part is the sine sum.
    return (-np.sqrt(2 / L) * np.fft.rfft(A, axis=0).imag).T


def grid(potential, n_states, per_state=GRID_PER_STATE):
    """An even grid over the view and the region, with the region's ends on grid points."""
    a, b = potential.region
    K = per_state * n_states
    h = (b - a) / K
    va, vb = potential.view
    left = int(np.ceil(max(0.0, a - va) / h - 1e-9))
    right = int(np.ceil(max(0.0, vb - b) / h - 1e-9))
    x = a + h * np.arange(-left, K + right + 1)
    return x, left, left + K + 1, h


def fix_signs(psi):
    """Make the first sizeable lobe from the left positive, so a level's sign
    stays the same while the potential is changed a little."""
    peak = np.max(np.abs(psi), axis=1, keepdims=True)
    big = np.abs(psi) > 0.1 * np.where(peak > 0, peak, 1.0)
    first = np.argmax(big, axis=1)
    signs = np.sign(psi[np.arange(psi.shape[0]), first])
    signs[signs == 0] = 1.0
    return signs


def edge_share(psi, i0, i1, dx, share=0.01, left=True):
    """Probability within the outer `share` of the region at its ends (only the
    right end when `left` is False, as for hydrogen, where r = 0 is physical)."""
    n = i1 - i0
    m = max(1, int(round(share * (n - 1))))
    p = psi[:, i0:i1] ** 2
    near = p[:, -m:].sum(axis=1)
    if left:
        near = near + p[:, :m].sum(axis=1)
    return near * dx


#: A level counts as bound only if less than this much of it lies in the
#: outer 1% of the region, next to walls that are not part of the physics.
EDGE_TOLERANCE = 1e-6


#: A level whose wave must decay by more than this (in probability, WKB)
#: between its classical region and both walls cannot be affected by them.
WALLS_UNREACHABLE = 1e-12


def walls_reachable(energies, V_region, h, mass, radial):
    """For each level, whether the region's walls can matter: the WKB decay
    exp(-2 * integral of kappa dx) through the forbidden stretch between the
    level's outermost turning point and a wall is above WALLS_UNREACHABLE.
    kappa = sqrt(2m (V - E)) / hbar. For radial potentials only the outer wall
    counts."""
    out = np.zeros(energies.size, dtype=bool)
    for n, E in enumerate(energies):
        allowed = np.nonzero(V_region < E)[0]
        if allowed.size == 0:
            out[n] = True
            continue
        kappa = np.sqrt(np.maximum(V_region - E, 0.0) * mass / HBAR2_2M)
        right = np.sum(kappa[allowed[-1] + 1 :]) * h
        left = np.inf if radial else np.sum(kappa[: allowed[0]]) * h
        out[n] = np.exp(-2.0 * min(left, right)) > WALLS_UNREACHABLE
    return out


def bound_levels(potential, energies, psi, i0, i1, dx, V_region, mass=1.0):
    """Which levels are truly bound.

    - Below the potential's limit (where it levels off; for a potential that
      keeps rising, the potential at the region's ends).
    - When the limit is where the continuum begins (potential.threshold),
      that is all. Putting hard walls around a potential can only raise each
      level (the k-th level with walls lies at or above the k-th level
      without them, by the min-max principle), so a level found below the
      limit always stands for a real bound level, however far its tail
      reaches. An earlier version also dropped levels whose tails touched
      the walls, which lost real levels close to the rim (a 0.6 nm, 10 eV
      well has 4, and it reported 3).
    - Otherwise, unless the walls are real, not a product of the walls: either the
      walls are out of the level's reach (walls_reachable), or almost nothing
      of the level lies near them. For hydrogen this keeps only the levels
      that fit well inside the region. (The reach test matters for quick
      solves: there the sum of box states leaves a ripple of about 1e-6 in
      the far tails of deep levels, which the edge share alone would take
      for a real tail.)
    """
    limit = potential.limit
    if limit is None:
        limit = min(V_region[0], V_region[-1])
    bound = energies < limit
    if not potential.walls and not potential.threshold:
        a, b = potential.region
        h = (b - a) / V_region.size
        candidates = np.nonzero(bound)[0]
        reach = np.zeros(energies.size, dtype=bool)
        reach[candidates] = walls_reachable(energies[candidates], V_region, h, mass, potential.radial)
        near = edge_share(psi, i0, i1, dx, left=not potential.radial) >= EDGE_TOLERANCE
        bound &= ~(reach & near)
    # Bound levels are the lowest ones: stop at the first that is not.
    if not np.all(bound):
        bound[np.argmin(bound):] = False
    return bound


#: A level is resolved when its wavenumber is at most this share of the
#: highest box state's. Tested on a 5 eV packet meeting a sharp 6 eV, 0.2 nm
#: barrier (tests/test_states.py): with the packet's wavenumbers below half
#: the highest box state's, the chance of passing is within 0.003 of the
#: exact answer; at 1.7 times the packet's wavenumber it is 0.010 off.
RESOLVED_SHARE = 0.5


def resolved_levels(energies, V_min, mass, n_states, L):
    """Levels whose kinetic energy is well inside what N box states can describe."""
    k = RESOLVED_SHARE * n_states * np.pi / L
    return (energies - V_min) < (HBAR2_2M / mass) * k**2


#: A level is listed when less than this much of it lies in the highest
#: TOP_SHARE of the box states: more box states would then hardly change it.
#: Sharp edges leave small weights in the high box states, so a stricter
#: cut (1e-6) dropped real levels (the default finite well kept 2 of 6 in a
#: quick solve); at 1e-3 none of 129 tested potentials lost a level among
#: their lowest 30, and the worst energy error stayed as before.
LISTED_TAIL = 1e-3
TOP_SHARE = 0.1


def listed_levels(vectors):
    """Levels worth listing: almost none of their weight is in the highest
    box states. The wavenumber rule (resolved_levels) compared each energy
    with the lowest sampled potential, which hid every hydrogen level (its
    potential is -1,150 eV in the cell beside the nucleus) and most V-shaped
    levels in quick solves, though they were accurate."""
    N = vectors.shape[0]
    m = max(1, int(round(TOP_SHARE * N)))
    return np.sum(vectors[N - m :, :] ** 2, axis=0) < LISTED_TAIL


def rim_wavenumber(potential, mass):
    """For a potential whose limit is the continuum's edge: the largest
    wavenumber any bound level reaches, k = sqrt(2m (limit - V_min)) / hbar
    (inside the well for a level at the rim, and in the decay outside it for
    the deepest level). None for other potentials."""
    if not potential.threshold:
        return None
    a, b = potential.region
    V_min = float(np.min(potential.V(np.linspace(a, b, 4001))))
    return float(np.sqrt(max(potential.limit - V_min, 0.0) * mass / HBAR2_2M))


def states_needed(potential, mass):
    """Box states that resolve every bound level (RESOLVED_SHARE times the
    highest box state's wavenumber reaches the rim wavenumber), or None when
    that does not apply."""
    k = rim_wavenumber(potential, mass)
    if k is None:
        return None
    a, b = potential.region
    return int(np.ceil(1.05 * k * (b - a) / (RESOLVED_SHARE * np.pi)))


def states_for(potential, mass, base, most):
    """Box states for one solve: `base`, or more (up to `most`) when the
    potential holds levels that `base` cannot resolve: wide, deep or heavy
    wells. With a fixed number, such wells lost their highest levels and the
    deep ones were up to 0.2 eV off (tests/test_known_answers.py)."""
    need = states_needed(potential, mass)
    if need is None:
        return base
    return int(min(most, max(base, need)))


def solve(potential, mass=1.0, n_states=ACCURATE, grid_per_state=GRID_PER_STATE):
    if not (10 <= n_states <= 1000):
        raise ValueError("The number of box states must be between 10 and 1,000.")
    _, Vc = cell_values(potential, *potential.region, CELLS_PER_STATE * n_states)
    H = hamiltonian(potential, mass, n_states, Vc=Vc)
    energies, vectors = np.linalg.eigh(H)
    x, i0, i1, dx = grid(potential, n_states, grid_per_state)
    sol = Solution(
        potential=potential,
        mass=mass,
        n_states=n_states,
        energies=energies,
        vectors=vectors,
        x=x,
        i0=i0,
        i1=i1,
        dx=dx,
        V=np.empty(0),
        psi=np.empty((0, 0)),
        bound=np.empty(0, dtype=bool),
        resolved=np.empty(0, dtype=bool),
    )
    psi = np.zeros((n_states, x.size))
    a, b = potential.region
    psi[:, i0:i1] = on_grid(vectors, i1 - i0 - 1, b - a)
    signs = fix_signs(psi)
    psi *= signs[:, None]
    # The same sign in the box-state amounts, so both describe the same levels.
    sol.vectors = vectors * signs[None, :]
    V = np.full(x.size, np.inf)
    xr = x[i0:i1].copy()
    if potential.radial:
        xr[0] = max(xr[0], 1e-12)  # V(0) is -inf for hydrogen; draw it at a tiny r
    V[i0:i1] = potential.V(xr)
    sol.V = V
    sol.psi = psi
    sol.bound = bound_levels(potential, energies, psi, i0, i1, dx, Vc, mass)
    sol.resolved = resolved_levels(energies, float(np.min(Vc)), mass, n_states, b - a)
    sol.listed = listed_levels(sol.vectors)
    need = states_needed(potential, mass)
    sol.complete = need is None or n_states >= need
    return sol


def nodes(psi_row, i0, i1, tiny=1e-3):
    """Number of sign changes inside the region, ignoring values below `tiny`
    of the peak (the sum of box states leaves a ripple of about 1e-6 of the
    peak in far tails, which is not a node)."""
    v = psi_row[i0:i1]
    v = v[np.abs(v) > tiny * np.max(np.abs(v))]
    return int(np.sum(np.signbit(v[1:]) != np.signbit(v[:-1])))
