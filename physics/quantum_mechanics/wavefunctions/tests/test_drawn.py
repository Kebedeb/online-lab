"""Drawn potentials: 500 random shapes, including flat, spiky and extreme ones."""

import numpy as np
import pytest

from potentials import make_potential
from solver import solve


def random_drawing(rng, i):
    width = rng.uniform(0.5, 20.0)
    n = int(rng.integers(2, 400))
    x = np.sort(rng.uniform(0, width, n))
    x[0], x[-1] = 0.0, width
    style = i % 5
    if style == 0:  # flat
        v = np.full(n, rng.uniform(-100, 100))
    elif style == 1:  # spiky: wild values at every point
        v = rng.uniform(-100, 100, n)
    elif style == 2:  # steps: vertical jumps (repeated x)
        k = int(rng.integers(1, 8))
        cuts = np.sort(rng.uniform(0, width, k))
        levels = rng.uniform(-50, 50, k + 1)
        x = np.concatenate([[0.0], np.repeat(cuts, 2), [width]])
        v = np.repeat(levels, 2)
    elif style == 3:  # extreme: the largest allowed values, side by side
        v = np.where(rng.random(n) < 0.5, -100.0, 100.0)
    else:  # smooth with noise
        v = 20 * np.sin(rng.uniform(1, 10) * x) + rng.normal(0, 2, n)
        v = np.clip(v, -100, 100)
    return [[float(a), float(b)] for a, b in zip(x, v)]


def test_500_random_drawings_give_finite_ordered_energies():
    rng = np.random.default_rng(2026)
    for i in range(500):
        pts = random_drawing(rng, i)
        n_states = 100 if i % 2 else 200
        sol = solve(make_potential({"kind": "drawn", "points": pts}), n_states=n_states)
        e = sol.energies
        assert np.all(np.isfinite(e)), f"drawing {i}"
        assert np.all(np.diff(e) >= -1e-9), f"drawing {i}: energies out of order"
        assert np.all(np.isfinite(sol.psi)), f"drawing {i}"
        # Energies cannot go below the lowest drawn value.
        assert e[0] >= min(p[1] for p in pts) - 1e-9, f"drawing {i}"


def test_a_drawn_square_well_matches_the_ready_made_one():
    """A drawing with vertical sides inside hard walls, against an infinite well
    with a finite well inside it, solved by the ready-made finite well."""
    pts = [[-2.0, 10], [-0.5, 10], [-0.5, 0], [0.5, 0], [0.5, 10], [2.0, 10]]  # the same region, floor at 0
    drawn = solve(make_potential({"kind": "drawn", "points": pts}))
    ready = solve(make_potential({"kind": "finite", "width": 1.0, "depth": 10.0}))
    n = int(ready.bound.sum())
    np.testing.assert_allclose(drawn.energies[:n], ready.energies[:n], atol=1e-3)


@pytest.mark.parametrize(
    "points, message",
    [
        ([[0, 0]], "at least 2 points"),
        ([[1, 0], [0, 0]], "in order"),
        ([[0, 0], [0.01, 0]], "between 0.1 and 40 nm"),
        ([[0, 0], [1, 500]], "between −100 and 100 eV"),
        ([[0, 0], [1, float("nan")]], "ordinary numbers"),
        ([[0, 0, 0], [1, 1, 1]], "pair of numbers"),
    ],
)
def test_bad_drawings_are_refused_clearly(points, message):
    with pytest.raises(ValueError, match=message):
        make_potential({"kind": "drawn", "points": points})
