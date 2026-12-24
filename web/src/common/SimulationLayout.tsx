import type { ReactNode } from 'react'
import { PageTitle } from './PageTitle'
import './SimulationLayout.css'

interface Props {
  title: string
  /** One plain sentence under the title. */
  lede?: ReactNode
  /** The main picture: most of the screen. */
  picture: ReactNode
  /** Play, step, reset, speed: under the picture. */
  playback?: ReactNode
  /** Equation, sliders and readings: beside the picture. */
  side?: ReactNode
  plots?: ReactNode
  /** How it works, assumptions and limits. */
  explanation?: ReactNode
}

/** Back to the home page's list. A relative address, so it works under any subpath. */
export const ALL_SIMULATIONS_HREF = '#simulations'

/**
 * The simulation page layout from docs/design.md:
 *
 *   ← All simulations   Name
 *   picture             | equation, sliders, readings
 *   playback            |
 *   plots
 *   how it works, assumptions and limits
 *
 * On a phone everything stacks in that order: picture, playback, side,
 * plots, explanation.
 */
export function SimulationLayout({ title, lede, picture, playback, side, plots, explanation }: Props) {
  return (
    <div className="sim-page">
      <header className="sim-page__header">
        <a className="sim-page__back" href={ALL_SIMULATIONS_HREF}>
          ← All simulations
        </a>
        <div className="sim-page__heading">
          <PageTitle className="sim-page__title">{title}</PageTitle>
          {lede && <p className="sim-page__lede">{lede}</p>}
        </div>
      </header>
      <main className="sim-page__main">
        <section className="sim-page__picture" aria-label="Picture">
          {picture}
        </section>
        {playback && (
          <section className="sim-page__playback" aria-label="Playback">
            {playback}
          </section>
        )}
        {side && <aside className="sim-page__side">{side}</aside>}
        {plots && <section className="sim-page__plots">{plots}</section>}
        {explanation && <section className="sim-page__explanation">{explanation}</section>}
      </main>
    </div>
  )
}

/** A short page for an address with nothing to show, using the same frame. */
export function MessagePage({
  title,
  children,
  loading = false,
}: {
  title: string
  children: ReactNode
  /** A placeholder while the page downloads: its title leaves focus for the real one. */
  loading?: boolean
}) {
  return (
    <div className="sim-page">
      <header className="sim-page__header">
        <a className="sim-page__back" href={ALL_SIMULATIONS_HREF}>
          ← All simulations
        </a>
        <div className="sim-page__heading">
          <PageTitle className="sim-page__title" takesFocus={!loading}>
            {title}
          </PageTitle>
        </div>
      </header>
      <main className="sim-page__message">{children}</main>
    </div>
  )
}
