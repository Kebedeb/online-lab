import { useMemo, useState } from 'react'
import { splitPart, useHashRoute } from '../../../../common/hashRoute'
import '../../../../common/Lab.css'
import { simulationPath } from '../../../../simulations/schema'
import type { SimulationViewProps } from '../../../../simulations/views'
import { type Tab, type View } from './labParts'
import { MovingLab } from './MovingLab'
import { PARTS, StatesLab, type StatesTab } from './StatesLab'
import type { WaveParts } from './graphs'
import { defaultSolver, type Solver } from './useSolver'
import './Wavefunctions.css'

export default function WavefunctionsPage({ simulation }: SimulationViewProps) {
  return <WavefunctionsLab page={simulationPath(simulation)} />
}

const PART_OF: Record<Tab, string> = { bound: '', mix: '/superposition', moving: '/moving' }

/** The tab, from the address (so it can be linked to, and Back works), or kept here when there is no address (tests). */
function useTab(page?: string): [Tab, (t: Tab) => void] {
  const route = useHashRoute()
  const [local, setLocal] = useState<Tab>('bound')
  if (!page) return [local, setLocal]
  const part = route.kind === 'page' ? splitPart(route.path).part : null
  const tab: Tab = part === 'superposition' ? 'mix' : part === 'moving' ? 'moving' : 'bound'
  return [tab, (t: Tab) => (location.hash = `#/${page}${PART_OF[t]}`)]
}

/**
 * The lab: Bound states and Superposition share one potential; Moving
 * particle has its own surroundings and particle. Both stay mounted once
 * seen (the hidden one keeps everything), and they share the view, the
 * wavefunction's part switches and the Python solver. `makeSolver` is for
 * tests, which pass a stand-in for Python.
 */
export function WavefunctionsLab({ makeSolver, page }: { makeSolver?: () => Solver; page?: string }) {
  const [tab, setTab] = useTab(page)
  const [statesTab, setStatesTab] = useState<StatesTab>(tab === 'moving' ? 'bound' : tab)
  if (tab !== 'moving' && tab !== statesTab) setStatesTab(tab)
  const [movingSeen, setMovingSeen] = useState(tab === 'moving')
  if (tab === 'moving' && !movingSeen) setMovingSeen(true)
  const [view, setView] = useState<View>('density')
  const [parts, setParts] = useState<WaveParts>(PARTS)
  // One solver for both: Python loads once.
  const solverFor = useMemo(() => {
    let made: Solver | null = null
    return () => (made ??= (makeSolver ?? defaultSolver)())
  }, [makeSolver])
  const shared = { view, onView: setView, parts, onParts: setParts }
  return (
    <>
      <div className="wf-tab-host" hidden={tab === 'moving'}>
        <StatesLab makeSolver={solverFor} tab={statesTab} onTab={setTab} active={tab !== 'moving'} {...shared} />
      </div>
      {movingSeen && (
        <div className="wf-tab-host" hidden={tab !== 'moving'}>
          <MovingLab makeSolver={solverFor} onTab={setTab} active={tab === 'moving'} {...shared} />
        </div>
      )}
    </>
  )
}
