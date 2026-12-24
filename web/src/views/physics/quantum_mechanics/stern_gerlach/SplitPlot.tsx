import { plusChance } from '@physics/quantum_mechanics/stern_gerlach/src'

interface Props {
  theta: number
  /** Spin of the atoms arriving at the machine. */
  r: number
  alpha: number | undefined
}

const W = 520
const H = 210
const PAD = { left: 48, right: 64, top: 14, bottom: 40 }
const X = (deg: number) => PAD.left + (deg / 180) * (W - PAD.left - PAD.right)
const Y = (p: number) => PAD.top + (1 - p) * (H - PAD.top - PAD.bottom)

/**
 * The chance of + and − for one device as its angle θ turns from 0° to 180°,
 * for the particles that actually reach it, with a marker at its current
 * angle.
 */
export function SplitPlot({ theta, r, alpha }: Props) {
  const curve = (sign: 1 | -1) => {
    const pts: string[] = []
    for (let d = 0; d <= 180; d += 2) {
      const p = plusChance(d, r, alpha)
      pts.push(`${X(d).toFixed(1)},${Y(sign === 1 ? p : 1 - p).toFixed(1)}`)
    }
    return pts.join(' ')
  }
  const pNow = plusChance(theta, r, alpha)
  // Labels at the right end, pushed apart when the curves meet there.
  let yPlus = Y(plusChance(180, r, alpha)) + 4
  let yMinus = Y(1 - plusChance(180, r, alpha)) + 4
  if (Math.abs(yPlus - yMinus) < 15) {
    const mid = (yPlus + yMinus) / 2
    const plusAbove = plusChance(170, r, alpha) >= 1 - plusChance(170, r, alpha)
    yPlus = mid + (plusAbove ? -8 : 8)
    yMinus = mid + (plusAbove ? 8 : -8)
  }
  return (
    <svg
      className="sg-plot"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Plot of P(+) and P(−) against θ from 0° to 180°. At the current θ = ${Math.round(theta)}°, P(+) = ${pNow.toFixed(3)} and P(−) = ${(1 - pNow).toFixed(3)}.`}
    >
      {[0, 0.5, 1].map((p) => (
        <g key={p}>
          <line className="sg-plot__grid" x1={X(0)} x2={X(180)} y1={Y(p)} y2={Y(p)} />
          <text className="sg-plot__tick" x={X(0) - 8} y={Y(p) + 4} textAnchor="end">
            {p}
          </text>
        </g>
      ))}
      {[0, 45, 90, 135, 180].map((d) => (
        <text key={d} className="sg-plot__tick" x={X(d)} y={H - PAD.bottom + 18} textAnchor="middle">
          {d}°
        </text>
      ))}
      <text className="sg-plot__axis" x={X(90)} y={H - 4} textAnchor="middle">
        θ
      </text>
      <polyline className="sg-plot__curve sg-plot__curve--plus" points={curve(1)} />
      <polyline className="sg-plot__curve sg-plot__curve--minus" points={curve(-1)} />
      <text className="sg-plot__label sg-plot__label--plus" x={X(180) + 6} y={yPlus}>
        P(+)
      </text>
      <text className="sg-plot__label sg-plot__label--minus" x={X(180) + 6} y={yMinus}>
        P(−)
      </text>
      <g className="sg-plot__marker">
        <line x1={X(theta)} x2={X(theta)} y1={Y(1)} y2={Y(0)} />
        <circle className="sg-plot__dot sg-plot__dot--plus" cx={X(theta)} cy={Y(pNow)} r={4.5} />
        <circle className="sg-plot__dot sg-plot__dot--minus" cx={X(theta)} cy={Y(1 - pNow)} r={4} />
      </g>
    </svg>
  )
}
