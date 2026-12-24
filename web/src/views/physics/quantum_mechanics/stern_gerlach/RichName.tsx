import { Fragment } from 'react'
import type { ReactNode } from 'react'

const SG = /SG_([zxθ])/g

/** "Machine 2 (SG_x)" with x as a real subscript. */
export function RichName({ text }: { text: string }): ReactNode {
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(SG)) {
    parts.push(text.slice(last, m.index), (
      <Fragment key={m.index}>
        SG<sub>{m[1]}</sub>
      </Fragment>
    ))
    last = m.index + m[0].length
  }
  parts.push(text.slice(last))
  return <>{parts}</>
}

/** The same name for a screen reader: "SG x" rather than "SG underscore x". */
export function spoken(text: string): string {
  return text.replace(SG, 'SG $1')
}
