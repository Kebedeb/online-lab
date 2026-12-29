"""States as amounts of the levels, and what can be measured on them.

Everything is  Psi(x, t) = sum_n c_n psi_n(x) exp(-i E_n t / hbar).
A state is its amounts c_n (complex). Each builder below returns them,
normalized, together with `unrepresented`: the share of the wanted state
that the available levels could not hold (0 = held exactly). A page should
refuse or warn when it is large, instead of showing something wrong.

Projections use the box states directly: the wanted Psi is integrated against
each box state with the midpoint rule on 6 cells per box state (exact for
the box states themselves), then turned into amounts of the levels. Parts of
the wanted Psi outside the region, or finer than the box states can
describe, count as unrepresented.
"""

import time
from dataclasses import dataclass, replace

import numpy as np

from potentials import make_potential, particle_mass
from solver import CELLS_PER_STATE, Solution
from solver import solve as _solve
from units import HBAR, HBAR2_2M

#: Width (standard deviation of |Psi|^2, nm) of the state left by a position
#: measurement: a narrow packet at the measured position.
COLLAPSE_WIDTH = 0.1


@dataclass
class State:
    c: np.ndarray  # complex amounts, one per level, normalized
    unrepresented: float
    #: Requested level numbers (from 1) that are not bound levels here.
    dropped: list
    #: Share of the state in levels the box states describe poorly (see
    #: solver.resolved_levels). Its motion is then not accurate.
    unresolved: float = 0.0


def _finish(sol, st):
    st.unresolved = float(np.sum(np.abs(st.c[~sol.resolved]) ** 2))
    return st


def _normalized(c):
    norm = np.sqrt(np.sum(np.abs(c) ** 2))
    if norm == 0:
        raise ValueError("This state is empty: no part of it can be made from these levels.")
    return c / norm


def mix(sol: Solution, levels, amounts, phases=None):
    """A mix of levels (numbered from 1, among the bound levels) with amounts and phases (radians).

    Levels that are not bound here are dropped, and their share is reported
    as unrepresented. The rest is normalized.
    """
    levels = [int(n) for n in levels]
    amounts = np.asarray(amounts, dtype=float)
    phases = np.zeros(len(levels)) if phases is None else np.asarray(phases, dtype=float)
    if not (len(levels) == len(amounts) == len(phases)) or not levels:
        raise ValueError("Give one amount and one phase for each level in the mix.")
    if np.any(amounts < 0) or not np.all(np.isfinite(amounts)) or not np.all(np.isfinite(phases)):
        raise ValueError("Amounts must be zero or more, and phases ordinary numbers.")
    total = float(np.sum(amounts**2))
    if total == 0:
        raise ValueError("At least one amount in the mix must be more than zero.")
    n_bound = int(np.sum(sol.bound))
    c = np.zeros(sol.n_states, dtype=complex)
    dropped, lost = [], 0.0
    for n, a, p in zip(levels, amounts, phases):
        if 1 <= n <= n_bound:
            c[n - 1] += a * np.exp(1j * p)
        else:
            dropped.append(n)
            lost += a**2
    if lost == total:
        raise ValueError("None of the levels in this mix are bound in this potential.")
    return _finish(sol, State(_normalized(c), lost / total, dropped))


def gaussian(x, x0, sigma, k0):
    """A normalized Gaussian packet: |Psi|^2 has standard deviation sigma, mean momentum hbar k0."""
    x = np.asarray(x, dtype=float)
    return (2 * np.pi * sigma**2) ** -0.25 * np.exp(-((x - x0) ** 2) / (4 * sigma**2) + 1j * k0 * x)


def wavenumber(energy, direction, mass):
    """k0 for a packet whose central wave has kinetic energy `energy` (eV)."""
    if direction not in (-1, 0, 1):
        raise ValueError("The direction must be -1 (left), 0, or 1 (right).")
    return direction * np.sqrt(max(energy, 0.0) * mass / HBAR2_2M)


def project(sol: Solution, f, norm=1.0):
    """Amounts of the levels for the wanted Psi given by f(x), whose total
    probability over all x is `norm`. Returns (normalized amounts, unrepresented)."""
    a, b = sol.region
    M = CELLS_PER_STATE * sol.n_states
    h = (b - a) / M
    mid = a + (np.arange(M) + 0.5) * h
    coef = sol.box_states(mid).T @ (f(mid) * h)  # amounts of the box states
    c = sol.vectors.T @ coef  # amounts of the levels
    held = float(np.sum(np.abs(c) ** 2))
    unrepresented = min(1.0, max(0.0, 1.0 - held / norm))
    return _normalized(c), unrepresented


