import { AREA_LABELS } from '../simulations'
import type { Simulation } from '../simulations/schema'

interface Props {
  simulations: Simulation[]
}

/**
 * Every simulation found at build time: name, subject, one sentence.
 * Items are not links yet, because simulation pages do not exist yet.
 */
export function SimulationList({ simulations }: Props) {
  return (
    <section id="simulations" className="sims" aria-labelledby="sims-title">
      <h2 id="sims-title" className="sims__title" tabIndex={-1}>
        Simulations
      </h2>

      {simulations.length === 0 ? (
        <div className="sims__empty">
          <p className="sims__empty-lead">No simulations yet.</p>
          <p className="sims__empty-body">
            The first ones are being built now, in physics and in electrical engineering. Each will
            appear here as soon as it is finished.
          </p>
          <p className="sims__empty-body">
            Until then, the wave at the top of this page is a working model. Change its speed and
            damping, and watch the surface respond.
          </p>
          <a className="button" href="#top">
            Back to the wave
          </a>
        </div>
      ) : (
        <ul className="sims__list">
          {simulations.map((sim) => (
            <li key={`${sim.area}/${sim.slug}`} className="sims__item">
              <h3 className="sims__name">{sim.name}</h3>
              <p className="sims__area">{AREA_LABELS[sim.area]}</p>
              {sim.description && <p className="sims__desc">{sim.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
