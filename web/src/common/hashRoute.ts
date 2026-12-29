import { useSyncExternalStore } from 'react'
import { requestTitleFocus } from './PageTitle'

/*
 * Pages are addressed by the part of the address after "#/", because GitHub
 * Pages has no server to send other addresses to the site:
 *
 *   #/physics/quantum_mechanics/stern_gerlach   a simulation page
 *   (nothing), #, #/                            the home page
 *   #simulations                                the home page, at that section
 *
 * Only "#/…" is a page. Any other "#name" is a place on the home page, so
 * ordinary in-page links keep working.
 */

export type Route =
  | { kind: 'home'; section: string | null }
  | { kind: 'page'; path: string }

export function parseHash(hash: string): Route {
  const h = hash.startsWith('#') ? hash.slice(1) : hash
  if (h.startsWith('/')) {
    const path = h
      .split('/')
      .filter(Boolean)
      .map((part) => {
        try {
          return decodeURIComponent(part)
        } catch {
          return part
        }
      })
      .join('/')
    if (path) return { kind: 'page', path }
    return { kind: 'home', section: null }
  }
  return { kind: 'home', section: h || null }
}

/** A link to a page, relative to the current address so it works under any subpath. */
export function pageHref(path: string): string {
  return `#/${path}`
}

/*
 * A page may own the addresses one segment below its own, as "parts" (a
 * lab's tabs): #/physics/quantum_mechanics/wavefunctions/superposition is the
 * wavefunctions page, part "superposition". Moving between parts of one page
 * keeps the page (it is not rebuilt, and focus stays where it is), and the
 * back button moves between them.
 */
let ownsParts: (path: string) => boolean = () => false

/** Tells the router which page paths own parts (the app's simulations). */
export function setPartOwners(owns: (path: string) => boolean): void {
  ownsParts = owns
}

/** A page path split into the page that owns it and its part (null for the page itself). */
export function splitPart(path: string): { page: string; part: string | null } {
  if (ownsParts(path)) return { page: path, part: null }
  const i = path.lastIndexOf('/')
  if (i > 0 && ownsParts(path.slice(0, i))) return { page: path.slice(0, i), part: path.slice(i + 1) }
  return { page: path, part: null }
}

/** Same route, ignoring which section of the home page is in view, and which part of a page. */
export function routeKey(route: Route): string {
  return route.kind === 'page' ? `page:${splitPart(route.path).page}` : 'home'
}

let current = parseHash(typeof location === 'undefined' ? '' : location.hash)

function subscribe(onChange: () => void): () => void {
  const handle = () => {
    const next = parseHash(location.hash)
    const pageChanged = routeKey(next) !== routeKey(current)
    current = next
    // The new page's heading takes keyboard focus when it appears.
    if (pageChanged) requestTitleFocus()
    onChange()
  }
  window.addEventListener('hashchange', handle)
  return () => window.removeEventListener('hashchange', handle)
}

/** The current route; the component re-renders when the address changes. */
export function useHashRoute(): Route {
  return useSyncExternalStore(subscribe, () => current)
}
