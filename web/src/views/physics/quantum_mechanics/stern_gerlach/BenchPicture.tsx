import type { KeyboardEvent, ReactNode } from 'react'
import {
  type Bench,
  type BenchDevice,
  type BenchReading,
  type Channel,
  EXACT,
  channelKey,
  formatAngle,
  formatPercent,
} from '@physics/quantum_mechanics/stern_gerlach/src'
import { CAP, LABEL_GAP, LOST_LABEL_GAP, type Layout, type LayoutNode, SIGN_GAP } from './layout'
import type { Names } from './names'

/*
 * The bench: a flat, dark diagram where only the beams glow. Every lit beam
 * has the same brightness; the number carries the probability. A channel
 * with exactly 0% is a thin unlit line.
 */

interface Props {
  bench: Bench
  reading: BenchReading
  layout: Layout
  names: Names
  selected: string | null
  /** While combining: the channel chosen first, and the channels it can join. */
  combining: { from: Channel; targets: Set<string> } | null
  /** The channel whose menu is open. */
  menuAt: string | null
  onSelect: (id: string) => void
  onMarker: (c: Channel) => void
  descriptionId: string
}

const path = (pts: [number, number][]) =>
  pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')

function activate(e: KeyboardEvent, act: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    act()
  }
}

/** "SG" with a subscript, then an optional angle. */
function SgName({ device, x, y, size }: { device: BenchDevice; x: number; y: number; size: number }) {
  const sub = device.type === 'z' ? 'z' : device.type === 'x' ? 'x' : 'θ'
  return (
    <text className="sg-device__name" x={x} y={y} fontSize={size} textAnchor="middle">
      SG
      <tspan className="sg-device__sub" baselineShift="sub" fontSize={size * 0.72}>
        {sub}
      </tspan>
      {device.type === 'theta' && <tspan dx={size * 0.3}>{formatAngle(device.angle)}</tspan>}
    </text>
  )
}

/** A small arrow along the device's axis: z up, x to the right. */
function AxisArrow({ cx, cy, len, angle }: { cx: number; cy: number; len: number; angle: number }) {
  const a = (angle * Math.PI) / 180
  const dx = Math.sin(a)
  const dy = -Math.cos(a)
  const x1 = cx - (dx * len) / 2
  const y1 = cy - (dy * len) / 2
  const x2 = cx + (dx * len) / 2
  const y2 = cy + (dy * len) / 2
  const head = len * 0.32
  const left: [number, number] = [x2 - head * (dx * 0.9 - dy * 0.5), y2 - head * (dy * 0.9 + dx * 0.5)]
  const right: [number, number] = [x2 - head * (dx * 0.9 + dy * 0.5), y2 - head * (dy * 0.9 - dx * 0.5)]
  return (
    <g className="sg-device__axis">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <path d={`M${left[0]} ${left[1]}L${x2} ${y2}L${right[0]} ${right[1]}`} />
    </g>
  )
}

/** A probability: the sign in its beam's color, then the number. */
function Probability({
  x,
  y,
  sign,
  value,
  size,
  lit,
  anchor = 'end',
}: {
  x: number
  y: number
  sign: '+' | '−' | null
  value: string
  size: number
  lit: boolean
  anchor?: 'start' | 'end'
}) {
  return (
    <text className="sg-prob" data-lit={lit || undefined} x={x} y={y} fontSize={size} textAnchor={anchor}>
      {sign && <tspan className={`sg-prob__sign sg-prob__sign--${sign === '+' ? 'plus' : 'minus'}`}>{sign}</tspan>}
      <tspan className="sg-prob__value" dx={sign ? SIGN_GAP * size : 0}>
        {value}
      </tspan>
    </text>
  )
}

