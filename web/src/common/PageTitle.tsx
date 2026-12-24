import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

let pendingFocus = false

/**
 * Ask the next page title that appears to take keyboard focus. Called when
 * the address changes, so a screen reader announces the new page and Tab
 * starts from its top, even when the page loads a moment later.
 */
export function requestTitleFocus(): void {
  pendingFocus = true
}

interface Props {
  children: ReactNode
  className?: string
  id?: string
  /** False for a title that is about to be replaced, such as "Loading…". */
  takesFocus?: boolean
}

/** A page's h1. It takes focus when the visitor has just moved to this page. */
export function PageTitle({ children, className, id = 'page-title', takesFocus = true }: Props) {
  const ref = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (!pendingFocus || !takesFocus) return
    pendingFocus = false
    ref.current?.focus({ preventScroll: true })
  }, [takesFocus])
  return (
    <h1 ref={ref} id={id} className={className} tabIndex={-1}>
      {children}
    </h1>
  )
}
