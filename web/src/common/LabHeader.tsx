import type { ReactNode } from 'react'
import { PageTitle } from './PageTitle'
import { ALL_SIMULATIONS_HREF } from './SimulationLayout'
import './Lab.css'

/** The top bar of a full-window lab: the way back, the title, and anything at its right end. */
export function LabHeader({ title, end }: { title: ReactNode; end?: ReactNode }) {
  return (
    <header className="lab__header">
      <a className="lab__back" href={ALL_SIMULATIONS_HREF}>
        ← All simulations
      </a>
      <PageTitle className="lab__title">{title}</PageTitle>
      {end && <div className="lab__header-end">{end}</div>}
    </header>
  )
}
