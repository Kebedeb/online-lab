# Running the project

**Just want to use the site?** Open <https://kebedeb.github.io/online-lab/> in any up-to-date browser. Nothing needs to be installed. The rest of this guide is for running the site on your own computer, to work on it.

This explains how to install, run and view the website on your own computer. You do not need to know these tools already: follow the steps in order.

**Tested on:** Windows 11, in Git Bash and in PowerShell, with Node.js 24.14.1 and npm 11.11.0.
**Not tested yet:** macOS and Linux. The commands are the same there (use the Terminal app), but nobody has tried them yet. Please note anything that differs.

## 1. Install Node.js (once)

The website is built with Node.js, which includes `npm`, the tool that downloads the website's building blocks.

1. Go to <https://nodejs.org> and download the **LTS** version for your system. Install it with the default options.
   - macOS and Linux (untested): the installer from the same page works, or a package manager you already use.
2. Open a **new** terminal (on Windows: Git Bash or PowerShell; on macOS: Terminal) and check it worked:

   ```sh
   node --version
   npm --version
   ```

   You should see two version numbers, for example `v24.14.1` and `11.11.0`. Node.js 22 or newer should work; 24 is what has been tested.

You also need Git and a copy of this repository on your computer.

## 2. Install the website's packages (once, and after each pull that changes `web/package-lock.json`)

Move into the `web` folder of the repository and install:

```sh
cd web
npm ci
```

This downloads everything listed in `web/package-lock.json` into `web/node_modules/`. It takes up to a minute and should end with `found 0 vulnerabilities`.

It also downloads one more file, about 3 MB: NumPy built for Pyodide (the Python that runs inside the browser), from Pyodide's own server at cdn.jsdelivr.net. It is checked against the fingerprint (SHA-256) in Pyodide's lock file and kept in `web/.cache/pyodide/`, so later installs and builds do not download it again. You should see `Downloading numpy-2.4.6-...whl for Pyodide 314.0.8 from ...` the first time. This needs an internet connection the first time; see "Common problems" if it fails. To fetch it again by hand: `npm run fetch:python`.

**You do not need Python installed to run or build the website.** Python is only needed for the Python tests (section 4).

> **Windows:** stop any running website server first (see "Stopping" below). If one is running, `npm ci` fails with `EPERM: operation not permitted` and leaves `node_modules` half deleted. Stop the server and run `npm ci` again; that fixes it.

## 3. Run the website while you work on it

```sh
npm run dev
```

After a moment you should see:

```text
  VITE v8.x.x  ready in 400 ms
  ➜  Local:   http://localhost:5173/
```

Open **<http://localhost:5173/>** in your browser. You should see a dark page called "Online Lab" with a moving wave behind the text. Move the mouse across it or tap it to make waves. The small **Pause** button in the bottom right corner stops and starts the wave.

When you save a file, the page updates by itself.

### Finding the simulations

Click **Browse simulations**, or scroll down to the "Simulations" section. Simulations are grouped by subject (Physics, Electrical engineering), then by topic (for example "Quantum mechanics"). Click a name to open its page. **← All simulations** at the top of every simulation page brings you back to the list, and so does the browser's back button.

Each simulation has its own address, which you can bookmark or share. For example:

- <http://localhost:5173/#/physics/quantum_mechanics/stern_gerlach>
- <http://localhost:5173/#/physics/quantum_mechanics/wavefunctions>

The part after `#/` is the simulation's folder. An address that matches no simulation shows "Page not found".

### Trying the Stern–Gerlach lab

Open **Stern–Gerlach** from the list (under Physics → Quantum mechanics), or go straight to <http://localhost:5173/#/physics/quantum_mechanics/stern_gerlach>. The lab fills the window: a dark bench above, a bar of buttons below. There is no explanation text on the page, on purpose; the physics is explained in `physics/quantum_mechanics/stern_gerlach/README.md`.

