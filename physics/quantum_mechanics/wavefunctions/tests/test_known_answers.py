"""Energies against exact answers, with 200 box states (the accurate solve)."""

import numpy as np
import pytest

import exact
from potentials import make_potential, particle_mass
from solver import ACCURATE, solve


def levels(settings, n_states=ACCURATE):
    return solve(make_potential(settings), particle_mass(settings), n_states)


def test_infinite_well():
    sol = levels({"kind": "infinite", "width": 1.0})
    want = exact.infinite_well(1.0, np.arange(1, 6))
    np.testing.assert_allclose(sol.energies[:5], want, atol=1e-4)


def test_finite_well_from_its_bottom():
    sol = levels({"kind": "finite", "width": 1.0, "depth": 10.0})
    want = exact.finite_well_from_bottom(1.0, 10.0)
    assert int(sol.bound.sum()) == len(want)  # 6 bound levels
    np.testing.assert_allclose(sol.energies[:5], want[:5], atol=5e-4)  # the floor is 0 eV


def test_harmonic_oscillator():
    sol = levels({"kind": "harmonic", "k": 8.0})
    want = exact.harmonic(8.0, np.arange(6))
    assert want[0] == pytest.approx(0.3904, abs=1e-4)
    np.testing.assert_allclose(sol.energies[:6], want, atol=2e-4)


def test_v_shaped_well():
    sol = levels({"kind": "v-shaped", "slope": 10.0})
    np.testing.assert_allclose(sol.energies[:4], exact.v_shaped(10.0, 4), atol=5e-4)


def test_morse_has_exactly_its_bound_levels():
    sol = levels({"kind": "morse", "depth": 5.0, "a": 4.0})
    want = exact.morse(5.0, 4.0)
    assert len(want) == 3
    assert int(sol.bound.sum()) == 3, "and no more"
    np.testing.assert_allclose(sol.energies[:3], want, atol=5e-4)


def test_poschl_teller():
    sol = levels({"kind": "poschl-teller", "lam": 6.0, "a": 2.5})
    want = exact.poschl_teller(6.0, 2.5)
    np.testing.assert_allclose(sol.energies[:5], want[:5], atol=5e-4)
    # lambda = 6 has a sixth bound level, just below zero, which is found too.
    assert int(sol.bound.sum()) == 6
    assert sol.energies[5] == pytest.approx(want[5], abs=5e-4)


def test_hydrogen_l0():
    sol = levels({"kind": "hydrogen", "l": 0})
    want = exact.hydrogen([1, 2, 3, 4])
    assert int(sol.bound.sum()) == 4, "only levels that fit well inside the region"
    assert sol.energies[0] == pytest.approx(want[0], abs=0.025)
    np.testing.assert_allclose(sol.energies[1:4], want[1:], atol=0.005)


def test_hydrogen_l1():
    sol = levels({"kind": "hydrogen", "l": 1})
    want = exact.hydrogen([2, 3, 4])
    assert int(sol.bound.sum()) == 3
    np.testing.assert_allclose(sol.energies[:3], want, atol=0.002)


def test_mass_scales_the_levels():
    # Heavier particle: levels of an infinite well go down as 1/m.
    light = levels({"kind": "infinite", "width": 1.0, "mass": 1.0})
    heavy = levels({"kind": "infinite", "width": 1.0, "mass": 4.0})
    np.testing.assert_allclose(heavy.energies[:5], light.energies[:5] / 4, rtol=1e-9)
    np.testing.assert_allclose(heavy.energies[:5], exact.infinite_well(1.0, np.arange(1, 6), 4.0), atol=1e-4)


def test_double_well_splitting_shrinks_with_distance():
    def split(sep):
        sol = levels({"kind": "double", "width": 1.0, "depth": 10.0, "separation": sep})
        return sol.energies[1] - sol.energies[0]

    s12 = split(1.2)
    assert s12 == pytest.approx(0.0053, abs=3e-4)
    splits = [split(s) for s in (1.2, 1.3, 1.4, 1.6)]
    assert all(a > b > 0 for a, b in zip(splits, splits[1:]))


