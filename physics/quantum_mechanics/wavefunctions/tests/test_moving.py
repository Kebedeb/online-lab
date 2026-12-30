"""The Moving particle tab: packets through open surroundings, against exact
answers.

The exact chance of getting through is the plane-wave transmission T(k)
averaged over the packet's wavenumbers. A packet whose |Psi|^2 has standard
deviation sigma has wavenumbers spread as a Gaussian of standard deviation
1 / (2 sigma) around k0. T(k) comes from a transfer matrix over pieces of
constant potential, which covers barriers, steps, wells and two barriers.

The runs use states.run_moving, which stops where the page stops: when less
than 0.5% is left on the graph, or before anything reflected from the hidden
region's ends could come back.
"""

import json
from pathlib import Path

import numpy as np
import pytest

import states
from potentials import make_potential
from states import chances, packet, run_moving, sides, solve_moving, two_packets
from units import HBAR, HBAR2_2M

SETTINGS = json.loads((Path(__file__).parent.parent / "src" / "settings.json").read_text(encoding="utf-8"))["moving"]


# ------------------------------------------------------------ exact answers


def transmission(E, pieces, mass=1.0):
    """Plane-wave transmission at kinetic energy E (eV, in the first piece)
    through `pieces`: a list of (start x, V) after the first piece, which is
    at V = 0 and comes from the left."""
    xs = [p[0] for p in pieces]
    Vs = [0.0] + [p[1] for p in pieces]
    k = [np.sqrt(complex(mass * (E - V) / HBAR2_2M)) for V in Vs]
    # Amplitudes (A, B) of exp(ikx) and exp(-ikx); start from the far right with (1, 0).
    A, B = 1.0 + 0j, 0.0 + 0j
    for j in range(len(xs) - 1, -1, -1):
        x, kl, kr = xs[j], k[j], k[j + 1]
        if abs(kl) < 1e-12:
            kl = 1e-12
        psi = A * np.exp(1j * kr * x) + B * np.exp(-1j * kr * x)
        dpsi = 1j * kr * (A * np.exp(1j * kr * x) - B * np.exp(-1j * kr * x))
        A = 0.5 * (psi + dpsi / (1j * kl)) * np.exp(-1j * kl * x)
        B = 0.5 * (psi - dpsi / (1j * kl)) * np.exp(1j * kl * x)
    out_k = k[-1]
    if abs(out_k.imag) > 1e-12 or out_k.real <= 0:
        return 0.0
    return float(out_k.real / k[0].real / abs(A) ** 2)


def averaged(E0, sigma, pieces, mass=1.0):
    """T averaged over a packet's wavenumbers."""
    k0 = np.sqrt(E0 * mass / HBAR2_2M)
    sk = 1 / (2 * sigma)
    ks = np.linspace(max(1e-6, k0 - 8 * sk), k0 + 8 * sk, 8001)
    w = np.exp(-((ks - k0) ** 2) / (2 * sk**2))
    w /= w.sum()
    return float(sum(wi * transmission(HBAR2_2M * ki * ki / mass, pieces, mass) for wi, ki in zip(w, ks)))


def barrier_pieces(V, a):
    return [(-a / 2, V), (a / 2, 0.0)]


def test_the_transfer_matrix_gives_the_rectangular_barrier_formula():
    for E, V, a in [(5, 6, 0.2), (2, 3, 0.2), (10, 6, 0.3), (1, 1.5, 0.3)]:
        q2 = (V - E) / HBAR2_2M
        if q2 > 0:
            exact = 1 / (1 + V**2 * np.sinh(np.sqrt(q2) * a) ** 2 / (4 * E * (V - E)))
        else:
            exact = 1 / (1 + V**2 * np.sin(np.sqrt(-q2) * a) ** 2 / (4 * E * (E - V)))
        assert transmission(E, barrier_pieces(V, a)) == pytest.approx(exact, abs=1e-10)


# ------------------------------------------------------------------- runs