**What you should see first:** an oven on the left, its white beam going into one **SG<sub>z</sub>** device, and two glowing channels leaving it: an amber one marked **+ 50%** and a cyan one marked **− 50%**. Each channel ends in a small circle (a marker).

**Build something:**

1. Click the marker at the end of the **+** channel. A small menu opens: SG<sub>z</sub>, SG<sub>x</sub>, SG<sub>θ</sub>, Combine. Choose **SG<sub>x</sub>**. The picture rearranges itself, and the new device shows **+ 50%** and **− 50%**.
2. Click the marker on the SG<sub>x</sub>'s **+** channel and choose **Combine**. The other open channels get a dashed ring. Click the SG<sub>x</sub>'s **−** marker. The two beams join at a small circle labelled A, which shows **100%**: both halves went back together.
3. Click the marker after the junction and add an **SG<sub>z</sub>**. It shows **+ 100%** and **− 0%** (an unlit thin line): putting the beams back together undid the SG<sub>x</sub>.
4. Click the SG<sub>x</sub> device. The bar at the bottom shows its type. Choose **SG<sub>θ</sub>**, then drag the slider or type an exact angle (one decimal) in the box and press Enter. The numbers change as you drag, and the junction stays at 100%.
5. Press **Fire one**. A glowing pulse leaves the oven, spreads along every open path, then flashes at one channel. **Fire burst** sends 100 particles over about 2 seconds.
6. Open **Examples** and choose **Z → X → Z on one path → combine → Z**. The junction shows **83.3%** and a dotted beam marked **lost 16.7%**; the last device shows **+ 90%** and **− 10%**.
7. Press **Plot** or **Table** to slide up a plot of the selected device's chances against θ, or a table of every channel. **Undo**, **Redo** and **Clear** cover every change.

Keyboard: Tab moves between devices, markers and buttons; Enter or Space opens a marker's menu or selects a device; arrow keys move in menus; Escape closes a menu or cancels combining; Delete removes the selected device; Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes (Cmd on a Mac).

On a phone the bar wraps into rows and the bench scrolls sideways when the experiment is wide. At most 4 devices fit on the bench; with 4 the menu says "4 of 4".

### Trying the Wavefunctions lab

Open **Wavefunctions** from the list (Physics → Quantum mechanics), or go to <http://localhost:5173/#/physics/quantum_mechanics/wavefunctions>. Like the Stern–Gerlach lab, it has no explanation text; the physics is in `physics/quantum_mechanics/wavefunctions/README.md`. It has three tabs under the title, **Bound states**, **Superposition** and **Moving particle**; the address ends in `/superposition` or `/moving` on the second and third, and the browser's Back button returns to the previous tab.

**What you should see first:** a finite well (a white box shape, its floor at 0 eV and its rim at 10 eV) with six gray energy levels, the lowest one amber, and below it an amber hump: where the particle is likely to be. The levels appear at once, before the solver has loaded; a small "Loading the solver" line sits at the bottom of the right panel for a few seconds the first time, then disappears.

**Try it:**

1. Drag the small square on the rim, to the left of the well, up: the well gets deeper and the levels move as you drag (energies are measured from the floor, so the floor stays at 0 eV). Let go, and a more accurate answer follows. The **Depth** box on the right always shows the same number. You can also type a number there, or click a square and use the arrow keys.
2. Click a level (or its label), or use **‹ ›** next to **Level**. Close levels share one label such as **E₁–E₈ ▾**; click it for a list. A drawn potential offers its 10 lowest levels first; **Show more** offers up to 30.
3. Click the potential's name (**Finite well ▾**) to see all ten potentials as small pictures; **Draw your own** is set apart at the bottom. Escape or a click elsewhere closes it.
4. In **Draw your own**, drag on the upper graph to draw. **Erase** puts parts back to the flat floor; **Undo**, **Redo** and **Clear all** cover every change. With the keyboard, click the graph (or Tab to it), then Left/Right move the cursor and Up/Down raise or lower the floor there.
5. Switch the lower graph between **Probability density**, **Wavefunction** and **Both**. In Wavefunction, tick the parts to show; **Phase** colors the area under |Ψ| and shows a round color key.
6. Press **Play** (or Space). The wavefunction turns once about every 4 seconds at 1×; "1 s = X fs" says how much real time that is. For a single level, |Ψ|² does not move, and "Stationary state" appears beside the time: that is the physics, not a fault. **Step** moves on a little, **Restart** returns to 0 fs. Changing the potential or the level also returns to 0 fs.
7. Drag across the |Ψ|² graph to choose a region: the panel shows its limits and the chance of finding the particle there. Drag its green edges to adjust it; **Clear region** removes it.
8. **?** shows a short help card. **Reset** returns everything to the opening.
9. Choose **Hydrogen** in the list of potentials: six levels, from −13.606 eV down to −0.378 eV, and no settings. The graphs show the radial wavefunction u(r) and its density against the distance from the nucleus; the axis widens as you go up the levels (about 6 nm at level 6).