export function BenchPicture({
  bench,
  reading,
  layout,
  names,
  selected,
  combining,
  menuAt,
  onSelect,
  onMarker,
  descriptionId,
}: Props) {
  const s = layout.sizes
  const byId = new Map(bench.parts.map((p) => [p.id, p]))
  const share = (key: string) => reading.share.get(key) ?? 0
  // Device and oven probabilities sit over and under the part, against its right edge.
  const right = (n: LayoutNode) => n.x + n.w / 2
  const above = (n: LayoutNode) => n.y - n.h / 2 - LABEL_GAP
  const below = (n: LayoutNode) => n.y + n.h / 2 + LABEL_GAP + CAP * s.label

  const beams: ReactNode[] = []
  const glows: ReactNode[] = []
  for (const b of layout.beams) {
    const lit = share(b.id) > EXACT
    const d = path(b.points)
    if (lit) glows.push(<path key={b.id} className={`sg-glow sg-glow--${b.kind}`} d={d} />)
    beams.push(<path key={b.id} className={`sg-beam sg-beam--${b.kind}`} data-lit={lit || undefined} d={d} />)
  }

  const parts: ReactNode[] = []
  const labels: ReactNode[] = []
  for (const n of layout.nodes) {
    if (n.kind === 'oven') {
      parts.push(
        <g key={n.id} className="sg-oven">
          <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx={2} />
          <text x={n.x} y={n.y + 5} fontSize={15} textAnchor="middle">
            Oven
          </text>
        </g>,
      )
      if (layout.nodeById.has('end:oven.out')) {
        labels.push(
          <Probability key="oven" x={right(n)} y={above(n)} sign={null} value="100%" size={s.label} lit />,
        )
      }
    } else if (n.kind === 'device') {
      const d = byId.get(n.id)
      const r = reading.devices.get(n.id)
      if (!d || d.kind !== 'device' || !r) continue
      const isSelected = selected === n.id
      parts.push(
        <g
          key={n.id}
          className="sg-device"
          data-part={n.id}
          data-selected={isSelected || undefined}
          role="button"
          tabIndex={0}
          aria-pressed={isSelected}
          aria-label={`${names.part(n.id)}, axis at ${formatAngle(d.angle)}: + ${formatPercent(r.plus)}, − ${formatPercent(r.minus)}`}
          onClick={(e) => {
            e.stopPropagation()
            onSelect(n.id)
          }}
          onKeyDown={(e) => activate(e, () => onSelect(n.id))}
        >
          <rect className="sg-device__focus" x={n.x - n.w / 2 - 5} y={n.y - n.h / 2 - 5} width={n.w + 10} height={n.h + 10} rx={4} />
          <rect className="sg-device__box" x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx={2} />
          <text className="sg-device__tag" x={n.x - n.w / 2 + 7 * s.g} y={n.y - n.h / 2 + 15 * s.g} fontSize={Math.max(11, 12 * s.g)}>
            {names.tag.get(n.id)}
          </text>
          <SgName device={d} x={n.x} y={n.y - 6 * s.g} size={Math.max(15, 18 * s.g)} />
          <AxisArrow cx={n.x} cy={n.y + 18 * s.g} len={24 * s.g} angle={d.angle} />
          <text className="sg-device__port" x={n.x + n.w / 2 - 6 * s.g} y={n.y - n.h / 4 + 4 * s.g} fontSize={Math.max(12, 13 * s.g)} textAnchor="end">
            +
          </text>
          <text className="sg-device__port" x={n.x + n.w / 2 - 6 * s.g} y={n.y + n.h / 4 + 4 * s.g} fontSize={Math.max(12, 13 * s.g)} textAnchor="end">
            −
          </text>
        </g>,
      )
      labels.push(
        <Probability
          key={`${n.id}+`}
          x={right(n)}
          y={above(n)}
          sign="+"
          value={formatPercent(r.plus)}
          size={s.label}
          lit={share(`${n.id}.plus`) > EXACT}
        />,
        <Probability
          key={`${n.id}-`}
          x={right(n)}
          y={below(n)}
          sign="−"
          value={formatPercent(r.minus)}
          size={s.label}
          lit={share(`${n.id}.minus`) > EXACT}
        />,
      )
    } else if (n.kind === 'junction') {
      const j = reading.junctions.get(n.id)
      if (!j) continue
      const isSelected = selected === n.id
      const showLost = j.lost !== null && j.lost > EXACT
      parts.push(
        <g
          key={n.id}
          className="sg-junction"
          data-part={n.id}
          data-selected={isSelected || undefined}
          role="button"
          tabIndex={0}
          aria-pressed={isSelected}
          aria-label={`${names.part(n.id)}: combined ${formatPercent(j.combined)}${showLost ? `, lost ${formatPercent(j.lost)}` : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            onSelect(n.id)
          }}
          onKeyDown={(e) => activate(e, () => onSelect(n.id))}
        >
          <circle className="sg-junction__focus" cx={n.x} cy={n.y} r={n.w / 2 + 5} />
          <circle className="sg-junction__dot" cx={n.x} cy={n.y} r={n.w / 2} />
          <text x={n.x} y={n.y + 4.5} fontSize={13} textAnchor="middle">
            {names.tag.get(n.id)}
          </text>
        </g>,
      )
      labels.push(
        <Probability
          key={`${n.id}c`}
          x={n.x + n.w / 2 + 6}
          y={n.y - LABEL_GAP}
          anchor="start"
          sign={null}
          value={formatPercent(j.combined)}
          size={s.label}
          lit={j.combinedShare > EXACT}
        />,
      )
      const l = layout.lost.get(n.id)
      if (showLost && l) {
        beams.push(
          <line key={`${n.id}-lost`} className="sg-lost" x1={l.x0} y1={l.y0} x2={l.x1} y2={l.y1} />,
        )
        labels.push(
          <text key={`${n.id}l`} className="sg-lost__label" x={l.x1 + LOST_LABEL_GAP} y={l.y1 + 0.35 * s.lostLabel} fontSize={s.lostLabel}>
            lost {formatPercent(j.lost)}
          </text>,
        )
      }
    }
  }

  const markers: ReactNode[] = []
  for (const n of layout.nodes) {
    if (n.kind !== 'end' || !n.channel) continue
    const c = n.channel
    const key = channelKey(c)
    const isSource = combining !== null && channelKey(combining.from) === key
    const isTarget = combining?.targets.has(key) ?? false
    const state = combining ? (isSource ? 'source' : isTarget ? 'target' : 'idle') : menuAt === key ? 'open' : 'ready'
    markers.push(
      <g
        key={key}
        className="sg-marker"
        data-state={state}
        data-channel={key}
        role="button"
        tabIndex={combining && !isTarget && !isSource ? -1 : 0}
        aria-haspopup={combining ? undefined : 'menu'}
        aria-expanded={combining ? undefined : menuAt === key}
        aria-label={
          combining
            ? isTarget
              ? `Combine with ${names.channel(c)}`
              : `${names.channel(c)}`
            : `Add to ${names.channel(c)}`
        }
        onClick={(e) => {
          e.stopPropagation()
          onMarker(c)
        }}
        onKeyDown={(e) => activate(e, () => onMarker(c))}
      >
        <circle className="sg-marker__hit" cx={n.x} cy={n.y} r={18} />
        <circle className="sg-marker__ring" cx={n.x} cy={n.y} r={isTarget ? 11 : 8} />
        {isTarget && <circle className="sg-marker__halo" cx={n.x} cy={n.y} r={16} />}
      </g>,
    )
  }

  return (
    <svg
      className="sg-bench-svg"
      viewBox={`0 0 ${layout.width.toFixed(1)} ${layout.height.toFixed(1)}`}
      role="group"
      aria-label="Bench"
      aria-describedby={descriptionId}
    >
      <defs>
        <filter id="sg-blur" x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation={5} />
        </filter>
      </defs>
      <g className="sg-glows" filter="url(#sg-blur)" aria-hidden="true">
        {glows}
      </g>
      <g aria-hidden="true">{beams}</g>
      <g>{parts}</g>
      <g aria-hidden="true">{labels}</g>
      <g>{markers}</g>
    </svg>
  )
}
