// @vitest-environment jsdom
// The panel's Direction control (two buttons in a field row) is exactly as
// wide as the number boxes above it, so it never sticks out of the panel.
// jsdom does no layout, so this checks the rules that make it fit; the
// widths 360–1440 px were checked in Chrome (see report.md).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(import.meta.dirname, 'Wavefunctions.css'), 'utf8')

describe('the Direction control in the panel', () => {
  it('fills its column and lets its buttons shrink', () => {
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    document.body.innerHTML = `
      <aside class="wf-panel"><div class="wf-field">
        <span class="wf-field__label">Direction</span>
        <div class="wf-segmented" role="radiogroup">
          <button class="wf-segmented__option">Left</button><button class="wf-segmented__option">Right</button>
        </div>
      </div></aside>`
    const group = document.querySelector('.wf-segmented')!
    expect(getComputedStyle(group).width).toBe('100%')
    expect(getComputedStyle(group).minWidth).toMatch(/^0(px)?$/)
    for (const option of document.querySelectorAll('.wf-segmented__option')) {
      expect(getComputedStyle(option).minWidth).toMatch(/^0(px)?$/)
      const s = getComputedStyle(option)
      expect(s.flexGrow).toBe('1')
      expect(s.flexBasis).toMatch(/^0(px)?$/)
    }
  })
})