**Measuring (both tabs):** in the play bar, choose **1** or **1,000** and press **Measure many**: faint gray bars appear behind |Ψ|², one measurement each on a fresh copy, and pressing again adds more. Play, Step, Restart or any change clears them. **Measure this one** measures once: Ψ becomes a narrow hump where the particle was found, and the panel shows **After measurement** with a **Back to before the measurement** button. Press Play to watch the hump spread. In an open well playing stops by itself with "Left the graph" when the particle reaches the edge of what can be followed; that is expected. Hydrogen has no **Measure this one**.

**The Superposition tab:**

1. It opens on **ψ₁ + ψ₂** already playing (paused if your system asks for reduced motion): the hump sloshes from side to side. The levels in the mix are amber on the upper graph (brighter for a bigger share), and a dashed line marks the average energy ⟨E⟩.
2. **Mix** offers ready-made mixes and **Custom**. A mix that the potential cannot make is grayed out with a reason, such as "(needs 3 levels)".
3. In Custom, each level has an **Amount** (its share, %) and a **Phase** (degrees); type a number or drag. The shares always add up to 100%. Click a level on the upper graph, or use **Add level**, to add it (up to 10); **×** removes one, except the last.
4. Change the potential: the same levels and amounts are kept and time returns to 0 fs. If a level no longer exists, it is removed and a note says so. Tick **Keep Ψ when the potential changes** to keep the wavefunction itself instead.

