"""States built from levels, their motion in time, and measurements."""

import numpy as np
import pytest

import exact
import states
from potentials import make_potential
from solver import solve
from units import HBAR, HBAR2_2M, PLANCK


@pytest.fixture(scope="module")
def well():
    return solve(make_potential({"kind": "finite", "width": 1.0, "depth": 10.0}))


def density_at(sol, c, t):
    return np.abs(states.psi_at(sol, c, t)) ** 2


def test_a_single_level_keeps_its_density_still(well):
    st = states.mix(well, [2], [1.0])
    d0 = density_at(well, st.c, 0.0)
    for t in (0.3, 7.0, 1234.5):
        np.testing.assert_allclose(density_at(well, st.c, t), d0, atol=1e-12)
    # ...while its real and imaginary parts rotate.
    psi = states.psi_at(well, st.c, 0.5)
    assert np.max(np.abs(psi.imag)) > 0.1


def test_two_levels_repeat_after_h_over_their_gap(well):
    st = states.mix(well, [1, 2], [1.0, 1.0])
    period = PLANCK / (well.energies[1] - well.energies[0])
    d0 = density_at(well, st.c, 0.0)
    np.testing.assert_allclose(density_at(well, st.c, period), d0, atol=1e-10)
    np.testing.assert_allclose(density_at(well, st.c, 7 * period), d0, atol=1e-9)
    # Half a period later it has sloshed to the other side.
    assert np.max(np.abs(density_at(well, st.c, period / 2) - d0)) > 0.1
    x0 = states.average_position(well, st.c, 0.0)
    xh = states.average_position(well, st.c, period / 2)
    assert x0 == pytest.approx(-xh, abs=1e-9) and abs(x0) > 0.05


@pytest.mark.parametrize("t", [0.0, 10.0, 1e3, 1e5, 1e7])
def test_total_probability_stays_one(well, t):
    st = states.mix(well, [1, 2, 3, 5], [1.0, 0.7, 0.4, 0.2], [0.0, 1.0, 2.0, 3.0])
    assert states.total_probability(well, st.c, t) == pytest.approx(1.0, abs=1e-10)
    pk = states.packet(well, {"x": 0.1, "width": 0.15, "energy": 2.0, "direction": 1})
    assert states.total_probability(well, pk.c, t) == pytest.approx(1.0, abs=1e-10)


def test_mix_is_normalized_and_reports_dropped_levels(well):
    n_bound = int(well.bound.sum())  # 6
    st = states.mix(well, [1, 2], [3.0, 4.0], [0.0, np.pi / 2])
    assert np.sum(np.abs(st.c) ** 2) == pytest.approx(1.0, abs=1e-14)
    assert abs(st.c[0]) == pytest.approx(0.6) and st.c[1] == pytest.approx(0.8j)
    assert st.unrepresented == 0 and st.dropped == []
    part = states.mix(well, [1, n_bound + 1], [1.0, 1.0])
    assert part.dropped == [n_bound + 1]
    assert part.unrepresented == pytest.approx(0.5)
    assert abs(part.c[0]) == pytest.approx(1.0)
    with pytest.raises(ValueError, match="None of the levels"):
        states.mix(well, [n_bound + 1], [1.0])
    assert states.average_energy(well, st.c) == pytest.approx(0.36 * well.energies[0] + 0.64 * well.energies[1])


def test_packet_moves_at_its_group_velocity():
    sol = solve(make_potential({"kind": "empty", "view": 4.0}), n_states=400)
    st = states.packet(sol, {"x": -2.0, "width": 0.6, "energy": 2.0, "direction": 1})
    assert st.unrepresented < 1e-6 and st.unresolved < 1e-6
    v = 2 * HBAR2_2M * np.sqrt(2.0 / HBAR2_2M) / HBAR  # dE/d(hbar k)
    for t in (0.0, 1.0, 2.0):
        assert states.average_position(sol, st.c, t) == pytest.approx(-2.0 + v * t, abs=2e-3)