def test_eight_wells_make_a_band():
    sol = levels({"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6})
    e = sol.energies  # measured from the floor
    assert e[0] == pytest.approx(1.303, abs=2e-3)
    assert e[7] == pytest.approx(1.411, abs=2e-3)
    assert e[8] == pytest.approx(4.92, abs=0.02)
    assert e[7] - e[0] < 0.2 < e[8] - e[7]


@pytest.mark.parametrize(
    "settings",
    [
        {"kind": "finite", "width": 1.0, "depth": 10.0},
        {"kind": "double", "width": 1.0, "depth": 10.0, "separation": 1.2},
    ],
)
def test_quick_solve_is_close_to_accurate(settings):
    quick = levels(settings, n_states=100)
    accurate = levels(settings)
    n = int(accurate.bound.sum())
    assert int(quick.bound.sum()) == n
    np.testing.assert_allclose(quick.energies[:n], accurate.energies[:n], atol=0.01)


@pytest.mark.parametrize(
    "settings",
    [
        {"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6},
        {"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6, "field": 2.0},
        {"kind": "several", "count": 4, "width": 0.6, "depth": 10.0, "spacing": 0.9},
        {"kind": "several", "count": 8, "width": 1.0, "depth": 10.0, "spacing": 1.5, "field": -2.0},
        {"kind": "several", "count": 3, "width": 0.2, "depth": 5.0, "spacing": 0.3, "field": 5.0},
    ],
)
def test_quick_solve_of_several_wells(settings):
    """The quick solve of several wells uses 150 box states (api.QUICK_FOR):
    every level within 0.01 eV of the accurate solve. With 100, the second
    band of eight wells was 0.023 eV off and the top level 0.034 eV."""
    import api

    potential = make_potential(settings)
    quick = levels(settings, n_states=api._n_states("quick", potential, 1.0))
    accurate = levels(settings)
    assert quick.n_states >= 150
    n = min(int(accurate.bound.sum()), int(quick.bound.sum()))
    if settings.get("field", 0.0) == 0.0:
        assert int(accurate.bound.sum()) == int(quick.bound.sum())
    else:
        # Tilted wells have no true bound levels; the count may differ by the
        # one level whose tail reaches the low wall.
        assert abs(int(accurate.bound.sum()) - int(quick.bound.sum())) <= 1
    np.testing.assert_allclose(quick.energies[:n], accurate.energies[:n], atol=0.01)


def test_deep_levels_are_not_cut_off_by_ripple():
    """In a quick solve the far tails of deep levels carry a ripple of about
    1e-6 from summing box states. It must not count as touching the walls:
    before the wall-reach test, this quick solve stopped at 28 bound levels
    of 41, at a level 5.3 eV below the rim."""
    settings = {"kind": "several", "count": 8, "width": 1.0, "depth": 10.0, "spacing": 1.5}
    quick = levels(settings, n_states=150)
    accurate = levels(settings)
    assert abs(int(quick.bound.sum()) - int(accurate.bound.sum())) <= 1
    assert int(accurate.bound.sum()) >= 40


# ------------------------------------------------- finite well: every bound level

#: Every level at least this far below the rim (eV) is found, at any width,
#: depth and mass in range. Measured: levels are lost only when they are less
#: than about 0.012 eV below the rim (when kappa times the margin is below
#: about 0.9; see potentials._margin).
GUARANTEED_GAP = 0.015


def exact_count(width, depth, mass):
    """ceil(w sqrt(2 m V0) / (pi hbar)), with hbar^2/2m_e = HBAR2_2M."""
    from units import HBAR2_2M

    return int(np.ceil(width * np.sqrt(mass * depth / HBAR2_2M) / np.pi))


def test_a_level_near_the_rim_is_kept():
    """A 0.6 nm, 10 eV well has 4 bound levels: 0.7155, 2.8214, 6.1486 and
    9.8672 eV above its bottom. The 4th is 0.133 eV below the rim; its tail
    reaches the region's walls, and an earlier rule dropped it for that."""
    import api

    want = exact.finite_well_from_bottom(0.6, 10.0)
    np.testing.assert_allclose(want, [0.7155, 2.8214, 6.1486, 9.8672], atol=1e-4)
    for quality in ("quick", "accurate"):
        r = api.solve({"kind": "finite", "width": 0.6, "depth": 10.0, "quality": quality})
        assert r["bound"] == 4
        np.testing.assert_allclose(np.asarray(r["energies"][:4]), want, atol=0.003)


def _random_wells(count, seed):
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(count):
        w = float(np.exp(rng.uniform(np.log(0.1), np.log(10.0))))
        d = float(np.exp(rng.uniform(np.log(0.1), np.log(50.0))))
        m = float(np.exp(rng.uniform(np.log(0.1), np.log(10.0))))
        out.append((round(w, 4), round(d, 4), round(m, 4)))
    return out


# Random wells over the whole range, plus near-rim and many-level corners.
WELLS = _random_wells(80, 7) + [
    (0.6, 10.0, 1.0),
    (0.1, 0.1, 0.1),
    (10.0, 50.0, 10.0),
    (0.1, 50.0, 10.0),
    (0.1, 50.0, 0.1),
    (2.0, 0.1, 10.0),
    (1.0, 10.0, 1.0),
]


@pytest.mark.parametrize("quality", ["quick", "accurate"])
@pytest.mark.parametrize("width, depth, mass", WELLS)
def test_finite_well_has_its_exact_number_of_levels(quality, width, depth, mass):
    """The number of bound levels matches ceil(w sqrt(2 m V0) / (pi hbar)),
    for quick and accurate solves. Two exceptions, both visible to the page:
    a level within GUARANTEED_GAP of the rim may be missing, and a well with
    more levels than the most box states can resolve says so (complete is
    False) and then never reports more levels than it has."""
    import api

    settings = {"kind": "finite", "width": width, "depth": depth, "mass": mass, "quality": quality}
    r = api.solve(settings)
    want = exact_count(width, depth, mass)
    energies = exact.finite_well_from_bottom(width, depth, mass)
    assert len(energies) == want
    top_gap = depth - energies[-1]
    assert r["bound"] <= want
    if r["complete"]:
        if top_gap >= GUARANTEED_GAP:
            assert r["bound"] == want, f"top level {top_gap:.4f} eV below the rim"
        else:
            assert r["bound"] >= want - 1
    else:
        assert want > 25  # only wells with many levels run out of box states