def run(settings, E=5.0, sigma=0.6, x0=-3.5, direction=1, mass=None, **kw):
    s = {**settings}
    if mass is not None:
        s["mass"] = mass
    sol, keep = solve_moving(s, **kw)
    st = packet(sol, {"x": x0, "width": sigma, "energy": E, "direction": direction})
    t, why, p = run_moving(sol, st.c, [{"kinetic": E, "width": sigma}])
    x = sol.x[sol.i0 : sol.i1]
    cuts, names = sides(sol.potential)
    return dict(zip(names, chances(x, p, cuts))), t, why, sol, st


TABLE = [
    # energy, packet width, barrier height, barrier width, transmitted (the task's table), allowed
    (5, 0.6, 6, 0.2, 0.282, 0.003),
    (5, 0.4, 6, 0.2, 0.291, 0.003),
    (2, 0.6, 3, 0.2, 0.380, 0.003),
    (10, 0.6, 12, 0.2, 0.130, 0.005),
    (1, 0.6, 1.5, 0.3, 0.350, 0.003),
]


@pytest.mark.parametrize("E, sigma, V, a, expected, allowed", TABLE)
def test_transmission_through_a_barrier(E, sigma, V, a, expected, allowed):
    exact = averaged(E, sigma, barrier_pieces(V, a))
    assert exact == pytest.approx(expected, abs=5e-4), "the formula disagrees with the table"
    got, t, why, _, _ = run({"kind": "barrier", "height": V, "width": a}, E, sigma)
    assert why == "left"
    assert got["Right"] == pytest.approx(exact, abs=allowed)
    assert sum(got.values()) == pytest.approx(1, abs=1e-9)


@pytest.mark.parametrize(
    "settings, pieces, E",
    [
        ({"kind": "step", "height": 3.0}, [(0.0, 3.0)], 5.0),  # above the step
        ({"kind": "step", "height": 7.0}, [(0.0, 7.0)], 5.0),  # a step it cannot climb
        ({"kind": "step", "height": -5.0}, [(0.0, -5.0)], 5.0),  # a step down
        ({"kind": "open-well", "depth": 5.0, "width": 1.0}, [(-0.5, -5.0), (0.5, 0.0)], 2.0),
        ({"kind": "two-barriers", "height": 6.0, "width": 0.2, "gap": 1.0}, [(-0.7, 6.0), (-0.5, 0.0), (0.5, 6.0), (0.7, 0.0)], 5.0),
    ],
    ids=["step-above", "step-too-high", "step-down", "well", "two-barriers"],
)
def test_steps_wells_and_two_barriers(settings, pieces, E):
    exact = averaged(E, 0.6, pieces)
    got, t, why, _, _ = run(settings, E)
    assert got["Right"] == pytest.approx(exact, abs=0.003)
    assert sum(got.values()) == pytest.approx(1, abs=1e-9)


@pytest.mark.parametrize(
    "E, sigma, V, a, mass",
    [
        (10, 0.3, 12, 0.2, 1.0),  # the highest energy with the narrowest packet
        (10, 0.3, 6, 0.2, 1.0),
        (5, 0.6, 6, 0.2, 0.1),  # the lightest
        (5, 0.6, 6, 0.2, 10.0),  # the heaviest
        (10, 0.3, 12, 0.2, 10.0),
        (10, 0.6, 15, 2.0, 1.0),  # the widest and tallest barrier
        (10, 0.3, 15, 0.1, 1.0),  # the narrowest and tallest
        (0.5, 1.5, 0.6, 0.2, 1.0),  # the slowest, widest packet
    ],
)
def test_the_corners_of_the_settings(E, sigma, V, a, mass):
    exact = averaged(E, sigma, barrier_pieces(V, a), mass)
    x0 = -3.5 if sigma < 1 else -3.2
    got, _, _, _, _ = run({"kind": "barrier", "height": V, "width": a}, E, sigma, x0=x0, mass=mass)
    assert got["Right"] == pytest.approx(exact, abs=0.01)


