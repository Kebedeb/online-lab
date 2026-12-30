"""The Moving particle tab's opening example, saved with the site in
src/moving-opening.json, so it appears and plays without waiting for Python.

It is the accurate solve of the opening surroundings (a barrier 6 eV high and
0.2 nm wide, one electron mass) with the opening packet (5 eV, 0.6 nm wide,
at -3.5 nm, heading right). To keep the file small it holds only the levels
the packet uses (all but 1e-4 of it), on every other grid point, as 16-bit
numbers (each level scaled by its largest value). The page draws this until
the solver has loaded; then it solves the same surroundings and makes the
packet itself. To rewrite it after a deliberate change:

    WRITE_REFERENCE=1 python -m pytest physics/quantum_mechanics/wavefunctions/tests/test_moving_opening.py
"""

import base64
import json
import os
from pathlib import Path

import numpy as np

import states

FILE = Path(__file__).parent.parent / "src" / "moving-opening.json"
SETTINGS = {"kind": "barrier", "mass": 1.0, "height": 6.0, "width": 0.2}
PACKET = {"x": -3.5, "width": 0.6, "energy": 5.0, "direction": 1}
LEFT_OUT = 1e-4
EVERY = 2


def opening_now():
    sol, keep = states.solve_moving(SETTINGS)
    c = states.packet(sol, PACKET).c
    w = np.abs(c) ** 2
    order = np.argsort(w)[::-1]
    count = int(np.searchsorted(np.cumsum(w[order]), 1 - LEFT_OUT)) + 1
    used = np.sort(order[:count])
    cu = c[used] / np.sqrt(np.sum(w[used]))
    x = sol.x[sol.i0 : sol.i1 : EVERY]
    psi = sol.psi[used][:, sol.i0 : sol.i1 : EVERY]
    scale = np.max(np.abs(psi), axis=1)
    q = np.round(psi / scale[:, None] * 32767).astype("<i2")
    return {
        "about": "Written by tests/test_moving_opening.py from the solver. Do not edit by hand.",
        "settings": SETTINGS,
        "packet": PACKET,
        "n_states": sol.n_states,
        "region": list(sol.region),
        "view": list(sol.potential.view),
        "x0": float(x[0]),
        "dx": float(x[1] - x[0]),
        "points": int(x.size),
        "energies": [float(e) for e in sol.energies[used]],
        "c_re": [float(v) for v in cu.real],
        "c_im": [float(v) for v in cu.imag],
        "scale": [float(s) for s in scale],
        "psi": base64.b64encode(q.tobytes()).decode("ascii"),
    }


def decoded(saved):
    q = np.frombuffer(base64.b64decode(saved["psi"]), dtype="<i2").reshape(len(saved["energies"]), saved["points"])
    return q * (np.asarray(saved["scale"])[:, None] / 32767)


def test_the_saved_opening_matches_a_fresh_solve():
    now = opening_now()
    if os.environ.get("WRITE_REFERENCE") == "1" or not FILE.exists():
        FILE.write_text(json.dumps(now, separators=(",", ":")) + "\n", encoding="utf-8")
    saved = json.loads(FILE.read_text(encoding="utf-8"))
    assert saved["settings"] == now["settings"] and saved["packet"] == now["packet"]
    assert saved["n_states"] == now["n_states"]
    np.testing.assert_allclose(saved["energies"], now["energies"], rtol=1e-9)
    np.testing.assert_allclose(decoded(saved), decoded(now), atol=1e-12)


def test_the_saved_opening_runs_like_the_full_solve():
    # The saved levels give the same transmission as the full solve, within 1e-3.
    saved = json.loads(FILE.read_text(encoding="utf-8"))
    psi = decoded(saved)
    c = np.asarray(saved["c_re"]) + 1j * np.asarray(saved["c_im"])
    E = np.asarray(saved["energies"])
    x = saved["x0"] + saved["dx"] * np.arange(saved["points"])
    sol, _ = states.solve_moving(SETTINGS)
    cf = states.packet(sol, PACKET).c
    t, why, p = states.run_moving(sol, cf, [{"kinetic": 5.0, "width": 0.6}])
    full = states.chances(sol.x[sol.i0 : sol.i1], p, [-0.1, 0.1])
    ps = np.abs((c * np.exp(-1j * E * t / states.HBAR)) @ psi) ** 2
    assert states.chances(x, ps, [-0.1, 0.1]) == __import__("pytest").approx(full, abs=1e-3)


def test_the_saved_opening_is_small():
    assert FILE.stat().st_size < 200_000
