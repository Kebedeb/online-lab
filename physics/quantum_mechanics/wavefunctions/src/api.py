"""The functions the page calls (through the site's Python runner).

Arguments and results are plain numbers, strings, lists, dicts and NumPy
arrays. A solve is kept in memory under an id, so states can be built from it
without sending its wavefunctions back to Python. The last KEEP solves are
kept; an older id gives a clear error.

Amounts c are passed as two lists or arrays, c_re and c_im.
"""

import time
from collections import OrderedDict

import numpy as np

import states
from potentials import make_potential, particle_mass
from solver import ACCURATE, ACCURATE_MOST, QUICK, QUICK_MOST, solve as _solve, states_for

KEEP = 8
_solutions = OrderedDict()
_next_id = 1


def _get(solve_id):
    sol = _solutions.get(int(solve_id))
    if sol is None:
        raise ValueError("That solve is no longer kept. Solve the potential again.")
    _solutions.move_to_end(int(solve_id))
    return sol


#: Quick solves that need more box states than QUICK to stay within 0.01 eV
#: of the accurate solve (tests/test_known_answers.py).
QUICK_FOR = {"several": 150}


def _n_states(quality, potential=None, mass=1.0):
    """Box states for a quality. Quick and accurate grow for wells with more
    levels than their usual number can resolve (solver.states_for); a number
    is used as it is."""
    if quality in (None, "accurate"):
        return ACCURATE if potential is None else states_for(potential, mass, ACCURATE, ACCURATE_MOST)
    if quality == "quick":
        if potential is None:
            return QUICK
        return states_for(potential, mass, QUICK_FOR.get(potential.kind, QUICK), QUICK_MOST)
    if isinstance(quality, (int, float)) and quality == int(quality):
        return int(quality)
    raise ValueError('The quality must be "quick", "accurate", or a number of box states.')


def solve(settings):
    """Solve a potential. settings: kind, its sizes, mass, and quality
    ("quick", "accurate", or a number of box states)."""
    global _next_id
    t0 = time.perf_counter()
    potential = make_potential(settings)
    mass = particle_mass(settings)
    sol = _solve(potential, mass, _n_states(settings.get("quality"), potential, mass))
    ms = (time.perf_counter() - t0) * 1000
    sid = _next_id
    _next_id += 1
    _solutions[sid] = sol
    while len(_solutions) > KEEP:
        _solutions.popitem(last=False)
    p = sol.potential
    return {
        "id": sid,
        "kind": p.kind,
        "n_states": sol.n_states,
        "x": sol.x,
        "V": sol.V,
        "energies": sol.energies,
        "psi": sol.psi,
        "bound": int(np.sum(sol.bound)),
        "resolved": sol.resolved,
        "listed": sol.listed,
        "complete": bool(sol.complete),
        "region": list(p.region),
        "view": list(p.view),
        "limit": None if p.limit is None or not np.isfinite(p.limit) else float(p.limit),
        "walls": bool(p.walls),
        "radial": bool(p.radial),
        "ms": ms,
    }


def _c(c_re, c_im):
    return np.asarray(c_re, dtype=float) + 1j * np.asarray(c_im, dtype=float)


def _state(st):
    return {
        "c_re": st.c.real.copy(),
        "c_im": st.c.imag.copy(),
        "unrepresented": st.unrepresented,
        "unresolved": st.unresolved,
        "dropped": st.dropped,
    }


def mix(solve_id, levels, amounts, phases=None):
    return _state(states.mix(_get(solve_id), levels, amounts, phases))


def packet(solve_id, p):
    return _state(states.packet(_get(solve_id), p))


def two_packets(solve_id, p1, p2):
    return _state(states.two_packets(_get(solve_id), p1, p2))


def carry(old_id, c_re, c_im, t, new_id):
    return _state(states.carry(_get(old_id), _c(c_re, c_im), float(t), _get(new_id)))


def collapse(solve_id, x):
    return _state(states.collapse(_get(solve_id), float(x)))


def averages(solve_id, c_re, c_im, t, region=None):
    """Average position and energy at time t, and the chance of being in
    `region` ([x1, x2]) if given."""
    sol = _get(solve_id)
    c = _c(c_re, c_im)
    out = {
        "position": states.average_position(sol, c, float(t)),
        "energy": states.average_energy(sol, c),
    }
    if region is not None:
        out["region"] = states.probability_between(sol, c, float(t), region[0], region[1])
    return out


def measure(solve_id, c_re, c_im, t, count, seed):
    return states.measure(_get(solve_id), _c(c_re, c_im), float(t), count, seed)


def collapse_wide(settings, visible, x0, width=None):
    """After a position measurement at x0: the narrow hump in the levels of a
    wide region, including unbound ones (see states.py)."""
    return states.collapse_wide(settings, [float(v) for v in visible], float(x0), width)


def keep_psi(settings, visible, x, re, im):
    """"Keep Psi when the potential changes": Psi (samples on a grid) in the
    new potential's levels in a wide region (see states.py)."""
    return states.keep_wide(settings, [float(v) for v in visible], x, re, im)


def solve_moving(settings):
    """The levels for the Moving particle tab: those a packet on the page can
    use (energies up to states.moving_cut), with their box-state amounts so
    the page can make packets itself. settings: kind, sizes, mass, quality."""
    global _next_id
    t0 = time.perf_counter()
    sol, keep = states.solve_moving(settings, settings.get("quality", "accurate"))
    ms = (time.perf_counter() - t0) * 1000
    sid = _next_id
    _next_id += 1
    _solutions[sid] = sol
    while len(_solutions) > KEEP:
        _solutions.popitem(last=False)
    k = int(np.sum(keep))
    return {
        "id": sid,
        "kind": sol.potential.kind,
        "n_states": sol.n_states,
        "x": sol.x,
        "V": sol.V,
        "energies": sol.energies[:k],
        "psi": np.ascontiguousarray(sol.psi[:k]),
        "vectors": np.ascontiguousarray(sol.vectors[:, :k].T),
        "region": list(sol.region),
        "view": list(sol.potential.view),
        "ms": ms,
    }