def _packet_args(sol, p):
    x0 = float(p.get("x", 0.0))
    sigma = float(p.get("width", 0.5))
    energy = float(p.get("energy", 0.0))
    direction = int(p.get("direction", 1))
    a, b = sol.region
    if not (a <= x0 <= b):
        raise ValueError(f"The packet must start between {a:.3g} and {b:.3g} nm.")
    if not (0.02 <= sigma <= 10):
        raise ValueError("The packet's width must be between 0.02 and 10 nm.")
    if not (0 <= energy <= 100):
        raise ValueError("The packet's energy must be between 0 and 100 eV.")
    return x0, sigma, wavenumber(energy, direction, sol.mass)


def packet(sol: Solution, p):
    """A moving wave packet. p: x (center, nm), width (standard deviation of
    |Psi|^2, nm), energy (kinetic energy of its central wave, eV), and
    direction (1 = right, -1 = left, 0 = at rest)."""
    x0, sigma, k0 = _packet_args(sol, p)
    c, u = project(sol, lambda x: gaussian(x, x0, sigma, k0))
    return _finish(sol, State(c, u, []))


def _norm_on_line(f, lo, hi, kmax):
    """Total probability of f over [lo, hi], fine enough for waves up to kmax."""
    n = int(min(200_000, max(4001, (hi - lo) * max(kmax, 1.0) * 20)))
    x = np.linspace(lo, hi, n)
    return float(np.trapezoid(np.abs(f(x)) ** 2, x))


def two_packets(sol: Solution, p1, p2):
    """The sum of two packets, each with an amount and a phase (radians):
    A1 e^(i phi1) g1 + A2 e^(i phi2) g2, normalized."""
    x1, s1, k1 = _packet_args(sol, p1)
    x2, s2, k2 = _packet_args(sol, p2)
    A1, A2 = float(p1.get("amount", 1.0)), float(p2.get("amount", 1.0))
    if A1 < 0 or A2 < 0 or A1 + A2 == 0:
        raise ValueError("Amounts must be zero or more, and not both zero.")
    w1 = A1 * np.exp(1j * float(p1.get("phase", 0.0)))
    w2 = A2 * np.exp(1j * float(p2.get("phase", 0.0)))

    def f(x):
        return w1 * gaussian(x, x1, s1, k1) + w2 * gaussian(x, x2, s2, k2)

    lo = min(x1 - 12 * s1, x2 - 12 * s2)
    hi = max(x1 + 12 * s1, x2 + 12 * s2)
    norm = _norm_on_line(f, lo, hi, max(abs(k1), abs(k2)) + 4 / min(s1, s2))
    if norm < 1e-12:
        raise ValueError("The two packets cancel each other out completely.")
    c, u = project(sol, f, norm)
    return _finish(sol, State(c, u, []))


def psi_at(sol: Solution, c, t, x=None):
    """Psi(x, t) on the solution's grid (or at positions x)."""
    c = np.asarray(c, dtype=complex)
    a = c * np.exp(-1j * sol.energies * (t / HBAR))
    if x is None:
        return a @ sol.psi
    return sol.box_states(x) @ (sol.vectors @ a)


def carry(old: Solution, c, t, new: Solution):
    """Psi as it is at time t under the old potential, written in the new
    potential's levels: "Keep Psi instead" after a sudden change."""
    c = np.asarray(c, dtype=complex)
    norm = float(np.sum(np.abs(c) ** 2))
    amounts = c * np.exp(-1j * old.energies * (t / HBAR))
    coef_old = old.vectors @ amounts  # Psi(t) in the old box states

    def f(x):
        return old.box_states(x) @ coef_old

    cn, u = project(new, f, norm)
    return _finish(new, State(cn, u, []))


def collapse(sol: Solution, x0):
    """The state just after a position measurement found the particle at x0:
    a narrow packet, at rest, of width COLLAPSE_WIDTH."""
    a, b = sol.region
    if not (a <= x0 <= b):
        raise ValueError(f"The measured position must be between {a:.3g} and {b:.3g} nm.")
    c, u = project(sol, lambda x: gaussian(x, x0, COLLAPSE_WIDTH, 0.0))
    return _finish(sol, State(c, u, []))


# ------------------------------------------------------------- measurements


def density(sol: Solution, c, t):
    """|Psi|^2 on the region's part of the grid, and those positions."""
    p = np.abs(psi_at(sol, c, t)) ** 2
    return sol.x[sol.i0 : sol.i1], p[sol.i0 : sol.i1]


