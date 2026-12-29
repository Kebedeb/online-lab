import type { LineStyle } from './draw'

/** What a legend item looks like: a short piece of the real line, then its name. */
export interface LegendItem {
  label: string
  /** A CSS variable from tokens.css, e.g. "--q2". */
  color: string
  style?: LineStyle
  width?: number
  glow?: boolean
  /** A filled swatch instead of a line (a tinted area). */
  area?: boolean
  /** A hatched swatch (beyond a hard wall). */
  hatched?: boolean
  /** A fainter filled swatch (measurement bars). */
  faint?: boolean
  dim?: boolean
}

// The same patterns as the graphs (draw.ts DASH).
const DASHES: Record<LineStyle, string | undefined> = { solid: undefined, dashed: '8 6', dotted: '0.5 6' }

export function LineSample({ item }: { item: LegendItem }) {
  const stroke = `var(${item.color})`
  return (
    <svg className="wf-legend__sample" width="30" height="14" viewBox="0 0 30 14" aria-hidden="true" overflow="visible">
      {item.hatched ? (
        <>
          <rect x="1" y="1" width="28" height="12" fill={stroke} opacity="0.5" />
          <path d="M-2 13 L8 1 M6 13 L16 1 M14 13 L24 1 M22 13 L32 1" stroke={stroke} strokeWidth="1" />
        </>
      ) : item.area ? (
        <rect x="1" y="1" width="28" height="12" fill={stroke} opacity={item.faint ? 0.2 : 0.35} />
      ) : (
        <>
          {item.glow && (
            <line
              x1="2"
              y1="7"
              x2="28"
              y2="7"
              stroke={stroke}
              strokeWidth={(item.width ?? 2) + (item.style === 'dotted' ? 2.5 : item.style === 'dashed' ? 3.5 : 6)}
              strokeDasharray={DASHES[item.style ?? 'solid']}
              strokeLinecap={item.style === 'dotted' ? 'round' : 'butt'}
              opacity={item.style && item.style !== 'solid' ? 0.3 : 0.18}
            />
          )}
          <line
            x1="2"
            y1="7"
            x2="28"
            y2="7"
            stroke={stroke}
            strokeWidth={item.width ?? 2}
            strokeDasharray={DASHES[item.style ?? 'solid']}
            strokeLinecap={item.style === 'dotted' ? 'round' : 'butt'}
            opacity={item.dim ? 0.6 : 1}
          />
        </>
      )}
    </svg>
  )
}

/** A graph's legend. Never names a color: each name follows a sample of its line. */
export function Legend({ items, label }: { items: LegendItem[]; label: string }) {
  return (
    <ul className="wf-legend" aria-label={label}>
      {items.map((item) => (
        <li key={item.label} className="wf-legend__item">
          <LineSample item={item} />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  )
}
