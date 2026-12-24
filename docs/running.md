# Running the project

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

Open **<http://localhost:5173/>** in your browser. You should see a dark page called "Online Lab" with a moving wave behind the text. Move the mouse across it or tap it to make waves. In the panel at the bottom right, drag the sliders to change the wave speed `c` and damping `γ`; point at or click either symbol in the equation and its slider lights up.

When you save a file, the page updates by itself.

### Finding the simulations

Click **Browse simulations**, or scroll down to the "Simulations" section. There are no simulations yet, so it says "No simulations yet."

A simulation appears in that list automatically when its folder has a `sim.json`, for example `physics/pendulum/sim.json`. Nothing else needs to change. If a `sim.json` is wrong, the build stops and names the file and every problem in it. See "sim.json" in `CLAUDE.md` for the fields.

### Stopping

Press `Ctrl + C` in the terminal where the server is running.

## 4. Check your work

Run these from `web/` before handing work over. Each should finish without errors.

```sh
npm test            # all tests; ends with "Tests  31 passed" (the number will grow)
npm run lint        # code style checks; prints nothing when all is well
npm run typecheck   # TypeScript checks; prints nothing when all is well
npm run build       # builds the finished site into web/dist/
```

Running only some tests:

```sh
npx vitest run src/home/wave/model.test.ts   # one test file
npx vitest run -t "damping"                  # only tests whose name contains "damping"
npm run test:watch                           # rerun tests each time you save
```

The wave tests print the numbers they measured, such as the frequency error and how much the edges reflect.

## 5. View the finished site

After `npm run build`:

```sh
npm run preview
```

Open **<http://localhost:4173/>**. This is the site exactly as it will be published. Stop it with `Ctrl + C`.

### Building for a subpath (as GitHub Pages will serve it)

GitHub Pages serves the site from a subpath such as `https://<user>.github.io/<repo>/`. Tell the build that subpath with `BASE_PATH`:

- **Git Bash:** `BASE_PATH=online-lab npm run build`
  Leave out the leading slash. Git Bash turns `/online-lab/` into a Windows folder path; the build notices and stops with an explanation.
- **PowerShell:** `$env:BASE_PATH='/online-lab/'; npm run build` (afterwards, `Remove-Item Env:BASE_PATH` to clear it)
- **macOS and Linux (untested):** `BASE_PATH=/online-lab/ npm run build`

Publishing is not set up yet.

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
