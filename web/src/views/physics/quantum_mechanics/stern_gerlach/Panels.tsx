import {
  type Bench,
  type BenchDevice,
  type BenchReading,
  OVEN_CHANNEL,
  channelKey,
  formatPercent,
  openChannels,
} from '@physics/quantum_mechanics/stern_gerlach/src'
import type { Names } from './names'
import { RichName } from './RichName'
import { SplitPlot } from './SplitPlot'

/** The chance of + and − against θ for one device. */
export function PlotPanel({
  device,
  reading,
  names,
}: {
  device: BenchDevice | null
  reading: BenchReading
  names: Names
}) {
  const r = device ? reading.devices.get(device.id) : undefined
  return (
    <section className="sg-panel sg-panel--plot" aria-labelledby="sg-plot-title">
      <h2 className="sg-panel__title" id="sg-plot-title">
        {device ? <RichName text={names.part(device.id)} /> : 'Plot'}
      </h2>
      {!device ? (
        <p className="sg-panel__empty">No devices</p>
      ) : !r || r.plus === null ? (
        <p className="sg-panel__empty">No particles reach this device</p>
      ) : (
        <SplitPlot theta={device.angle} r={r.r ?? 0} alpha={r.alpha} />
      )}
    </section>
  )
}

interface Row {
  key: string
  part: string
  name: string
  sign: '+' | '−' | null
  atDevice: number | null
  ofAll: number
  open: boolean
}

/** Every channel, combined beam and lost beam, with its two probabilities. */
export function TablePanel({
  bench,
  reading,
  names,
  selected,
}: {
  bench: Bench
  reading: BenchReading
  names: Names
  selected: string | null
}) {
  const open = new Set(openChannels(bench).map(channelKey))
  const rows: Row[] = []
  if (open.has(channelKey(OVEN_CHANNEL))) {
    rows.push({ key: 'oven', part: 'oven', name: 'Oven beam', sign: null, atDevice: 1, ofAll: 1, open: true })
  }
  for (const p of bench.parts) {
    if (p.kind === 'device') {
      const d = reading.devices.get(p.id)!
      for (const port of ['plus', 'minus'] as const) {
        const key = `${p.id}.${port}`
        rows.push({
          key,
          part: p.id,
          name: names.part(p.id),
          sign: port === 'plus' ? '+' : '−',
          atDevice: port === 'plus' ? d.plus : d.minus,
          ofAll: reading.share.get(key) ?? 0,
          open: open.has(key),
        })
      }
    } else {
      const j = reading.junctions.get(p.id)!
      rows.push({
        key: `${p.id}.out`,
        part: p.id,
        name: `${names.part(p.id)} combined`,
        sign: null,
        atDevice: j.combined,
        ofAll: j.combinedShare,
        open: open.has(`${p.id}.out`),
      })
      rows.push({
        key: `${p.id}.lost`,
        part: p.id,
        name: `${names.part(p.id)} lost`,
        sign: null,
        atDevice: j.lost,
        ofAll: j.lostShare,
        open: false,
      })
    }
  }
  return (
    <section className="sg-panel sg-panel--table" aria-labelledby="sg-table-title">
      <h2 className="sg-panel__title" id="sg-table-title">
        Table
      </h2>
      <div className="sg-table-wrap">
        <table className="sg-table">
          <thead>
            <tr>
              <th scope="col">Channel</th>
              <th scope="col">At device</th>
              <th scope="col">Of all fired</th>
              <th scope="col">Open</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} data-selected={selected === row.part || undefined}>
                <th scope="row">
                  <RichName text={row.name} />
                  {row.sign && (
                    <span className={`sg-table__sign sg-table__sign--${row.sign === '+' ? 'plus' : 'minus'}`}>
                      {' '}
                      {row.sign}
                    </span>
                  )}
                </th>
                <td className="reading">{formatPercent(row.atDevice)}</td>
                <td className="reading">{formatPercent(row.ofAll)}</td>
                <td>{row.open ? 'Open' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