def test_packet_meets_a_barrier():
    """5 eV, 1.2 nm wide (standard deviation of |Psi|^2), barrier 6 eV high and 0.2 nm wide."""
    want = exact.packet_transmission(5.0, 1.2, 6.0, 0.2)
    assert want == pytest.approx(0.276, abs=0.001)
    # 600 box states over 36 nm: well beyond what is needed (see the next test).
    sol = solve(make_potential({"kind": "barrier", "height": 6.0, "width": 0.2, "view": 6.0}), n_states=600)
    st = states.packet(sol, {"x": -4.0, "width": 1.2, "energy": 5.0, "direction": 1})
    assert st.unrepresented < 1e-6 and st.unresolved < 1e-3
    v = 2 * HBAR2_2M * np.sqrt(5.0 / HBAR2_2M) / HBAR
    t = 8.0 / v  # the packet's center has traveled 8 nm: well past the barrier
    passed = states.probability_between(sol, st.c, t, 0.1, sol.region[1])
    reflected = states.probability_between(sol, st.c, t, sol.region[0], -0.1)
    assert passed == pytest.approx(0.276, abs=0.003)
    assert passed == pytest.approx(want, abs=0.003)
    # The rest (about 0.04%) is still inside the barrier at this moment.
    assert passed + reflected == pytest.approx(1.0, abs=1e-3)


@pytest.mark.parametrize("n_states, good", [(150, False), (200, True), (300, True), (400, True)])
def test_unresolved_share_tells_whether_the_barrier_result_is_right(n_states, good):
    """A 24 nm region (view 4 nm, the same distance again on each side), the
    packet starting at -7 nm, read after 10 fs: an independent check of the
    same method found 0.274 with 300 box states. Whenever the state reports
    almost nothing unresolved, the chance of passing is within 0.003 of exact;
    when it is wrong, the state says so."""
    want = exact.packet_transmission(5.0, 1.2, 6.0, 0.2)
    sol = solve(make_potential({"kind": "barrier", "height": 6.0, "width": 0.2, "view": 4.0}), n_states=n_states)
    assert sol.region == (-12.0, 12.0)
    st = states.packet(sol, {"x": -7.0, "width": 1.2, "energy": 5.0, "direction": 1})
    passed = states.probability_between(sol, st.c, 10.0, 0.1, sol.region[1])
    if good:
        assert st.unresolved < 1e-3
        assert passed == pytest.approx(want, abs=0.003)
    else:
        assert st.unresolved > 0.5
        assert abs(passed - want) > 0.005
    if n_states == 300:
        assert passed == pytest.approx(0.274, abs=0.001)


def test_too_few_box_states_are_reported():
    """A view of +-10 nm makes a 60 nm region (the view's width again on each
    side). 200 box states there reach only 10.5 /nm, below the 11.5 /nm of a
    5 eV electron, so the packet cannot be held at all. (The step 1 report
    called this "200 states over a 20 nm region": it is 60 nm.)"""
    sol = solve(make_potential({"kind": "barrier", "height": 6.0, "width": 0.2, "view": 10.0}), n_states=200)
    assert sol.region == (-30.0, 30.0)
    st = states.packet(sol, {"x": -6.0, "width": 1.2, "energy": 5.0, "direction": 1})
    assert st.unrepresented > 0.9


def test_two_packets_interfere():
    sol = solve(make_potential({"kind": "empty", "view": 6.0}), n_states=400)
    a = {"x": -2.0, "width": 0.4, "energy": 1.0, "direction": 1, "amount": 1.0, "phase": 0.0}
    b = {"x": 2.0, "width": 0.4, "energy": 1.0, "direction": -1, "amount": 1.0, "phase": 0.0}
    st = states.two_packets(sol, a, b)
    assert st.unrepresented < 1e-6
    v = 2 * HBAR2_2M * np.sqrt(1.0 / HBAR2_2M) / HBAR
    t = 2.0 / v  # they meet in the middle
    x = sol.x[sol.i0 : sol.i1]
    d = density_at(sol, st.c, t)[sol.i0 : sol.i1]
    mid = np.abs(x) < 0.5
    # Fringes: the density goes nearly to zero between bright bands.
    assert np.min(d[mid]) < 0.05 * np.max(d[mid])
    # Opposite phase: the middle point goes dark instead of bright.
    st2 = states.two_packets(sol, a, {**b, "phase": np.pi})
    d2 = density_at(sol, st2.c, t)[sol.i0 : sol.i1]
    i0 = np.argmin(np.abs(x))
    assert d2[i0] < 0.01 * d[i0]