**The Moving particle tab** (<http://localhost:5173/#/physics/quantum_mechanics/wavefunctions/moving>):

1. It opens paused at 0 fs: a 6 eV barrier and a 5 eV packet on its left, heading right. Press **Play**: the packet hits the barrier, part of it goes through, and large numbers on the lower graph show the chances on each side. After about 6 seconds it has left the graph, the run stops by itself, and the numbers read **Reflected** and **Transmitted** (about 72% and 28%). **Restart** gets it ready again.
2. Before playing you can drag the hump to move the packet, the arrow's tip to aim it and set its speed, and the dashed **Particle energy** line on the upper graph. The handles disappear once time has passed. The panel has the same settings as numbers.
3. **Surroundings** offers empty space, a barrier, a step, a well, two barriers, or **Draw your own** (no walls: the drawing goes on at its end heights).
4. **Add second packet** puts one on the other side, heading toward the first; its **Share** and **Phase** change the fringes where they meet. **Remove** takes it away.
5. The first second or so after opening the tab, the packet cannot be moved yet: the solver is still loading. Changing a heavier particle's mass takes about half a second to solve.

If the solver cannot load (for example offline on a first visit), a box says so and offers **Retry**; the saved opening levels can still be explored (on the Moving particle tab, the opening run still plays). If you change the potential then, its levels are hidden (the panel says "No levels for these settings yet"), because the old ones belong to another potential.

On a phone the graphs come first, then the play bar, then the settings; the page scrolls.

### Adding a simulation

A simulation appears in the list automatically when its folder has a `sim.json`. Nothing else needs to change. The folder may sit directly in an area, or inside a topic folder:

```text
physics/pendulum/sim.json                          no topic
physics/quantum_mechanics/stern_gerlach/sim.json   topic "Quantum mechanics"
```

The topic's name comes from its folder name: underscores become spaces, and the first letter is capitalized. Folders called `shared/` are never treated as simulations.

A `sim.json` looks like this:

```json
{
  "name": "Simulation 1",
  "language": "cpp",
  "description": "One plain sentence for the simulation list.",
  "inputs": [
    { "id": "voltage", "label": "Voltage", "unit": "V", "min": 0, "max": 10, "default": 5 }
  ],
  "outputs": [
    { "id": "current", "label": "Current", "unit": "A" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | The name shown in the list and as the page title. |
| `language` | yes | What the model is written in, e.g. `"cpp"`, `"python"`, `"typescript"`. |
| `description` | no | One plain sentence shown under the name in the list. |
| `inputs` | yes | A list (it may be empty) of the values a visitor can change. Each has an `id` (a short name used in code), a `label` (shown to visitors), a `unit` (may be `""`), and numbers `min`, `max` and `default`. `min` must be less than `max`, and `default` must lie between them. |
| `outputs` | yes | A list of the results the model returns. Each has an `id`, a `label` and a `unit` (may be `""`). |

Every `id` must be different. Any other fields are ignored.

If a `sim.json` is wrong, the build stops and names the file and every problem in it. While `npm run dev` is running, adding or changing any `sim.json` reloads the page by itself.

A simulation's page is found automatically too: the view for `physics/quantum_mechanics/stern_gerlach` lives in `web/src/views/physics/quantum_mechanics/stern_gerlach/index.tsx`. A simulation without one is still listed, and its page says it has not been built yet.

### The wavefunction test page

Open **<http://localhost:5173/#/test/wavefunctions>** (it is not linked from anywhere). It is a plain page for checking the wavefunction solver, which is Python running in your browser:

1. The line under the title shows the start-up: "Downloading Python: X of Y MB", "Starting Python", "Loading NumPy", "Loading the program", then **Python is ready.** The first time this takes about 6–8 seconds; later visits come from the browser's cache and are faster. If it fails, the line says why and offers **Try again**.
2. Pick a potential from **Potential** and move its sliders. The upper graph shows the potential (white) and its energy levels (gray; the chosen one amber). While you drag, a quick solve runs; when you let go, an accurate one follows.
3. **Level** chooses which wavefunction the lower graph shows. **Play ψ₁ + ψ₂** shows the first two levels together moving in time; **Pause** stops it.
4. Choose **Drawn** and draw a potential with the mouse (or a finger) in the extra box; it is solved as you draw.
5. **Speed** lists the download, start-up, solve times, the delay from dragging to the result, and the animation time per frame. **Measure solve and animation times** repeats each solve 10 times and reports the middle value.

The home page and the Stern–Gerlach lab never download any of the Python files; only pages that use Python do.

### Stopping

Press `Ctrl + C` in the terminal where the server is running.

## 4. Check your work

Run these from `web/` before handing work over. Each should finish without errors.

```sh
npm test            # all tests, including the models in physics/; ends with "Tests  162 passed" (the number will grow)
npm run lint        # code style checks for web/, then physics/ and ee/; no errors when all is well
npm run typecheck   # TypeScript checks; prints nothing when all is well
npm run build       # builds the finished site into web/dist/
```

Running only some tests:

```sh
npx vitest run src/home/wave/model.test.ts   # one test file
npx vitest run ../physics/quantum_mechanics/stern_gerlach   # one simulation's model tests
npx vitest run -t "damping"                  # only tests whose name contains "damping"
npm run test:watch                           # rerun tests each time you save
```

The wave tests print the numbers they measured, such as the frequency error and how much the edges reflect. The Stern–Gerlach tests print how far the simulated atoms were from the exact answers, in standard deviations, and how many random benches they built.

Model tests live next to their model (for example `physics/quantum_mechanics/stern_gerlach/tests/`), but are run from `web/`. Those folders have no packages of their own, so their tests use `describe`, `it` and `expect` without importing them.

`npm test` also starts real Python (Pyodide) inside Node for two test files (`*.node.test.ts`): the Python runner's own tests and the wavefunction solver through Pyodide. They use the NumPy file from step 2 and take a few seconds to start.

### The Python tests (wavefunction solver)

These need Python itself. You only need them when you change Python code in `physics/`.

1. Install **Python 3.14** from <https://www.python.org/downloads/> (on Windows tick "Add python.exe to PATH" in the installer). macOS and Linux (untested): the same page, or your package manager. Check in a new terminal: `python --version` (macOS/Linux: `python3 --version`) should print `Python 3.14.x`. 3.14.2 is the version Pyodide uses; any 3.14 should do.
2. From the **repository root** (not `web/`), make a private Python folder for this project and install the test packages into it:

   ```sh
   python -m venv .venv
   ```

   Then activate it:
   - **Git Bash:** `source .venv/Scripts/activate`
   - **PowerShell:** `.venv\Scripts\Activate.ps1` (if Windows refuses to run scripts, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once)
   - **macOS and Linux (untested):** `source .venv/bin/activate`

   Your prompt now starts with `(.venv)`. Install:

   ```sh
   python -m pip install -r physics/requirements-test.txt
   ```

   This installs NumPy 2.4.6 (the same version Pyodide runs in the browser) and pytest.
3. Run the tests, from the repository root:

   ```sh
   python -m pytest physics                                   # all Python tests; ends with "79 passed"
   python -m pytest physics/quantum_mechanics/wavefunctions -k barrier   # only tests whose name contains "barrier"
   ```

   They take about 15 seconds. The folder `.venv/` is ignored by Git. Next time, only activate it (step 2's second command) and run the tests.

`physics/quantum_mechanics/wavefunctions/tests/reference.json` holds the finite well's energies from ordinary Python; the Pyodide test in `npm test` must match them. If you change the solver on purpose, rewrite it with `WRITE_REFERENCE=1 python -m pytest physics/quantum_mechanics/wavefunctions/tests/test_reference.py` (PowerShell: `$env:WRITE_REFERENCE='1'; python -m pytest ...`, then `Remove-Item Env:WRITE_REFERENCE`).

## 5. View the finished site

After `npm run build`:

```sh
npm run preview
```

Open **<http://localhost:4173/>**. This is the site exactly as it will be published. Stop it with `Ctrl + C`.

If you built for a subpath (below), open the same subpath, e.g. <http://localhost:4173/online-lab/>, and run the preview with the same `BASE_PATH`.

### Building for a subpath (as GitHub Pages will serve it)

GitHub Pages serves the site from a subpath such as `https://<user>.github.io/<repo>/`. Tell the build that subpath with `BASE_PATH`:

- **Git Bash:** `BASE_PATH=online-lab npm run build`
  Leave out the leading slash. Git Bash turns `/online-lab/` into a Windows folder path; the build notices and stops with an explanation.
- **PowerShell:** `$env:BASE_PATH='/online-lab/'; npm run build` (afterwards, `Remove-Item Env:BASE_PATH` to clear it)
- **macOS and Linux (untested):** `BASE_PATH=/online-lab/ npm run build`

## 6. Publishing (automatic)

You do not publish by hand. `.github/workflows/site.yml` does it on GitHub:

- **On a pull request to `main`:** GitHub runs the **Check** job. It runs the same commands as section 4, in this order, on Linux: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, then installs Python 3.14.2 and runs `python -m pytest physics`. The NumPy file for Pyodide is kept between runs (GitHub's cache), so it is only downloaded when the Pyodide version changes. Nothing is published. The result shows at the bottom of the pull request as a green tick or a red cross. A new push to the pull request stops the older check and starts again.
- **After merging into `main`:** Check runs again on `main`. If it passes, the **Publish** job builds the site for the right subpath (it reads it from GitHub Pages, so renaming the repository still works) and puts it on <https://kebedeb.github.io/online-lab/>. This usually takes a few minutes. If Check fails, nothing is published and the old site stays up.
- **By hand:** on GitHub, **Actions** → **Site** → **Run workflow**. On `main` this checks and publishes; on another branch it only checks.

**When a check fails:** open the pull request's **Checks** tab (or the repository's **Actions** tab), click the failed run, then the red step. Its log shows the same error you would see running that command in `web/` on your computer, so run it locally to reproduce and fix it, then push again.

**The first time only:** in the repository's **Settings** → **Pages**, **Source** must be set to **GitHub Actions**. Otherwise Publish fails at its "configure pages" or "deploy" step.

## Tools for checking by hand

Add these to the page address:

- `?debug`: shows which renderer is drawing the wave, the grid size, the calculation time per frame, and a button that simulates the graphics card losing the picture (it should recover within about a second).
- `?renderer=2d`: uses the simpler Canvas 2D drawing that browsers without WebGL2 get. It should look much the same.
- Both together: `?debug&renderer=2d`.

To see the reduced-motion behaviour, turn on "reduce motion" in your system settings (Windows: Settings → Accessibility → Visual effects → Animation effects off; macOS: System Settings → Accessibility → Display → Reduce motion). The wave should start paused, with a **Play** button.

## Common problems

| What you see | What to do |
|---|---|
| `npm: command not found` or `'npm' is not recognized` | Node.js is not installed, or the terminal was open before you installed it. Install it (step 1) and open a new terminal. |
| `npm ci` fails with `EPERM` on Windows | A website server is still running. Stop it with `Ctrl + C` and run `npm ci` again. |
| `'vite' is not recognized` | The packages are missing or half installed. Run `npm ci` in `web/`. |
| The build stops with `... is not a valid sim.json` | The message names the file and lists each problem. Fix those fields and build again. |
| The build stops with `BASE_PATH looks like a Windows file path` | In Git Bash, write `BASE_PATH=online-lab` without the leading slash. |
| The wave looks flat and still | It may be paused (the button says **Play**), or your system asks for reduced motion. Press **Play**. |
| Nothing moves on the Stern–Gerlach page | That is normal: beams are still until you press **Fire one** or **Fire burst**. If your system asks for reduced motion, particles do not travel; only a gentle flash appears at the channel where each one lands. |
| `'eslint'`, `'tsc'` or `'vitest' is not recognized` although `node_modules` exists | The packages were installed by a different system (for example from WSL or another tool), which leaves no Windows launchers. Run `npm ci` in `web/` from Git Bash or PowerShell. |
| `npm ci` or the build stops with `Could not download ... numpy-...whl` | The first install needs the internet to fetch NumPy for Pyodide (step 2). Connect and run `npm run fetch:python` in `web/`. |
| `numpy-...whl does not match Pyodide's lock file, so it was not used.` | The downloaded file is not the one Pyodide expects (a broken download, or a proxy changed it). The bad file has been deleted; run `npm run fetch:python` again. If it keeps happening, do not work around it: tell Biruk. |
| `NumPy for Pyodide ... is not in web/.cache/...` in `npm test` | Run `npm run fetch:python` in `web/`. |
| The Wavefunctions lab says "The solver could not be loaded" | Check the connection and press **Retry**. As with the test page below, the files under `pyodide/` must load from the site's own address. |
| The test page stays on "Downloading Python" or shows an error | Check the connection and press **Try again**. In the browser's developer tools (F12 → Network), the files under `pyodide/` should load from the same address as the site. |
| `python` is not recognized, or opens the Microsoft Store (Windows) | Install Python from python.org and tick "Add python.exe to PATH"; open a new terminal. Not needed for the website itself. |
| `No module named pytest` or `No module named numpy` | The project's `.venv` is not active, or the packages are not installed in it. Activate it and run the `pip install` line in section 4. |
| The development server shows `403 Restricted` for a file | It only reads files in `web/`, `physics/` and `ee/`. A model file anywhere else in the repository is refused on purpose. |
