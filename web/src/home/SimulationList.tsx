import { pageHref } from '../common/hashRoute'
import { AREA_LABELS } from '../simulations'
import { type Area, type Simulation, simulationPath, topicLabel } from '../simulations/schema'

interface Props {
  simulations: Simulation[]
}

interface AreaGroup {
  area: Area
  /** Simulations with no topic folder, listed directly under the area. */
  loose: Simulation[]
  topics: { topic: string; items: Simulation[] }[]
}

/** Group by area, then topic. The input is already sorted by area, topic, name. */
export function groupSimulations(simulations: Simulation[]): AreaGroup[] {
  const groups: AreaGroup[] = []
  for (const sim of simulations) {
    let group = groups.find((g) => g.area === sim.area)
    if (!group) {
      group = { area: sim.area, loose: [], topics: [] }
      groups.push(group)
    }
    if (!sim.topic) {
      group.loose.push(sim)
      continue
    }
    let topic = group.topics.find((t) => t.topic === sim.topic)
    if (!topic) {
      topic = { topic: sim.topic, items: [] }
      group.topics.push(topic)
    }
    topic.items.push(sim)
  }
  return groups
}

function Items({ items }: { items: Simulation[] }) {
  return (
    <ul className="sims__list">
      {items.map((sim) => (
        <li key={simulationPath(sim)} className="sims__item">
          <a className="sims__name" href={pageHref(simulationPath(sim))}>
            {sim.name}
          </a>
          {sim.description && <p className="sims__desc">{sim.description}</p>}
        </li>
      ))}
    </ul>
  )
}

/** Every simulation found at build time, grouped by area and topic. Each links to its page. */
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
        </div>
      ) : (
        groupSimulations(simulations).map((group) => (
          <section key={group.area} className="sims__area" aria-labelledby={`area-${group.area}`}>
            <h3 id={`area-${group.area}`} className="sims__area-title">
              {AREA_LABELS[group.area]}
            </h3>
            {group.loose.length > 0 && <Items items={group.loose} />}
            {group.topics.map((t) => (
              <div key={t.topic} className="sims__topic">
                <h4 className="sims__topic-title">{topicLabel(t.topic)}</h4>
                <Items items={t.items} />
              </div>
            ))}
          </section>
        ))
      )}
    </section>
  )
}