def total_probability(sol: Solution, c, t):
    x, p = density(sol, c, t)
    return float(np.trapezoid(p, x))


def average_position(sol: Solution, c, t):
    x, p = density(sol, c, t)
    return float(np.trapezoid(x * p, x) / np.trapezoid(p, x))


def average_energy(sol: Solution, c):
    w = np.abs(np.asarray(c, dtype=complex)) ** 2
    return float(np.sum(w * sol.energies) / np.sum(w))


def _cumulative(x, p):
    cum = np.concatenate([[0.0], np.cumsum(0.5 * (p[1:] + p[:-1]) * np.diff(x))])
    return cum / cum[-1]


def probability_between(sol: Solution, c, t, x1, x2):
    """The chance of finding the particle between x1 and x2."""
    lo, hi = sorted((float(x1), float(x2)))
    x, p = density(sol, c, t)
    cum = _cumulative(x, p)
    return float(np.interp(hi, x, cum) - np.interp(lo, x, cum))


def measure(sol: Solution, c, t, count, seed):
    """`count` independent position measurements, each on a fresh copy of the
    state, drawn from |Psi|^2 with a seeded random generator (same seed, same
    results)."""
    count = int(count)
    if not (1 <= count <= 1_000_000):
        raise ValueError("The number of measurements must be between 1 and 1,000,000.")
    x, p = density(sol, c, t)
    cum = _cumulative(x, p)
    u = np.random.default_rng(int(seed)).random(count)
    return np.interp(u, cum, x)


# ------------------------------------------- states in a wide region
#
# States that are not made of bound levels alone: after a position
# measurement (a collapse) or after a sudden change of the potential
# ("Keep Psi when the potential changes").
#
# Such a state can hold parts that are not bound. In a well with open
# surroundings those parts leave. So these states are written in the levels of
# the potential in a wider region (WIDEN times the visible width, with hard
# walls at its ends), which include the unbound levels of that region: the box
# walls stand in for "far away". That stays true until something reaches them.
# `pause_at` is the first time when more than ESCAPED of the probability lies
# in the outer EDGE share of the wide region, well outside the graph: the page
# pauses there ("Left the graph"), long before anything reflected from those
# walls could come back into view (it would have to cross more than the whole
# visible width again).
#
# Potentials whose ends are real hard walls (the infinite well, a drawing) keep
# their own region: nothing can leave.
#
# Everything is in the same units as the solver: nm, eV, fs.


#: The wide region is this many times the visible width, around the view.
WIDEN = 4.0
#: Box states for the wide region. For the default finite well with a
#: 0.05 nm hump in a 12 nm region, 300 matched 1,000 within 1% of the peak
#: up to 0.4 fs (tests/test_free.py checks this).
FREE_STATES = 300
#: Grid points per box state for these results (finer than a solve's 3, so
#: a narrow hump is drawn smoothly).
FREE_GRID = 4
#: Pause when more than this share of the probability is within the outer
#: EDGE of the wide region at either end.
ESCAPED = 1e-3
EDGE = 0.15
#: The band is checked at every BAND_STRIDE-th grid point (enough for a
#: threshold, and 3 times faster), for at most MOST_STEPS time steps (the
#: fastest part that matters crosses the region 40 times by then; a state
#: that has not reached the band by then is held by the potential).
BAND_STRIDE = 3
MOST_STEPS = 4000
#: The narrow hump left by a measurement: its width (standard deviation of
#: |Psi|^2) as a share of the visible width.
HUMP_SHARE = 0.02


def wide_potential(potential, visible):
    """The potential in a region WIDEN times the visible width (never
    smaller than its own region). Potentials with real hard walls keep
    their region."""
    if potential.walls or potential.radial:
        return potential
    lo, hi = float(visible[0]), float(visible[1])
    c, w = 0.5 * (lo + hi), hi - lo
    a = min(potential.region[0], c - 0.5 * WIDEN * w)
    b = max(potential.region[1], c + 0.5 * WIDEN * w)
    return replace(potential, region=(a, b), view=(lo, hi))


def _solve_wide(settings, visible, n_states=FREE_STATES, widen=None):
    potential = make_potential(settings)
    if potential.radial:
        raise ValueError("A distance from the nucleus alone is not a full position, so hydrogen cannot be measured this way.")
    mass = particle_mass(settings)
    wide = wide_potential(potential, visible)
    if widen is not None and not wide.walls:
        c, w = 0.5 * (visible[0] + visible[1]), visible[1] - visible[0]
        wide = replace(wide, region=(c - 0.5 * widen * w, c + 0.5 * widen * w))
    return _solve(wide, mass, n_states, grid_per_state=FREE_GRID), not wide.walls


