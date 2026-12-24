import { useLayoutEffect } from 'react'
import { type Route, routeKey, useHashRoute } from './common/hashRoute'
import { HomePage } from './home/HomePage'
import { SITE_NAME } from './site'
import { simulations } from './simulations'
import { simulationPath } from './simulations/schema'
import { SimulationPage } from './simulations/SimulationPage'

function titleFor(route: Route): string {
  if (route.kind === 'home') return SITE_NAME
  const sim = simulations.find((s) => simulationPath(s) === route.path)
  return `${sim ? sim.name : 'Page not found'} – ${SITE_NAME}`
}

export default function App() {
  const route = useHashRoute()
  const key = routeKey(route)

  useLayoutEffect(() => {
    document.title = titleFor(route)
  })

  // A new page starts at its top. On the home page, "#simulations" scrolls to
  // the list, also when arriving with the back button or a saved address.
  const section = route.kind === 'home' ? route.section : null
  useLayoutEffect(() => {
    const target = section ? document.getElementById(section) : null
    if (target) {
      target.scrollIntoView({ block: 'start' })
      const heading = target.querySelector<HTMLElement>('h2[tabindex]')
      if (heading && document.activeElement?.id === 'page-title') heading.focus({ preventScroll: true })
    } else {
      window.scrollTo(0, 0)
    }
  }, [key, section])

  if (route.kind === 'page') {
    return (
      <SimulationPage
        key={key}
        path={route.path}
        simulation={simulations.find((s) => simulationPath(s) === route.path)}
      />
    )
  }
  return <HomePage />
}
