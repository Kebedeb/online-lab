import { type ComponentType, lazy, Suspense } from 'react'
import { MessagePage } from '../common/SimulationLayout'

/*
 * Plain pages for trying something out, at #/test/<name>. They are not linked
 * from anywhere and not listed on the home page; each loads only when opened.
 * A page lives at src/test-pages/<name>/index.tsx.
 */
const loaders = import.meta.glob<{ default: ComponentType }>('./*/index.tsx')
const pages = new Map(Object.entries(loaders).map(([file, load]) => [file.split('/')[1], lazy(load)]))

export function isTestPath(path: string): boolean {
  return path.startsWith('test/')
}

export function testPageTitle(path: string): string {
  return pages.has(path.slice('test/'.length)) ? `Test: ${path.slice('test/'.length)}` : 'Page not found'
}

export function TestPage({ path }: { path: string }) {
  const Page = pages.get(path.slice('test/'.length))
  if (!Page) {
    return (
      <MessagePage title="Page not found">
        <p>
          There is no test page at <span className="reading">#/{path}</span>.
        </p>
      </MessagePage>
    )
  }
  return (
    <Suspense
      fallback={
        <MessagePage title="Test page" loading>
          <p>Loading…</p>
        </MessagePage>
      }
    >
      {/* Each page component is created once, when this file loads. */}
      {/* eslint-disable-next-line react-hooks/static-components */}
      <Page />
    </Suspense>
  )
}
