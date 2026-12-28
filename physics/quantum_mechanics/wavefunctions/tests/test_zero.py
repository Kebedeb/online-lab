"""The finite, stepped, double and several wells measure energy from the
well's floor. Moving the zero must only add a constant to every energy:
level spacings, wavefunctions and the number of levels stay as they were
with the old zero (the surroundings at 0 eV)."""

from dataclasses import replace

import numpy as np
import pytest

from potentials import make_potential
from solver import ACCURATE, QUICK, solve, states_for, ACCURATE_MOST

CASES = [
    ({"kind": "finite", "width": 1.0, "depth": 10.0}, 10.0),
    ({"kind": "finite", "width": 0.6, "depth": 10.0}, 10.0),
    ({"kind": "finite", "width": 3.0, "depth": 2.0, "mass": 0.3}, 2.0),
    ({"kind": "stepped", "width": 2.0, "depth_left": 10.0, "depth_right": 5.0, "step_at": 0.5}, 10.0),
    ({"kind": "stepped", "width": 1.5, "depth_left": 3.0, "depth_right": 12.0, "step_at": 0.3}, 12.0),
    ({"kind": "double", "width": 1.0, "depth": 10.0, "separation": 1.2}, 10.0),
    ({"kind": "double", "width": 0.5, "depth": 20.0, "separation": 4.0, "mass": 2.0}, 20.0),
    ({"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6}, 10.0),
    ({"kind": "several", "count": 4, "width": 0.4, "depth": 10.0, "spacing": 0.6, "field": 2.0}, 10.0),
    ({"kind": "several", "count": 3, "width": 0.5, "depth": 8.0, "spacing": 1.0, "field": -1.5}, 8.0),
]


def _old_zero(p, shift):
    """The same potential with the surroundings at 0 eV, as before."""
    return replace(p, V=lambda x, V=p.V: V(x) - shift, limit=p.limit - shift)


@pytest.mark.parametrize("settings, shift", CASES, ids=lambda c: c["kind"] if isinstance(c, dict) else "")
def test_moving_the_zero_changes_nothing_but_the_energies(settings, shift):
    s = dict(settings)
    mass = s.pop("mass", 1.0)
    new = make_potential({**s, "mass": mass})
    old = _old_zero(new, shift)
    for base in (QUICK, ACCURATE):
        n = states_for(new, mass, base, ACCURATE_MOST)
        assert n == states_for(old, mass, base, ACCURATE_MOST)
        a = solve(new, mass, n)
        b = solve(old, mass, n)
        np.testing.assert_array_equal(a.bound, b.bound)
        np.testing.assert_array_equal(a.resolved, b.resolved)
        k = int(a.bound.sum())
        assert k > 0
        np.testing.assert_allclose(a.energies - shift, b.energies, atol=1e-9 * max(1.0, shift))
        np.testing.assert_allclose(np.diff(a.energies[:k]), np.diff(b.energies[:k]), atol=1e-9 * max(1.0, shift))
        np.testing.assert_allclose(a.psi[:k], b.psi[:k], atol=1e-8)


@pytest.mark.parametrize("settings, shift", CASES, ids=lambda c: c["kind"] if isinstance(c, dict) else "")
def test_the_floor_is_zero(settings, shift):
    p = make_potential(settings)
    x = np.linspace(*p.region, 20001)
    V = p.V(x)
    if settings.get("field", 0.0) == 0.0:
        assert V.min() == pytest.approx(0.0, abs=1e-12)
        assert p.limit == pytest.approx(shift)
    else:
        # With a field, the floor line through the center is at 0 eV: V = F x there.
        F = settings["field"]
        inside = V < shift + F * x - 1e-9
        np.testing.assert_allclose(V[inside], F * x[inside], atol=1e-12)
