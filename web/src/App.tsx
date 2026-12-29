import { lazy, Suspense, useLayoutEffect } from 'react'
import { type Route, routeKey, setPartOwners, splitPart, useHashRoute } from './common/hashRoute'
import { MessagePage } from './common/SimulationLayout'
import { HomePage } from './home/HomePage'
import { SITE_NAME } from './site'
import { simulations } from './simulations'
import { simulationPath } from './simulations/schema'
import { SimulationPage } from './simulations/SimulationPage'
import { isTestPath, TestPage, testPageTitle } from './test-pages/TestPage'

// A simulation's page owns the addresses one segment below it (its tabs).
setPartOwners((path) => simulations.some((s) => simulationPath(s) === path))

// Small, and only for the few who open it: loaded when opened.
const CreditsPage = lazy(() => import('./credits/CreditsPage'))

function titleFor(route: Route): string {
  if (route.kind === 'home') return SITE_NAME
  if (route.path === 'credits') return `Credits – ${SITE_NAME}`
  if (isTestPath(route.path)) return `${testPageTitle(route.path)} – ${SITE_NAME}`
  const page = splitPart(route.path).page
  const sim = simulations.find((s) => simulationPath(s) === page)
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

  if (route.kind === 'page' && route.path === 'credits') {
    return (
      <Suspense
        fallback={
          <MessagePage title="Credits" loading>
            <p>Loading…</p>
          </MessagePage>
        }
      >
        <CreditsPage key={key} />
      </Suspense>
    )
  }
  if (route.kind === 'page' && isTestPath(route.path)) return <TestPage key={key} path={route.path} />
  if (route.kind === 'page') {
    return (
      <SimulationPage
        key={key}
        path={splitPart(route.path).page}
        simulation={simulations.find((s) => simulationPath(s) === splitPart(route.path).page)}
      />
    )
  }
  return <HomePage />
}
