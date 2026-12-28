"""The lab's opening example, saved with the site in src/opening.json, so the
first screen appears at once without waiting for Python.

It is the accurate solve of the opening potential (a finite well 1 nm wide
and 10 eV deep, one electron mass), with only the bound levels kept. This
test checks that the saved file matches a fresh solve. To rewrite it after a
deliberate change to the solver:

    WRITE_REFERENCE=1 python -m pytest physics/quantum_mechanics/wavefunctions/tests/test_opening.py
"""

import json
import os
from pathlib import Path

import numpy as np

import api

FILE = Path(__file__).parent.parent / "src" / "opening.json"
SETTINGS = {"kind": "finite", "mass": 1.0, "width": 1.0, "depth": 10.0}
DIGITS = 10  # significant digits kept in the file


def _round(values):
    return [float(f"{v:.{DIGITS}g}") for v in np.asarray(values, dtype=float).ravel()]


def opening_now():
    r = api.solve({**SETTINGS, "quality": "accurate"})
    n = r["bound"]
    V = np.asarray(r["V"], dtype=float)
    return {
        "about": "Written by tests/test_opening.py from the solver. Do not edit by hand.",
        "settings": SETTINGS,
        "quality": "accurate",
        "n_states": r["n_states"],
        "bound": n,
        "region": r["region"],
        "view": r["view"],
        "limit": r["limit"],
        "walls": r["walls"],
        "radial": r["radial"],
        "x": _round(r["x"]),
        # Outside the region V is infinite: written as null.
        "V": [None if not np.isfinite(v) else v for v in _round(np.where(np.isfinite(V), V, 0.0))],
        "energies": _round(r["energies"][:n]),
        "psi": [_round(row) for row in np.asarray(r["psi"])[:n]],
    }


def test_opening_example_matches_a_fresh_solve():
    now = opening_now()
    if os.environ.get("WRITE_REFERENCE") == "1" or not FILE.exists():
        FILE.write_text(json.dumps(now, separators=(",", ":")) + "\n", encoding="utf-8")
    saved = json.loads(FILE.read_text(encoding="utf-8"))
    assert saved["settings"] == now["settings"]
    assert saved["bound"] == now["bound"] == 6
    assert saved["n_states"] == now["n_states"]
    np.testing.assert_allclose(saved["x"], now["x"], rtol=1e-9, atol=1e-12)
    np.testing.assert_allclose(saved["energies"], now["energies"], rtol=1e-9, atol=1e-12)
    np.testing.assert_allclose(saved["psi"], now["psi"], rtol=1e-8, atol=1e-9)
    assert [v is None for v in saved["V"]] == [v is None for v in now["V"]]


def test_opening_example_is_normalized():
    saved = json.loads(FILE.read_text(encoding="utf-8"))
    x = np.asarray(saved["x"])
    for row in saved["psi"]:
        assert abs(np.trapezoid(np.asarray(row) ** 2, x) - 1) < 1e-8
