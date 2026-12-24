/**
 * Reads the wave's colors from the design tokens, so that the drawing code
 * holds no color values of its own and a future light theme needs no change
 * here.
 */

export type RGB = [number, number, number]

export interface WavePalette {
  background: RGB
  negative: RGB
  positive: RGB
  /** Light glinting off the surface. */
  sheen: RGB
}

/** "#RRGGBB", "#RGB" or "rgb(r, g, b)" → [0..1, 0..1, 0..1]. */
export function parseColor(value: string): RGB | null {
  const v = value.trim()
  let m = /^#([0-9a-f]{6})$/i.exec(v)
  if (m) {
    const n = parseInt(m[1], 16)
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  }
  m = /^#([0-9a-f]{3})$/i.exec(v)
  if (m) {
    return [...m[1]].map((h) => parseInt(h + h, 16) / 255) as RGB
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v)
  if (m) return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255]
  return null
}

/**
 * Resolve a CSS variable to a color. Variables may point at other variables
 * (e.g. --diverging-negative: var(--q2)), so it is resolved through a probe
 * element rather than read as text.
 */
function resolveVar(name: string, probe: HTMLElement): RGB {
  probe.style.color = `var(${name})`
  const rgb = parseColor(getComputedStyle(probe).color)
  if (!rgb) throw new Error(`design token ${name} did not resolve to a color`)
  return rgb
}

export function readWavePalette(host: HTMLElement = document.documentElement): WavePalette {
  const probe = document.createElement('span')
  probe.style.display = 'none'
  host.appendChild(probe)
  try {
    return {
      background: resolveVar('--bg', probe),
      negative: resolveVar('--diverging-negative', probe),
      positive: resolveVar('--diverging-positive', probe),
      sheen: resolveVar('--text', probe),
    }
  } finally {
    probe.remove()
  }
}
