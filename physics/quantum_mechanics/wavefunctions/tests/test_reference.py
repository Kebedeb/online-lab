"""The finite well's energies from ordinary Python, kept in reference.json.

The website's Vitest test (web/src/views/physics/quantum_mechanics/wavefunctions/
solver.node.test.ts)
solves the same well through Pyodide and must get the same numbers. Both use
NumPy 2.4.6. To rewrite the file after a deliberate change to the solver:

    WRITE_REFERENCE=1 python -m pytest physics/quantum_mechanics/wavefunctions/tests/test_reference.py
"""

import json
import os
from pathlib import Path

import numpy as np

import api

FILE = Path(__file__).with_name("reference.json")
SETTINGS = {"kind": "finite", "width": 1.0, "depth": 10.0}


def current():
    out = {"settings": SETTINGS, "numpy": np.__version__}
    for quality in ("quick", "accurate"):
        r = api.solve({**SETTINGS, "quality": quality})
        out[quality] = {"bound": r["bound"], "energies": [float(e) for e in r["energies"][:8]]}
    return out


def test_reference_energies_are_up_to_date():
    now = current()
    if os.environ.get("WRITE_REFERENCE") == "1" or not FILE.exists():
        FILE.write_text(json.dumps(now, indent=2) + "\n", encoding="utf-8")
    saved = json.loads(FILE.read_text(encoding="utf-8"))
    for quality in ("quick", "accurate"):
        assert saved[quality]["bound"] == now[quality]["bound"]
        np.testing.assert_allclose(saved[quality]["energies"], now[quality]["energies"], rtol=1e-12, atol=1e-12)
