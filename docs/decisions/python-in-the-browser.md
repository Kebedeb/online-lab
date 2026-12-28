# Python in the browser: Pyodide, self-hosted

Date: 2026-12-27. Status: in use from the wavefunction lab (step 1 of `docs/quantum-lab-plan.md`).

## Decision

Physics models written in Python run in the visitor's browser with **Pyodide 314.0.8** (CPython 3.14.2 compiled to WebAssembly) and its build of **NumPy 2.4.6**. The site serves every file itself, from `<site>/pyodide/`. Python runs in a Web Worker, through the site's runner in `web/src/runners/python/`.

## Why Pyodide

- `plan.md` and `CLAUDE.md` already choose Python for physics models, and the site has no server, so Python has to run in the browser.
- Pyodide is the maintained way to do that with real CPython and real NumPy (`numpy.linalg.eigh`, FFTs). The same Python files run unchanged in ordinary Python for the tests (pytest) and in the browser.
- Alternatives considered:
  - **Rewrite models in TypeScript:** fastest start, but contradicts the plan's choice of Python for physics, and there is no maintained eigenvalue solver as trustworthy as LAPACK's in plain JavaScript.
  - **MicroPython or other small Pythons:** no NumPy.
  - **Rust or C++ to WebAssembly:** much smaller download, but a different language from the one the physics owner works in. Kept as the fallback (below).

## Why self-hosted

- **Nothing goes to another site.** Visitors' browsers only contact the site's own address. No outside server sees who uses the lab, and the lab keeps working if a CDN is slow, blocked or changes.
- **Pinned and checked.** The engine files come from the exact npm package `pyodide@314.0.8`. NumPy's file is not in that package, so `npm ci` (the `postinstall` step, `web/plugins/fetch-python.ts`) downloads it once from Pyodide's release on cdn.jsdelivr.net and checks its SHA-256 against Pyodide's own lock file. A mismatch deletes the file and stops with a clear message. The file is kept in `web/.cache/` (ignored by Git, cached in GitHub Actions), so it is not in the repository.
- The cost is about 15 MB of files in `web/dist/pyodide/` on GitHub Pages, well inside its limits.

## Size (measured)

| File | Size | Gzip-compressed |
|---|---|---|
| `pyodide.asm.wasm` (the Python engine) | 9.6 MB | 3.5 MB |
| `numpy-2.4.6-...whl` | 3.0 MB | 2.9 MB (already compressed) |
| `python_stdlib.zip` (standard library) | 2.5 MB | 2.5 MB (already compressed) |
| `pyodide.asm.mjs`, `pyodide.mjs`, lock file | 1.3 MB | 0.27 MB |
| **Total** | **15.4 MB** | **9.3 MB** |

`vite preview` sends 9.3 MB over the network on a first visit (measured in headless Chrome). GitHub Pages compresses with gzip too; that it does so for `.wasm` files has not been checked on the live site yet. Repeat visits come from the browser's cache (1.8 kB over the network).

`docs/quantum-lab-plan.md` estimated 11–12 MB for the first download. Uncompressed it is 15.4 MB; compressed, 9.3 MB.

Only pages that use Python download any of it. The home page and the Stern–Gerlach lab were checked in the browser's network log: no Python files.

## Licenses

- Pyodide: Mozilla Public License 2.0. Using its unmodified files on a website is allowed; if we changed Pyodide's own files we would have to publish those changes.
- CPython: Python Software Foundation License. NumPy: BSD 3-Clause.
- All allow this use. NumPy's license texts ship inside its wheel. Pyodide's served files carry no license text (its npm package only declares MPL-2.0), and the site has no credits line yet; adding one that names Pyodide, CPython and NumPy with their licenses is an open item.

## What would make us switch

The fallback is Rust (or C++) compiled to WebAssembly for the solver only, with the same API. We would switch if one of these holds in real use, measured on an ordinary laptop:

- The start-up after download stays above about 5 seconds, or the first download becomes a real problem for visitors (for example on phones on slow connections).
- Quick solves are too slow to follow a dragged slider (well over 50 ms), or accurate solves are noticeably slow (well over 250 ms), after reasonable work on the Python code.
- Pyodide stops being maintained, or a Pyodide update breaks NumPy in a way that blocks us for a long time.
- A later lab needs something Pyodide cannot do well (for example threads, or very large memory).

In step 1 none of these held: see `report.md`, "Is Python fast enough?". Switching would cost rewriting the solver and its tests, not the pages: they talk to the model only through the runner's `call(name, args)`.
