# Design

How the site should look, move, and feel. Values here are starting points: change them when something better is found, and update this file when you do.

## The idea in one line

**A dark, quiet laboratory where the physics is the only thing that glows.**

The home page is a living wave that visitors can disturb. Inside a simulation, the site becomes a calm, precise instrument. Dark comes first, and a light version comes later.

## Three rules

1. **Color belongs to the data.** Buttons, panels, and text are neutral. Bright color appears only where it stands for a physical quantity.
2. **Motion comes from the model.** Things move because a calculation moved them. The interface itself only fades and slides briefly.
3. **Equations are controls.** On a page that shows an equation, point at a symbol, and its slider and its part of the picture light up with it. This is the site's signature. Not every page needs an equation.

## Inspiration

[Calystria](https://calystria.com/) is a reference for quality.

**Learn from it**
- The picture is large and the controls sit in a side panel.
- Live plots appear next to the main view.
- Assumptions and numerical settings are stated openly.
- It still works, with an explanation, when 3D graphics are unavailable.

**Do differently**
- Fewer buttons. Show only what the current simulation needs.
- No welcome window covering the simulation. Let people touch it straight away.
- No accounts, paid features, or follow prompts.
- Equations that respond, not just equations on display.

Do not copy its name, wording, layout details, artwork, or code.

## Color

Define these once as CSS variables. Components use the variable names, never raw values, so that a light version can be added by changing one place.

| Variable | Value | Use |
|---|---|---|
| `--bg` | `#0B0D0E` | Page background |
| `--panel` | `#131718` | Panels |
| `--line` | `#252A2B` | Decorative dividers |
| `--control` | `#6B7573` | Outlines of buttons, sliders, and inputs |
| `--text` | `#E9ECEA` | Main text, active controls, keyboard focus |
| `--muted` | `#9AA3A1` | Secondary text |

Colors for quantities:

| Variable | Value |
|---|---|
| `--q1` | `#F2B134` amber |
| `--q2` | `#56C4E8` cyan |
| `--q3` | `#FF7A5C` coral |
| `--q4` | `#3CCB9B` green |
| `--q5` | `#B79CFF` violet |

- A quantity keeps its color everywhere within a simulation: symbol, slider, and plot.
- Never rely on color alone. Also use a label, line style, or marker.
- For values that go above and below zero, blend from cyan through the background to amber.
- Avoid rainbow color scales, purple gradients, and glowing panel borders.

## Type

- **Instrument Sans** for headings and text
- **IBM Plex Mono** for numbers, units, and readings
- **KaTeX's own font** for equations

Host the fonts with the site. Body text is at least 16px. Numbers that update use fixed-width digits so they do not jitter. Use sentence case rather than wide-spaced capitals.

## Shape and space

- Corners are nearly square (4px or less). No pill-shaped buttons.
- Separate things with space and thin lines, not stacks of boxes and shadows.
- Align to a clear grid, and give the picture most of the screen.

## Home page

1. **The wave.** It fills the first screen and is a real calculation of the wave equation. Moving or tapping disturbs it. It moves gently by itself so the page is never still.
2. **The words.** The site name and one button leading to the simulations, nothing else: no sentence and no equation. The text must stay readable over the wave.
3. **The simulations.** A simple list with name, subject, and one sentence each. Later, each one can show a small preview taken from its own model.

## Simulation page

Simulation pages are visual tools for people who already know the basics. They have no explanatory text: the physics is explained in each model's `README.md`, not on the page.

The side-panel layout below is the default. A simulation may use its own layout when that suits it better. The Stern–Gerlach lab does: a full-window bench, with every control in a bar along the bottom.

```text
┌──────────────────────────────────────────────────────┐
│ ← All simulations        Name                        │
├─────────────────────────────────────┬────────────────┤
│                                     │ Equation       │
│                                     │                │
│          Main picture               │ Sliders        │
│                                     │                │
│                                     │ Readings       │
├─────────────────────────────────────┤                │
│ Play  Step  Reset  Speed     Time   │                │
├─────────────────────────────────────┴────────────────┤
│ Plots                                                │
└──────────────────────────────────────────────────────┘
```

The equation appears only on pages that have one. On a phone, everything stacks: picture, playback, equation and sliders, plots.

## Wavefunctions lab: colors and line styles

Each quantity has one color and one line style everywhere in the lab: curve, legend sample, values and readout. The legend shows a short sample of the actual line, never a color name.

| Quantity | Color | Line |
|---|---|---|
| Potential V(x) | `--text` | solid, 2 px |
| Energy levels | `--control` | solid, 1 px |
| Selected level | `--q1` amber | solid, 2 px, glow |
| Probability density \|Ψ\|² | `--q1` amber | solid, glow |
| Real part Re Ψ | `--q2` cyan | solid, glow |
| Imaginary part Im Ψ | `--q3` coral | dashed 8/6, glow (drawn over Re) |
| Magnitude \|Ψ\| | `--q5` violet | dotted, 2.5 px, glow |
| Chosen region | `--q4` green | filled under \|Ψ\|², edges as small grips |
| Phase of Ψ | cyan → amber → coral → violet around the circle | fills the area under \|Ψ\| |
| Classically forbidden | a faint tint | |
| Beyond a hard wall | hatching, with the wall as a solid line | |
| Levels in a mix | `--q1` amber | solid, 2 px, glow; brighter for a larger share (opacity 0.3 + 0.7 × share ÷ largest share) |
| Average energy ⟨E⟩ | `--text` | dashed 8/6, 1 px, no glow; label "⟨E⟩" at the left end |
| Measurements | `--text` at 0.2 opacity | filled bars behind \|Ψ\|², on its scale; legend "Measurements (N)" |

| Particle energy (Moving particle) | `--q1` amber | dashed 8/6, 1.5 px, no glow, across the whole graph; its handle has an amber outline |
| Packet arrow (Moving particle, at 0 fs only) | `--text` | solid 1.5 px with an open arrowhead, at half the hump's height; its length follows the speed; round handle at the tip, square amber-outlined handle on the hump |
| Chances (Moving particle) | `--muted`, the largest (≥ 50%) in `--text` | `--font-mono` numbers at `--text-xl` (`--text-lg` in Both, `--text-md` on a phone), weight 500, tabular, as on the Stern–Gerlach bench; the side's name beside them in `--text-sm` `--muted`; at the top of the density graph, which keeps room above the highest point the run reaches |

- The glow follows the line's own dashes and dots, so dashed and dotted lines stay distinct.
- The phase has a round color key with 0°, 90°, 180° and 270° marked. Colors run counterclockwise from 0° at the right: cyan, amber (90°), coral (180°), violet (270°).
- Labels and handles are HTML over the canvas, in `--font-mono` for numbers. On a phone, level labels sit in the right margin and combined labels are shortened ("E₁–₈").

## Movement

- Interface changes take 120 to 200 milliseconds, with no bouncing.
- Nothing slides in as the visitor scrolls.
- With the reduced-motion setting on, the wave starts paused, with a visible play button.
- Pause animation when it is off screen or the tab is hidden.

## Everyone should be able to use it

- Everything works with a keyboard, with a clearly visible focus outline.
- Anything shown by pointing also appears on keyboard focus and on tap.
- Text contrast is at least 4.5 to 1. Control outlines are at least 3 to 1.
- If advanced graphics are unavailable, show a simpler picture, not an empty space.

## Words

Plain and short. Say what something does: "Reset", "Wave speed", "This model ignores air resistance." Avoid grand claims about unlocking the universe.