def escape_time(sol, c, t_max=None, escaped=ESCAPED, edge=EDGE):
    """The first time (fs) when more than `escaped` of the state lies in the
    outer `edge` share of the region at either end, or None if that does not
    happen by t_max (by default: long enough for the slowest part that
    matters to cross the region 20 times)."""
    c = np.asarray(c, dtype=complex)
    w = np.abs(c) ** 2
    keep = w > 1e-14
    E, cn = sol.energies[keep], c[keep]
    a, b = sol.region
    L = b - a
    x = sol.x
    inside = (x >= a) & (x <= b)
    band = np.nonzero(inside & ((x < a + edge * L) | (x > b - edge * L)))[0][::BAND_STRIDE]
    rows = sol.psi[keep][:, band]
    weights = np.full(band.size, BAND_STRIDE * sol.dx)
    # Time step: the fastest part that matters moves at most 1% of the region per step.
    order = np.argsort(E)
    cum = np.cumsum(w[keep][order])
    top = E[order][min(len(E) - 1, int(np.searchsorted(cum, 1 - 1e-6)))]
    v_min = float(np.min(sol.V[inside]))
    k = np.sqrt(max(top - v_min, 1e-6) * sol.mass / HBAR2_2M)
    speed = 2 * HBAR2_2M / sol.mass / HBAR * k  # nm/fs, hbar k / m
    dt = 0.01 * L / speed
    if t_max is None:
        t_max = MOST_STEPS * dt
    t0 = 0.0
    chunk = 400
    while t0 < t_max:
        ts = t0 + dt * np.arange(chunk)
        amp = rows.T @ (cn[:, None] * np.exp(-1j * np.outer(E, ts) / HBAR))
        p = weights @ (np.abs(amp) ** 2)
        hit = np.nonzero(p > escaped)[0]
        if hit.size:
            i = int(hit[0])
            if i == 0:
                return 0.0
            # Back off one step: the pause comes just before the limit is passed.
            return float(ts[i - 1])
        t0 += dt * chunk
    return None


def _answer(sol, st, open_ends, ms):
    w = np.abs(st.c) ** 2
    keep = np.nonzero(w > 1e-14)[0]
    pause = escape_time(sol, st.c) if open_ends else None
    return {
        "x": sol.x,
        "V": sol.V,
        "region": list(sol.region),
        "energies": sol.energies[keep],
        "psi": sol.psi[keep],
        "c_re": st.c.real[keep],
        "c_im": st.c.imag[keep],
        "unrepresented": float(st.unrepresented),
        "pause_at": pause,
        "n_states": sol.n_states,
        "ms": ms,
    }


def collapse_wide(settings, visible, x0, width=None):
    """The state just after a measurement found the particle at x0: a narrow
    hump at rest, of width `width` (default: HUMP_SHARE of the visible width)."""
    t = time.perf_counter()
    sol, open_ends = _solve_wide(settings, visible)
    sigma = float(width) if width is not None else HUMP_SHARE * (visible[1] - visible[0])
    a, b = sol.region
    if not (a <= x0 <= b):
        raise ValueError(f"The measured position must be between {a:.3g} and {b:.3g} nm.")
    c, u = project(sol, lambda x: gaussian(x, x0, sigma, 0.0))
    st = State(c, u, [])
    return _answer(sol, st, open_ends, (time.perf_counter() - t) * 1000)


def _samples(x, re, im):
    x = np.asarray(x, dtype=float)
    re = np.asarray(re, dtype=float)
    im = np.asarray(im, dtype=float)
    if not (x.size == re.size == im.size) or x.size < 2:
        raise ValueError("Give Psi as positions with one real and one imaginary part each.")

    def f(q):
        return np.interp(q, x, re, left=0.0, right=0.0) + 1j * np.interp(q, x, im, left=0.0, right=0.0)

    norm = float(np.trapezoid(re**2 + im**2, x))
    return f, norm


def keep_wide(settings, visible, x, re, im):
    """Psi as it was just before a sudden change (given by samples on a grid),
    written in the new potential's levels in the wide region."""
    t = time.perf_counter()
    sol, open_ends = _solve_wide(settings, visible)
    f, norm = _samples(x, re, im)
    if norm <= 1e-12:
        raise ValueError("Psi is empty, so there is nothing to keep.")
    c, u = project(sol, f, norm)
    st = State(c, u, [])
    return _answer(sol, st, open_ends, (time.perf_counter() - t) * 1000)
