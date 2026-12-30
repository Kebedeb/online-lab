"""The levels themselves: normalized, orthogonal, with the right number of nodes,
and with a sign that does not flip while a setting is dragged."""

import numpy as np
import pytest

from potentials import KINDS, make_potential
from solver import nodes, solve
from units import HBAR2_2M

CASES = [
    {"kind": "infinite", "width": 1.0},
    {"kind": "finite", "width": 1.0, "depth": 10.0},
    {"kind": "stepped", "width": 2.0, "depth_left": 10.0, "depth_right": 4.0},
    {"kind": "harmonic", "k": 8.0},
    {"kind": "v-shaped", "slope": 10.0},
    {"kind": "morse", "depth": 5.0, "a": 4.0},
    {"kind": "poschl-teller", "lam": 6.0, "a": 2.5},
    {"kind": "double", "width": 1.0, "depth": 10.0, "separation": 1.2},
    {"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6},
    {"kind": "several", "count": 3, "width": 0.5, "depth": 8.0, "spacing": 0.9, "field": 2.0},
    {"kind": "hydrogen", "l": 0},
    {"kind": "hydrogen", "l": 2},
    {"kind": "drawn", "points": [[0, 0], [1, -5], [2, -5], [2, 3], [3, 0]]},
]


def test_every_kind_is_covered():
    kinds = {c["kind"] for c in CASES} | {"barrier", "step", "two-barriers", "empty", "open-well"}  # the open kinds: tests/test_moving.py
    assert kinds == set(KINDS)


@pytest.mark.parametrize("settings", CASES, ids=lambda s: s["kind"])
def test_normalized_and_orthogonal(settings):
    sol = solve(make_potential(settings), n_states=200)
    x = sol.x[sol.i0 : sol.i1]
    psi = sol.psi[:, sol.i0 : sol.i1]
    overlap = np.trapezoid(psi[:, None, :] * psi[None, :, :], x, axis=2)
    np.testing.assert_allclose(overlap, np.eye(sol.n_states), atol=1e-10)
    # Zero outside the region, where the walls are.
    assert np.all(sol.psi[:, : sol.i0] == 0) and np.all(sol.psi[:, sol.i1 :] == 0)
    assert np.all(np.isinf(sol.V[: sol.i0])) and np.all(np.isinf(sol.V[sol.i1 :]))


# Tilted wells are left out: even a 0.2 eV/nm tilt puts each level almost
# entirely in one well, and its lobes in the others are 1e-5 to 1e-6 of its
# peak, as small as the ripple the sum of box states leaves in far tails. Its
# nodes are there, but cannot be counted reliably.
@pytest.mark.parametrize("settings", [c for c in CASES if not c.get("field")], ids=lambda s: s["kind"])
def test_level_n_has_n_minus_1_nodes(settings):
    sol = solve(make_potential(settings), n_states=200)
    n_bound = int(sol.bound.sum())
    assert n_bound >= 1
    for n in range(min(n_bound, 12)):
        assert nodes(sol.psi[n], sol.i0, sol.i1) == n, f"level {n + 1}"


@pytest.mark.parametrize(
    "kind, name, values",
    [
        ("finite", "depth", np.linspace(4.0, 12.0, 41)),
        ("finite", "width", np.linspace(0.6, 2.0, 41)),
        ("double", "separation", np.linspace(1.1, 2.5, 41)),
        ("harmonic", "k", np.linspace(2.0, 20.0, 41)),
    ],
)
def test_signs_do_not_flip_while_dragging(kind, name, values):
    """No level comes back negated (overlap near -1) after a small change.

    Levels whose energy is within 1e-3 eV of a neighbor are allowed to swap or
    mix with it: when wells are far apart, the splitting is smaller than the
    solve's own error, and which of the two is lower is not determined.
    Levels well apart from their neighbors must keep their shape (overlap > 0.5).
    """
    base = {"kind": kind, "width": 1.0, "depth": 10.0, "separation": 1.2, "k": 8.0}
    prev = None
    for v in values:
        sol = solve(make_potential({**base, name: float(v)}), n_states=100)
        # The first 4 levels, on positions every setting covers.
        x = np.linspace(-1.5, 1.5, 301)
        now = sol.box_states(x) @ sol.vectors[:, :4]
        now /= np.linalg.norm(now, axis=0)
        e = sol.energies[:5]
        gap = np.minimum(np.diff(e, prepend=-np.inf)[:4], np.diff(e)[:4])
        if prev is not None:
            overlap = np.sum(now * prev[0], axis=0)
            assert np.all(overlap > -0.5), f"a level flipped sign at {name} = {v}"
            apart = (gap > 1e-3) & (prev[1] > 1e-3)
            assert np.all(overlap[apart] > 0.5), f"a level changed abruptly at {name} = {v}"
        prev = (now, gap)


def test_infinite_well_walls_are_the_well_not_the_graph():
    sol = solve(make_potential({"kind": "infinite", "width": 1.0}))
    a, b = sol.potential.region
    va, vb = sol.potential.view
    assert (a, b) == (-0.5, 0.5)
    assert va < a and vb > b  # the graph shows the walls
    assert int(sol.bound.sum()) == sol.n_states  # every level of an infinite well is bound


def test_settings_outside_their_limits_are_refused():
    with pytest.raises(ValueError, match="The width must be between 0.1 and 10 nm"):
        make_potential({"kind": "finite", "width": 50, "depth": 10})
    with pytest.raises(ValueError, match="number of wells must be between 1 and 8"):
        make_potential({"kind": "several", "count": 9})
    with pytest.raises(ValueError, match="overlap"):
        make_potential({"kind": "double", "width": 1.0, "separation": 0.5})
    with pytest.raises(ValueError, match="Unknown potential"):
        make_potential({"kind": "nope"})
    with pytest.raises(ValueError, match="mass"):
        make_potential({"kind": "finite", "mass": 0})


def test_several_wells_from_one_to_eight():
    for n in range(1, 9):
        sol = solve(make_potential({"kind": "several", "count": n, "width": 0.4, "depth": 10, "spacing": 0.6}), n_states=100)
        # Each well holds one level below about 2 eV above the floor: n of them.
        assert int(np.sum(sol.energies < 2.0)) == n


@pytest.mark.parametrize("settings", CASES[:6], ids=lambda s: s["kind"])
def test_fast_sums_match_the_direct_products(settings):
    """The FFT forms of H and of the levels on the grid give the same numbers
    as multiplying out the sampled box states."""
    from solver import CELLS_PER_STATE, cell_values, grid, hamiltonian, on_grid

    p = make_potential(settings)
    N = 60
    a, b = p.region
    L = b - a
    M = CELLS_PER_STATE * N
    mid, Vc = cell_values(p, a, b, M)
    k = np.arange(1, N + 1)
    phi = np.sqrt(2 / L) * np.sin(np.outer(mid - a, k) * (np.pi / L))
    direct = (phi.T * (Vc * (L / M))) @ phi
    direct[np.diag_indices(N)] += HBAR2_2M * (k * np.pi / L) ** 2
    H = hamiltonian(p, 1.0, N)
    np.testing.assert_allclose(H, direct, atol=1e-11 * max(1.0, np.max(np.abs(direct))))
    v = np.linalg.eigh(H)[1]
    x, i0, i1, _ = grid(p, N)
    sol = solve(p, n_states=N)
    np.testing.assert_allclose(on_grid(v, i1 - i0 - 1, L), (sol.box_states(x[i0:i1]) @ v).T, atol=1e-11)
