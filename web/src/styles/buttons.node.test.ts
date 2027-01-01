// @vitest-environment jsdom
// Every disabled button, on every page, stays readable: its text against what
// is behind it has a contrast of at least 4.5:1 (WCAG AA for normal text).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

/** Every style sheet of the site, as text. */
function sheetsIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sheetsIn(path)
    return name.endsWith('.css') ? [readFileSync(path, 'utf8')] : []
  })
}
const sheets = sheetsIn(SRC)
const tokens = readFileSync(join(SRC, 'styles/tokens.css'), 'utf8')
const vars = new Map([...tokens.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
function resolve(value: string): string {
  let v = value.trim()
  for (let i = 0; i < 10 && v.includes('var('); i++) v = v.replace(/var\((--[\w-]+)\)/g, (_, name: string) => vars.get(name) ?? '')
  return v
}
function rgb(color: string): [number, number, number] | null {
  const c = resolve(color)
  const hex = /^#([0-9a-f]{6})$/i.exec(c)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as [number, number, number]
  const fn = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(c)
  if (fn && (fn[4] === undefined || Number(fn[4]) === 1)) return [Number(fn[1]), Number(fn[2]), Number(fn[3])]
  return null // transparent, or not a color
}
function luminance([r, g, b]: [number, number, number]) {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
// jsdom does not split the `background` shorthand, so read either one.
const backOf = (el: Element) => {
  const style = getComputedStyle(el)
  return rgb(style.backgroundColor) ?? rgb(style.getPropertyValue('background'))
}
function contrast(a: [number, number, number], b: [number, number, number]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Every button class the pages use, each in the place where it appears.
const CASES: [string, string][] = [
  ['plain', '<button class="button" disabled>Undo</button>'],
  ['primary', '<button class="button button--primary" disabled>Play</button>'],
  ['bar primary (Play)', '<footer class="lab-bar"><button class="button button--primary wf-play" disabled>Play</button></footer>'],
  ['bar plain (Step)', '<footer class="lab-bar"><button class="button" disabled>Step</button></footer>'],
  ['small', '<aside class="wf-panel"><button class="button wf-small-button" disabled>Remove</button></aside>'],
  ['level arrow', '<aside class="wf-panel"><button class="button wf-stepper__arrow" disabled>‹</button></aside>'],
  ['Stern–Gerlach menu item', '<div class="sg-menu"><button class="sg-menu__item" disabled>Fire</button></div>'],
]

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('disabled buttons', () => {
  it.each(CASES)('%s: the text stays readable', (_, html) => {
    for (const text of sheets) {
      const style = document.createElement('style')
      style.textContent = text.replace(/@import[^;]+;/g, '')
      document.head.append(style)
    }
    document.body.innerHTML = `<div class="lab">${html}</div>`
    const button = document.querySelector('button')!
    const color = rgb(getComputedStyle(button).color)
    expect(color).not.toBeNull()
    // What shows behind the text: the button's own background, or else the
    // nearest painted ancestor's, or else the page's.
    let back: [number, number, number] | null = null
    for (let el: Element | null = button; el && !back; el = el.parentElement) back = backOf(el)
    back ??= rgb('var(--bg)')!
    const panel = rgb('var(--panel)')!
    expect(contrast(color!, back)).toBeGreaterThanOrEqual(4.5)
    // Also readable if it sits on a panel instead.
    if (backOf(button) === null) expect(contrast(color!, panel)).toBeGreaterThanOrEqual(4.5)
  })
})
