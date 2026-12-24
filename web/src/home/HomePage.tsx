import { useState } from 'react'
import type { MouseEvent } from 'react'
import { PageTitle } from '../common/PageTitle'
import { SITE_NAME } from '../site'
import { simulations } from '../simulations'
import { SimulationList } from './SimulationList'
import { WaveDebug } from './WaveDebug'
import { WaveField, type WaveStats } from './wave/WaveField'
import './HomePage.css'

const query = new URLSearchParams(window.location.search)
const DEBUG = query.has('debug')
const FORCE_CANVAS = query.get('renderer') === '2d'

/** The home-page wave's fixed settings: wave speed (m/s) and damping (1/s). */
const WAVE_SPEED = 1
const DAMPING = 0.25

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/** Scroll to an in-page section and move keyboard focus to its heading. */
function jumpTo(e: MouseEvent<HTMLAnchorElement>, id: string, focusId: string) {
  const target = document.getElementById(id)
  if (!target) return
  e.preventDefault()
  target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  document.getElementById(focusId)?.focus({ preventScroll: true })
  history.replaceState(null, '', `#${id}`)
}

export function HomePage() {
  // With reduced motion, the wave starts paused, with a visible play button.
  const [paused, setPaused] = useState(prefersReducedMotion)
  const [stats, setStats] = useState<WaveStats | null>(null)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)

  return (
    <>
      <main>
        <section className="hero" id="top" aria-labelledby="page-title">
          <WaveField
            c={WAVE_SPEED}
            gamma={DAMPING}
            paused={paused}
            forceCanvas={FORCE_CANVAS}
            onStats={DEBUG ? setStats : undefined}
            canvasRef={DEBUG ? setCanvas : undefined}
          />
          <div className="hero__scrim" aria-hidden="true" />

          <div className="hero__words">
            <PageTitle className="hero__title">{SITE_NAME}</PageTitle>
            <p className="hero__lede">
              Change a value in a physics or electrical model, watch what happens, and see the math
              behind it.
            </p>
            <a
              className="button button--primary hero__cta"
              href="#simulations"
              data-no-wave
              onClick={(e) => jumpTo(e, 'simulations', 'sims-title')}
            >
              Browse simulations
            </a>
          </div>

          {/* Kept for accessibility: moving content needs a way to stop it, and
              with reduced motion the wave starts paused (docs/design.md). */}
          <button
            type="button"
            className="button hero__play"
            data-no-wave
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            aria-label={paused ? 'Play the background animation' : 'Pause the background animation'}
          >
            {paused ? 'Play' : 'Pause'}
          </button>

          {DEBUG && <WaveDebug stats={stats} canvas={canvas} />}
        </section>

        <SimulationList simulations={simulations} />
      </main>
      <footer className="footer">
        <p>{SITE_NAME} runs entirely in your browser. Nothing you do here is sent anywhere.</p>
      </footer>
    </>
  )
}
