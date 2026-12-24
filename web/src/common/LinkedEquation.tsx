import { useLayoutEffect, useRef } from 'react'
import type { FocusEvent, KeyboardEvent, PointerEvent } from 'react'
import type { LinkedHighlight } from './useLinkedHighlight'
import './LinkedEquation.css'

export interface LinkedSymbol {
  /** Matches \htmlData{sym=<key>}{...} in the TeX. */
  key: string
  /** Spoken name, e.g. "Wave speed c". */
  label: string
  /** CSS color variable of the quantity, e.g. "--q4". */
  color: string
}

interface Props {
  /**
   * The equation as HTML, rendered at build time:
   * `import html from './equation.tex?katex'`. In the TeX, wrap each linked
   * symbol as \htmlData{sym=<key>}{<symbol>}.
   */
  html: string
  symbols: LinkedSymbol[]
  /** The equation in words, for screen readers. */
  description: string
  link: LinkedHighlight
  /** Enter or Space on a symbol: usually moves focus to its control. */
  onActivate?: (key: string) => void
}

/**
 * KaTeX hides its visual output from screen readers (aria-hidden on
 * .katex-html), which would also hide the focusable symbols inside it. Undo
 * that, and instead hide every part of the equation that is not, and does not
 * contain, a linked symbol. A screen reader then hears the written
 * description plus one labelled button per symbol, not stray glyphs.
 */
function exposeOnlySymbols(root: HTMLElement): void {
  for (const el of root.querySelectorAll('[aria-hidden="true"]')) el.removeAttribute('aria-hidden')
  const hideOthers = (parent: Element) => {
    for (const child of parent.children) {
      if (child.matches('[data-sym]')) continue
      if (child.querySelector('[data-sym]')) hideOthers(child)
      else child.setAttribute('aria-hidden', 'true')
    }
  }
  hideOthers(root)
}

function symbolOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-sym]') : null
}

/**
 * An equation whose symbols are linked to controls. Pointing at, focusing or
 * tapping a symbol lights it up through `link`; whatever else reads `link`
 * (a slider, a plot) lights up with it.
 */
export function LinkedEquation({ html, symbols, description, link, onActivate }: Props) {
  const ref = useRef<HTMLSpanElement>(null)

  // Make each linked symbol a labelled, focusable button.
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    exposeOnlySymbols(root)
    for (const el of root.querySelectorAll<HTMLElement>('[data-sym]')) {
      const sym = symbols.find((s) => s.key === el.dataset.sym)
      if (!sym) continue
      el.tabIndex = 0
      el.setAttribute('role', 'button')
      el.setAttribute('aria-label', sym.label)
      el.style.setProperty('--qty', `var(${sym.color})`)
    }
  }, [html, symbols])

  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    for (const el of root.querySelectorAll<HTMLElement>('[data-sym]')) {
      const on = el.dataset.sym === link.active
      el.toggleAttribute('data-active', on)
      el.setAttribute('aria-pressed', String(on))
    }
  }, [html, link.active])

  const keyOf = (target: EventTarget | null) => symbolOf(target)?.dataset.sym ?? null

  return (
    <div className="linked-equation">
      <p className="visually-hidden">{description}</p>
      <span
        ref={ref}
        className="linked-equation__tex"
        onPointerOver={(e: PointerEvent) => {
          const key = keyOf(e.target)
          if (key) link.onHover(key)
        }}
        onPointerOut={(e: PointerEvent) => {
          const from = symbolOf(e.target)
          if (from && !from.contains(e.relatedTarget as Node | null)) link.onHover(null)
        }}
        onFocus={(e: FocusEvent) => {
          const key = keyOf(e.target)
          if (key) link.onFocusChange(key)
        }}
        onBlur={(e: FocusEvent) => {
          if (keyOf(e.target)) link.onFocusChange(null)
        }}
        onClick={(e) => {
          const el = symbolOf(e.target)
          if (!el?.dataset.sym) return
          // Taps on touch screens do not always focus; set it explicitly.
          el.focus()
          link.onFocusChange(el.dataset.sym)
        }}
        onKeyDown={(e: KeyboardEvent) => {
          const key = keyOf(e.target)
          if (key && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            onActivate?.(key)
          }
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  )
}
