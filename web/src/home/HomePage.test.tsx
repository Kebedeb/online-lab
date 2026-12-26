// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SITE_NAME } from '../site'
import { HomePage } from './HomePage'

// jsdom has no WebGL or 2D canvas; the wave is tested on its own in wave/.
vi.mock('./wave/WaveField', () => ({ WaveField: () => null }))

beforeEach(() => {
  // jsdom has neither; the page asks for both.
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  history.replaceState(null, '', '#')
})

afterEach(cleanup)

describe('home page', () => {
  it('shows only the site name and one button on the first screen', () => {
    render(<HomePage />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0].textContent).toBe(SITE_NAME)

    const words = headings[0].parentElement!
    expect(words.querySelectorAll('p')).toHaveLength(0)
    expect(words.querySelectorAll('a, button')).toHaveLength(1)
    expect(words.textContent).toBe(`${SITE_NAME}Browse simulations`)
  })

  it('moves to the simulation list when the button is clicked', async () => {
    const user = userEvent.setup()
    render(<HomePage />)
    await user.click(screen.getByRole('link', { name: 'Browse simulations' }))
    expect(document.getElementById('simulations')!.scrollIntoView).toHaveBeenCalled()
    expect(document.activeElement).toBe(document.getElementById('sims-title'))
    expect(location.hash).toBe('#simulations')
  })

  it('moves to the simulation list from the keyboard', async () => {
    const user = userEvent.setup()
    render(<HomePage />)
    const button = screen.getByRole('link', { name: 'Browse simulations' })
    await user.tab()
    // The title takes focus only when sent there; the button comes first.
    expect(document.activeElement).toBe(button)
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(document.getElementById('sims-title'))
    expect(location.hash).toBe('#simulations')
  })
})
