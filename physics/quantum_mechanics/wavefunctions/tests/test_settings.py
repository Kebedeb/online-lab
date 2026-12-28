"""src/settings.json (what the lab shows) agrees with potentials.py (what the
solver accepts), and potentials-reference.json holds V for the TypeScript copy.

The lab draws a changed potential at once, before Python answers, with
src/potentials.ts. tests/potentials.test.ts compares it with the values
written here. To rewrite them after a deliberate change:

    WRITE_REFERENCE=1 python -m pytest physics/quantum_mechanics/wavefunctions/tests/test_settings.py
"""

import json
import math
import os
from pathlib import Path

import numpy as np
import pytest

from potentials import make_potential, particle_mass

HERE = Path(__file__).parent
SETTINGS = json.loads((HERE.parent / "src" / "settings.json").read_text(encoding="utf-8"))
REFERENCE = HERE / "potentials-reference.json"


def defaults(kind):
    spec = next(k for k in SETTINGS["kinds"] if k["kind"] == kind)
    return {s["id"]: s["default"] for s in spec["settings"]}


def all_settings():
    for spec in SETTINGS["kinds"]:
        for s in spec["settings"]:
            yield spec["kind"], s


def test_lists_the_ten_ready_made_potentials():
    assert [k["kind"] for k in SETTINGS["kinds"]] == [
        "infinite", "finite", "stepped", "harmonic", "v-shaped", "morse",
        "poschl-teller", "double", "several", "hydrogen",
    ]


@pytest.mark.parametrize("kind, s", list(all_settings()), ids=lambda v: v if isinstance(v, str) else v["id"])
def test_range_and_default_match_the_solver(kind, s):
    base = {"kind": kind, **defaults(kind)}
    # Settings that depend on each other: keep the wells apart while testing width.
    if kind in ("double", "several") and s["id"] == "width":
        base["separation" if kind == "double" else "spacing"] = 10.0 if kind == "double" else 5.0
    if kind in ("double", "several") and s["id"] in ("separation", "spacing"):
        base["width"] = 0.1  # the separation can never be below the width (the page keeps it so)
    if kind == "stepped" and s["id"] in ("depth_left", "depth_right"):
        base["depth_right" if s["id"] == "depth_left" else "depth_left"] = 10.0
    for value in (s["min"], s["max"], s["default"]):
        make_potential({**base, s["id"]: value})
    span = s["max"] - s["min"]
    for value in (s["min"] - 0.01 * span, s["max"] + 0.01 * span):
        if s["id"] in ("separation", "spacing") and value < s["min"]:
            continue  # below the minimum it also overlaps; either message is fine
        with pytest.raises(ValueError):
            make_potential({**base, s["id"]: value})
    # The default is the solver's own default.
    without = {k: v for k, v in base.items() if k != s["id"]}
    a, b = make_potential(base), make_potential(without)
    assert a.region == pytest.approx(b.region) and a.view == pytest.approx(b.view)


def test_mass_range():
    m = SETTINGS["mass"]
    assert particle_mass({}) == m["default"]
    particle_mass({"mass": m["min"]})
    particle_mass({"mass": m["max"]})
    with pytest.raises(ValueError):
        particle_mass({"mass": m["max"] * 1.01})


CASES = [
    {"kind": "infinite", "width": 2.5},
    {"kind": "finite", "width": 1.0, "depth": 10.0},
    {"kind": "finite", "width": 3.0, "depth": 2.0},
    {"kind": "stepped", "width": 2.0, "depth_left": 10.0, "depth_right": 4.0, "step_at": 0.3},
    {"kind": "harmonic", "k": 8.0},
    {"kind": "harmonic", "k": 30.0, "mass": 2.0},
    {"kind": "v-shaped", "slope": 10.0},
    {"kind": "morse", "depth": 5.0, "a": 4.0},
    {"kind": "poschl-teller", "lam": 6.0, "a": 2.5, "mass": 0.5},
    {"kind": "double", "width": 1.0, "depth": 10.0, "separation": 1.2},
    {"kind": "several", "count": 8, "width": 0.4, "depth": 10.0, "spacing": 0.6, "field": 2.0},
    {"kind": "several", "count": 1, "width": 0.5, "depth": 5.0, "spacing": 0.1},
    {"kind": "hydrogen", "l": 1, "radius": 3.0},
]


def reference_now():
    out = []
    for settings in CASES:
        p = make_potential(settings)
        a, b = p.region
        # Points that avoid the jumps exactly, where the two sides differ.
        x = np.linspace(a, b, 97)[1:-1] + 1e-7
        V = p.V(x)
        out.append(
            {
                "settings": settings,
                "region": list(p.region),
                "view": list(p.view),
                "limit": None if p.limit is None else (None if math.isinf(p.limit) else float(p.limit)),
                "walls": p.walls,
                "radial": p.radial,
                "jumps": [float(j) for j in p.jumps],
                "x": x.tolist(),
                "V": [float(v) for v in V],
            }
        )
    return out


def test_potentials_reference_is_up_to_date():
    now = reference_now()
    if os.environ.get("WRITE_REFERENCE") == "1" or not REFERENCE.exists():
        REFERENCE.write_text(json.dumps(now, indent=1) + "\n", encoding="utf-8")
    saved = json.loads(REFERENCE.read_text(encoding="utf-8"))
    assert len(saved) == len(now)
    for s, n in zip(saved, now):
        assert s["settings"] == n["settings"]
        np.testing.assert_allclose(s["region"], n["region"], rtol=1e-12)
        np.testing.assert_allclose(s["V"], n["V"], rtol=1e-12, atol=1e-12)