def test_keep_psi_with_an_unchanged_potential_changes_nothing(well):
    st = states.mix(well, [1, 2, 3], [1.0, 0.5, 0.25], [0.0, 1.0, 2.0])
    same = solve(make_potential({"kind": "finite", "width": 1.0, "depth": 10.0}))
    kept = states.carry(well, st.c, 0.0, same)
    np.testing.assert_allclose(kept.c, st.c, atol=1e-12)
    assert kept.unrepresented < 1e-12
    # At a later time, the kept amounts carry the phases built up so far.
    t = 3.7
    kept = states.carry(well, st.c, t, same)
    np.testing.assert_allclose(kept.c, st.c * np.exp(-1j * well.energies * t / HBAR), atol=1e-12)


def test_keep_psi_into_a_changed_potential(well):
    st = states.mix(well, [1], [1.0])
    deeper = solve(make_potential({"kind": "finite", "width": 1.0, "depth": 20.0}))
    kept = states.carry(well, st.c, 0.0, deeper)
    # The same wavefunction, now a mix of the deeper well's levels.
    np.testing.assert_allclose(
        density_at(deeper, kept.c, 0.0)[deeper.i0 : deeper.i1],
        np.interp(deeper.x[deeper.i0 : deeper.i1], well.x, density_at(well, st.c, 0.0)),
        atol=1e-6,
    )
    assert 0.9 < abs(kept.c[0]) ** 2 < 1.0


def test_collapse_is_a_narrow_packet_at_the_result(well):
    st = states.collapse(well, 0.2)
    assert states.average_position(well, st.c, 0.0) == pytest.approx(0.2, abs=1e-3)
    assert st.unrepresented < 1e-6
    x = well.x[well.i0 : well.i1]
    d = density_at(well, st.c, 0.0)[well.i0 : well.i1]
    width = np.sqrt(np.trapezoid((x - 0.2) ** 2 * d, x))
    assert width == pytest.approx(states.COLLAPSE_WIDTH, rel=0.02)


def test_measurements_follow_the_density(well):
    st = states.mix(well, [1, 2, 3], [1.0, 1.0, 1.0], [0.0, 0.5, 1.0])
    t = 0.8
    samples = states.measure(well, st.c, t, 100_000, seed=7)
    assert np.array_equal(samples, states.measure(well, st.c, t, 100_000, seed=7)), "same seed, same results"
    assert not np.array_equal(samples, states.measure(well, st.c, t, 100_000, seed=8))
    edges = np.linspace(-1.2, 1.2, 41)
    counts, _ = np.histogram(samples, bins=edges)
    p = np.array([states.probability_between(well, st.c, t, a, b) for a, b in zip(edges[:-1], edges[1:])])
    expected = p * samples.size
    use = expected > 20
    chi2 = np.sum((counts[use] - expected[use]) ** 2 / expected[use])
    dof = int(use.sum()) - 1
    # Chi-squared within 4 standard deviations of its mean (dof, spread sqrt(2 dof)).
    assert abs(chi2 - dof) < 4 * np.sqrt(2 * dof), f"chi2 = {chi2:.1f} for {dof} degrees of freedom"
    # Nothing lands outside the region.
    assert np.all((samples >= well.region[0]) & (samples <= well.region[1]))
    assert np.mean(samples) == pytest.approx(states.average_position(well, st.c, t), abs=4 * np.std(samples) / np.sqrt(samples.size))


def test_region_probability(well):
    st = states.mix(well, [1], [1.0])
    assert states.probability_between(well, st.c, 0.0, -10, 10) == pytest.approx(1.0, abs=1e-12)
    assert states.probability_between(well, st.c, 0.0, -10, 0) == pytest.approx(0.5, abs=1e-6)
    inside = states.probability_between(well, st.c, 0.0, -0.5, 0.5)
    assert 0.9 < inside < 1.0  # a little leaks out of a finite well
