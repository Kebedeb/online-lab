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
    np.testing.assert_allclose(sol.energies[:5] + 10.0, want[:5], atol=5e-4)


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
    e = sol.energies + 10.0  # from the bottom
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


def test_quick_solve_of_eight_wells():
    """The lowest band (the 8 levels near 1.3 to 1.4 eV) is within 0.01 eV.
    Higher levels are not: 100 box states over this region miss the second
    band by about 0.023 eV and the top level by about 0.034 eV (reported in
    report.md; the accurate solve is within 0.004 eV of 800 box states)."""
    settings = {"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6}
    quick = levels(settings, n_states=100)
    accurate = levels(settings)
    n = int(accurate.bound.sum())
    assert int(quick.bound.sum()) == n
    np.testing.assert_allclose(quick.energies[:8], accurate.energies[:8], atol=0.01)
    np.testing.assert_allclose(quick.energies[:n], accurate.energies[:n], atol=0.04)
