import { type ComponentType, type LazyExoticComponent, lazy } from 'react'
import { type Simulation, simulationPath } from './schema'

/** What every simulation view receives. */
export interface SimulationViewProps {
  simulation: Simulation
}

type ViewModule = { default: ComponentType<SimulationViewProps> }

/*
 * Every view, found automatically: a simulation at
 * <area>/<topic>/<simulation> (or <area>/<simulation>) has its view at
 * web/src/views/<same path>/index.tsx. Nothing is listed by hand. Each view
 * is a separate download, fetched only when its page opens.
 */
const loaders = import.meta.glob<ViewModule>('../views/**/index.tsx')

// lazy() fetches nothing until the component is first shown.
const views = new Map<string, LazyExoticComponent<ComponentType<SimulationViewProps>>>(
  Object.entries(loaders).map(([file, load]) => [file, lazy(load)]),
)

/** The view of a simulation, or undefined if it has none yet. */
export function findView(sim: Simulation): LazyExoticComponent<ComponentType<SimulationViewProps>> | undefined {
  return views.get(`../views/${simulationPath(sim)}/index.tsx`)
}
