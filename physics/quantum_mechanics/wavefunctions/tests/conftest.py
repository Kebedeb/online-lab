import sys
from pathlib import Path

# The model's modules import each other by name (as they do inside Pyodide).
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
