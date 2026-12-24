import { useState } from 'react'

/**
 * Shared state for "equations are controls": which linked quantity is lit up.
 * Pointing wins over focus, so moving the pointer across a symbol previews it
 * without losing track of the control that has keyboard focus.
 */
export function useLinkedHighlight() {
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  return {
    active: hovered ?? focused,
    onHover: setHovered,
    onFocusChange: setFocused,
  }
}

export type LinkedHighlight = ReturnType<typeof useLinkedHighlight>