def test_the_settings_on_the_page_are_accepted_by_the_solver():
    for spec in SETTINGS["kinds"]:
        base = {"kind": spec["kind"], **{s["id"]: s["default"] for s in spec["settings"]}}
        make_potential(base)
        for s in spec["settings"]:
            for v in (s["min"], s["max"]):
                make_potential({**base, s["id"]: v})
    particle = {s["id"]: s for s in SETTINGS["particle"]}
    assert particle["energy"]["max"] == states.MOVING_ENERGY_MAX
    assert particle["width"]["min"] == states.MOVING_WIDTH_MIN


# --------------------------------------------------------------- free space


def test_empty_space_moves_and_spreads_as_it_should():
    sol, _ = solve_moving({"kind": "empty"})
    E, sigma, x0 = 5.0, 0.6, -3.5
    c = packet(sol, {"x": x0, "width": sigma, "energy": E, "direction": 1}).c
    v = states.group_speed(E, 1.0)
    x = sol.x[sol.i0 : sol.i1]
    for t in (2.0, 4.0, 6.0):
        p = np.abs(states.psi_at(sol, c, t)[sol.i0 : sol.i1]) ** 2
        p /= np.trapezoid(p, x)
        mean = np.trapezoid(x * p, x)
        width = np.sqrt(np.trapezoid((x - mean) ** 2 * p, x))
        assert mean - x0 == pytest.approx(v * t, rel=0.005)
        assert width == pytest.approx(sigma * np.sqrt(1 + (HBAR2_2M / HBAR * t / sigma**2) ** 2), rel=0.005)


def meeting(phase):
    sol, _ = solve_moving({"kind": "empty"})
    p1 = {"x": -3.0, "width": 0.6, "energy": 5.0, "direction": 1}
    p2 = {"x": 3.0, "width": 0.6, "energy": 5.0, "direction": -1, "phase": phase}
    c = two_packets(sol, p1, p2).c
    t = 3.0 / states.group_speed(5.0, 1.0)  # when they overlap at the center
    x = sol.x[sol.i0 : sol.i1]
    return x, np.abs(states.psi_at(sol, c, t)[sol.i0 : sol.i1]) ** 2


def test_two_packets_meeting_form_fringes_and_a_half_turn_swaps_them():
    x, p = meeting(0.0)
    # The dark fringes, where |Psi|^2 is zero, are where the two waves cancel,
    # whatever the packets' shape. (The bright ones are pulled slightly toward
    # the center by the packets' envelope, so they are not used.)
    near = (x > -1) & (x < 1)
    xs, ps = x[near], p[near]
    h = xs[1] - xs[0]
    dark = [
        xs[i] + 0.5 * h * (ps[i - 1] - ps[i + 1]) / (ps[i - 1] - 2 * ps[i] + ps[i + 1])
        for i in range(1, len(ps) - 1)
        if ps[i] < ps[i - 1] and ps[i] < ps[i + 1]
    ]
    spacing = np.mean(np.diff(dark))
    assert spacing == pytest.approx(np.pi / np.sqrt(5.0 / HBAR2_2M), rel=0.002)
    assert spacing == pytest.approx(0.274, abs=0.001)
    # Bright at the center with no phase difference, dark with 180 degrees.
    _, q = meeting(np.pi)
    mid = np.argmin(np.abs(x))
    assert p[mid] > 0.9 * ps.max()
    assert q[mid] < 0.01 * ps.max()


# ------------------------------------------------------------ the method


def test_probability_and_energy_stay_constant():
    sol, _ = solve_moving({"kind": "two-barriers", "height": 6.0, "width": 0.2, "gap": 1.0})
    c = packet(sol, {"x": -3.5, "width": 0.6, "energy": 5.0, "direction": 1}).c
    x = sol.x[sol.i0 : sol.i1]
    p0 = np.trapezoid(np.abs(states.psi_at(sol, c, 0.0)[sol.i0 : sol.i1]) ** 2, x)
    e0 = states.average_energy(sol, c)
    for t in (10.0, 100.0, 1000.0):
        p = np.trapezoid(np.abs(states.psi_at(sol, c, t)[sol.i0 : sol.i1]) ** 2, x)
        assert p == pytest.approx(p0, abs=1e-9)
        assert states.average_energy(sol, c) == pytest.approx(e0, abs=1e-9)


