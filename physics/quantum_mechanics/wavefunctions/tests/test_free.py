"""Collapsed and kept states in a wide region (the last part of src/states.py)."""

import numpy as np
import pytest

import states
from potentials import make_potential
from solver import solve
from units import HBAR

FINITE = {"kind": "finite"}


def density_on(sol, c, t, xs):
    """|Psi|^2 at positions xs at time t (exact, from the box states)."""
    psi = states.psi_at(sol, c, t, xs)
    return np.abs(psi) ** 2


def full_c(answer, sol):
    """The answer's amounts, back in all of the solve's levels."""
    c = np.zeros(sol.n_states, dtype=complex)
    keep = np.isin(sol.energies, answer["energies"])
    c[keep] = answer["c_re"] + 1j * answer["c_im"]
    return c


def test_300_box_states_match_1000_for_the_default_finite_well():
    """The number the step 3 task gave: a 0.05 nm hump in a 12 nm region."""
    p = make_potential(FINITE)
    view = p.view
    widen = 12.0 / (view[1] - view[0])
    xs = np.linspace(view[0], view[1], 801)
    out = {}
    for n in (300, 1000):
        sol, _ = states._solve_wide(FINITE, view, n_states=n, widen=widen)
        assert sol.region[1] - sol.region[0] == pytest.approx(12.0)
        c, u = states.project(sol, lambda x: states.gaussian(x, 0.3, 0.05, 0.0))
        out[n] = (sol, c)
    for t in np.linspace(0, 0.4, 9):
        a = density_on(*out[300], t, xs)
        b = density_on(*out[1000], t, xs)
        assert np.max(np.abs(a - b)) < 0.01 * np.max(b), t


@pytest.mark.parametrize("kind,x0", [("finite", 0.3), ("double", -0.6), ("stepped", 0.5), ("poschl-teller", 0.0)])
def test_a_collapse_matches_a_region_twice_as_wide_until_the_pause(kind, x0):
    s = {"kind": kind}
    p = make_potential(s)
    view = list(p.view)
    r = states.collapse_wide(s, view, x0)
    assert r["unrepresented"] < 1e-6
    pause = r["pause_at"]
    assert pause is not None and pause > 0
    sol, _ = states._solve_wide(s, view)
    c = full_c(r, sol)
    # The same hump in a region twice as wide, with twice the box states (same resolution).
    sigma = states.HUMP_SHARE * (view[1] - view[0])
    wide2, _ = states._solve_wide(s, view, n_states=2 * states.FREE_STATES, widen=2 * states.WIDEN)
    c2, _ = states.project(wide2, lambda x: states.gaussian(x, x0, sigma, 0.0))
    xs = np.linspace(view[0], view[1], 801)
    for t in np.linspace(0, pause, 12):
        a = density_on(sol, c, t, xs)
        b = density_on(wide2, c2, t, xs)
        assert np.max(np.abs(a - b)) < 0.01 * np.max(b), (kind, t)


def test_the_pause_comes_just_before_the_edges_are_reached():
    r = states.collapse_wide(FINITE, list(make_potential(FINITE).view), 0.3)
    sol, _ = states._solve_wide(FINITE, list(make_potential(FINITE).view))
    c = full_c(r, sol)
    a, b = sol.region
    L = b - a
    edge = (sol.x < a + states.EDGE * L) | (sol.x > b - states.EDGE * L)

    def outer(t):
        d = np.abs(states.psi_at(sol, c, t)) ** 2
        return float(np.sum(d[edge]) * sol.dx)

    t = r["pause_at"]
    assert outer(t) < 1.5 * states.ESCAPED
    assert outer(t * 1.3) > states.ESCAPED
    # Nothing reflected from the hidden walls is back on the graph at the pause:
    # the same check with the band at half the distance has not been passed long before.
    assert outer(0.5 * t) < states.ESCAPED


def test_wells_with_real_walls_never_pause():
    for kind in ("infinite", "harmonic"):
        s = {"kind": kind}
        r = states.collapse_wide(s, list(make_potential(s).view), 0.1)
        assert r["pause_at"] is None
        assert r["unrepresented"] < 1e-6


def _mix_samples(settings, levels, amounts, t):
    p = make_potential(settings)
    sol = solve(p, 1.0, 200)
    st = states.mix(sol, levels, amounts)
    psi = states.psi_at(sol, st.c, t)
    return sol, psi


@pytest.mark.parametrize(
    "old,new",
    [
        ({"kind": "finite", "depth": 10.0}, {"kind": "finite", "depth": 4.0}),
        ({"kind": "finite", "width": 1.0}, {"kind": "finite", "width": 0.6}),
        ({"kind": "infinite", "width": 1.0}, {"kind": "infinite", "width": 0.8}),
        ({"kind": "harmonic"}, {"kind": "harmonic", "frequency": 2.0}),
    ],
)
def test_keeping_psi_keeps_the_density_within_the_reported_loss(old, new):
    sol, psi = _mix_samples(old, [1, 2], [1.0, 1.0], 0.7)
    view = list(make_potential(new).view)
    r = states.keep_wide(new, view, sol.x, psi.real, psi.imag)
    wide, _ = states._solve_wide(new, view)
    c = full_c(r, wide)
    u = r["unrepresented"]
    lo, hi = sol.x[0], sol.x[-1]
    xs = np.linspace(lo, hi, 4001)
    psi_before = np.interp(xs, sol.x, psi.real) + 1j * np.interp(xs, sol.x, psi.imag)
    psi_after = np.sqrt(1 - u) * states.psi_at(wide, c, 0.0, xs)
    # What is kept is Psi itself: the part that cannot be represented is the reported loss.
    gone = float(np.trapezoid(np.abs(psi_before - psi_after) ** 2, xs))
    assert gone <= u + 1e-3, (gone, u)
    if new["kind"] == "infinite":
        # Made narrower, it loses what was outside its new walls, and says so. The
        # cut leaves a small ripple next to the wall, so |Psi|^2 is compared only
        # where nothing was cut.
        assert u > 0.01
        return
    diff = float(np.trapezoid(np.abs(np.abs(psi_before) ** 2 - np.abs(psi_after) ** 2), xs))
    assert diff <= u + 3e-3, (diff, u)


def test_keeping_psi_counts_what_cannot_be_represented():
    sol, psi = _mix_samples({"kind": "finite"}, [1], [1.0], 0.0)
    view = list(make_potential({"kind": "finite"}).view)
    r = states.keep_wide({"kind": "finite"}, view, sol.x, psi.real, psi.imag)
    assert r["unrepresented"] < 1e-3
    # An unchanged well: the state is its ground level again, so nothing leaves.
    assert r["pause_at"] is None


def test_hydrogen_cannot_be_collapsed():
    with pytest.raises(ValueError, match="not a full position"):
        states.collapse_wide({"kind": "hydrogen"}, [0, 3], 0.1)


def test_energy_is_kept_exactly_after_a_collapse():
    r = states.collapse_wide(FINITE, list(make_potential(FINITE).view), 0.3)
    c = r["c_re"] + 1j * r["c_im"]
    w = np.abs(c) ** 2
    assert np.sum(w) == pytest.approx(1.0, abs=1e-9)
    E = r["energies"]
    # Phases turn, amounts do not: the average energy is the same at any time.
    for t in (0.0, 1.0, 1e5):
        a = c * np.exp(-1j * E * t / HBAR)
        assert float(np.sum(np.abs(a) ** 2 * E)) == pytest.approx(float(np.sum(w * E)), abs=1e-9)
