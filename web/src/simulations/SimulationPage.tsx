import { Component, Suspense } from 'react'
import type { ReactNode } from 'react'
import { MessagePage } from '../common/SimulationLayout'
import type { Simulation } from './schema'
import { findView } from './views'

/** Shows a message instead of a blank page if a view fails to download or crashes. */
class ViewErrorBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <MessagePage title={this.props.name}>
        <p>This simulation could not be opened. Check your connection, then reload the page.</p>
      </MessagePage>
    )
  }
}

export function SimulationPage({ simulation, path }: { simulation: Simulation | undefined; path: string }) {
  if (!simulation) {
    return (
      <MessagePage title="Page not found">
        <p>
          There is no simulation at <span className="reading">#/{path}</span>. The address may be
          mistyped, or the simulation may have moved.
        </p>
        <a className="button" href="#simulations">
          See all simulations
        </a>
      </MessagePage>
    )
  }

  const View = findView(simulation)
  if (!View) {
    return (
      <MessagePage title={simulation.name}>
        {simulation.description && <p>{simulation.description}</p>}
        <p>This simulation is listed, but its page has not been built yet.</p>
        <a className="button" href="#simulations">
          See all simulations
        </a>
      </MessagePage>
    )
  }

  return (
    <ViewErrorBoundary key={path} name={simulation.name}>
      <Suspense
        fallback={
          <MessagePage title={simulation.name} loading>
            <p className="sim-page__loading">Loading…</p>
          </MessagePage>
        }
      >
        {/* findView returns the same component every time (each is created once,
            when views.ts loads), so its state is not reset on re-render. */}
        {/* eslint-disable-next-line react-hooks/static-components */}
        <View simulation={simulation} />
      </Suspense>
    </ViewErrorBoundary>
  )
}