@pytest.mark.parametrize(
    "settings",
    [
        {"kind": "barrier", "height": 6.0, "width": 0.2},
        {"kind": "two-barriers", "height": 6.0, "width": 0.2, "gap": 1.0},
        {"kind": "open-well", "depth": 5.0, "width": 1.0},
    ],
)
def test_a_region_twice_as_wide_gives_the_same_up_to_the_pause(settings):
    sol, _ = solve_moving(settings)
    c = packet(sol, {"x": -3.5, "width": 0.6, "energy": 5.0, "direction": 1}).c
    t_end, _, _ = run_moving(sol, c, [{"kinetic": 5.0, "width": 0.6}])
    # Twice as wide: hidden room of 2.5 view widths on each side instead of 1, and twice the states.
    wide, _ = solve_moving(settings, n_states=2 * sol.n_states, room=2.5)
    cw = packet(wide, {"x": -3.5, "width": 0.6, "energy": 5.0, "direction": 1}).c
    va, vb = sol.potential.view
    xs = np.linspace(va, vb, 1201)
    for t in np.linspace(0, t_end, 9):
        a = np.interp(xs, sol.x, np.abs(states.psi_at(sol, c, t)) ** 2)
        b = np.interp(xs, wide.x, np.abs(states.psi_at(wide, cw, t)) ** 2)
        assert np.max(np.abs(a - b)) < 0.01 * max(b.max(), 1e-3) + 1e-4, t
    cuts, _ = sides(sol.potential)
    x, xw = sol.x[sol.i0 : sol.i1], wide.x[wide.i0 : wide.i1]
    pa = np.abs(states.psi_at(sol, c, t_end)[sol.i0 : sol.i1]) ** 2
    pb = np.abs(states.psi_at(wide, cw, t_end)[wide.i0 : wide.i1]) ** 2
    assert chances(x, pa, cuts) == pytest.approx(chances(xw, pb, cuts), abs=0.002)


def test_the_run_never_waits_past_a_return_from_the_hidden_ends():
    # Between two barriers some of it lingers: the run stops before anything
    # reflected from the hidden ends could be back on the graph.
    got, t, why, sol, st = run({"kind": "two-barriers", "height": 6.0, "width": 0.3, "gap": 1.0}, 1.0, 0.6)
    a, b = sol.region
    va, vb = sol.potential.view
    v = states.fastest([{"kinetic": 1.0, "width": 0.6}], 1.0)
    assert t <= 2 * (2 * (va - a)) / v + 1e-9
    assert sum(got.values()) == pytest.approx(1, abs=1e-9)


# ----------------------------------------------------------------- drawings


def drawn(points):
    return {"kind": "drawn", "open": True, "points": points}


def test_a_flat_drawing_reflects_nothing_at_its_ends():
    got, _, _, _, _ = run(drawn([[-2.0, 0.0], [2.0, 0.0]]))
    # No height changes: the whole graph is empty space, so the sides are not split.
    assert got == {}
    sol, _ = solve_moving(drawn([[-2.0, 0.0], [2.0, 0.0]]))
    c = packet(sol, {"x": -3.5, "width": 0.6, "energy": 5.0, "direction": 1}).c
    t, _, p = run_moving(sol, c, [{"kinetic": 5.0, "width": 0.6}])
    x = sol.x[sol.i0 : sol.i1]
    assert np.trapezoid(np.where(x < -4, p, 0.0), x) < 1e-4  # nothing came back


def test_a_drawn_barrier_is_the_same_as_the_barrier():
    pts = [[-2.0, 0.0], [-0.1, 0.0], [-0.1, 6.0], [0.1, 6.0], [0.1, 0.0], [2.0, 0.0]]
    got, _, _, _, _ = run(drawn(pts))
    assert got["Right"] == pytest.approx(averaged(5, 0.6, barrier_pieces(6, 0.2)), abs=0.003)
