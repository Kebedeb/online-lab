import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import {
  BENCH_EXAMPLES,
  type Bench,
  type BenchDevice,
  type Channel,
  type DeviceType,
  OPENING_BENCH,
  SternGerlachModel,
  addDevice,
  canCombine,
  channelKey,
  combine,
  deviceCount,
  openChannels,
  readBench,
  removePart,
  sameChannel,
  setAngle,
  setType,
} from '@physics/quantum_mechanics/stern_gerlach/src'
import { PageTitle } from '../../../../common/PageTitle'
import { ALL_SIMULATIONS_HREF } from '../../../../common/SimulationLayout'
import type { SimulationViewProps } from '../../../../simulations/views'
import { BenchPicture } from './BenchPicture'
import { DeviceControls } from './DeviceControls'
import { type History, change, endGroup, redo, startHistory, undo } from './history'
import { fitBench } from './layout'
import { AddMenu, ExamplesMenu } from './Menus'
import { describeBench, makeNames } from './names'
import { PlotPanel, TablePanel } from './Panels'
import { RichName } from './RichName'
import { useTweenedLayout } from './tween'
import { useParticles } from './useParticles'
import './SternGerlach.css'

/*
 * The Stern–Gerlach lab: connect devices, see the probability at every
 * channel, fire particles. All numbers come from the model's exact results
 * (physics/quantum_mechanics/stern_gerlach/src); this file only shows them
 * and turns clicks and keys into edits of the bench.
 */

const PHONE = '(max-width: 40rem)'
const REDUCE = '(prefers-reduced-motion: reduce)'
const BURST = 100
const BURST_SECONDS = 2

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const update = () => setMatches(m.matches)
    m.addEventListener('change', update)
    return () => m.removeEventListener('change', update)
  }, [query])
  return matches
}

/** The size of an element's content box, kept up to date. */
function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 1000, h: 500 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const cs = getComputedStyle(el)
      const w = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
      const h = el.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0)
      if (w <= 0 || h <= 0) return // not laid out (e.g. in tests): keep the default
      setSize((s) => (Math.abs(s.w - w) < 1 && Math.abs(s.h - h) < 1 ? s : { w: Math.max(200, w), h: Math.max(160, h) }))
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

/** What the picture's placement depends on: parts and connections, not angles. */
function structureOf(bench: Bench): string {
  return bench.parts
    .map((p) => (p.kind === 'device' ? `${p.id}<${channelKey(p.input)}` : `${p.id}<${p.inputs.map(channelKey).join('&')}`))
    .join('|')
}

/** Keys pressed while typing in a text box belong to the text box. */
const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLInputElement
    ? !['radio', 'checkbox', 'range', 'button'].includes(el.type)
    : el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement

export default function SternGerlachLab({ simulation }: SimulationViewProps) {
  const [history, setHistory] = useState<History>(() => startHistory(OPENING_BENCH))
  const bench = history.present
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [lastAdded, setLastAdded] = useState<string | null>('d1')
  const [menuAt, setMenuAt] = useState<Channel | null>(null)
  const [combineFrom, setCombineFrom] = useState<Channel | null>(null)
  const [examplesOpen, setExamplesOpen] = useState(false)
  const [panels, setPanels] = useState({ plot: false, table: false })
  const [announcement, setAnnouncement] = useState('')
  const phone = useMedia(PHONE)
  const reducedMotion = useMedia(REDUCE)
  const [seed] = useState(() => (globalThis.crypto?.getRandomValues(new Uint32Array(1))[0] ?? 1) >>> 0)

  const benchRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const examplesButton = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<string | null>(null)
  const angleGroup = useRef(0)
  const angleGroupOpen = useRef(false)

  const reading = useMemo(() => readBench(bench), [bench])
  const names = useMemo(() => makeNames(bench), [bench])
  const rules = useMemo(() => new Map([...reading.junctions].map(([id, j]) => [id, j.rule])), [reading])
  const model = useMemo(() => {
    const m = new SternGerlachModel()
    m.start({ experiment: reading.experiment, seed })
    return m
  }, [reading, seed])

  // A selection that no longer exists (after undo, remove or an example) is no selection.
  const selected = bench.parts.find((p) => p.id === selectedId) ?? null
  const open = useMemo(() => openChannels(bench), [bench])
  const menuChannel = menuAt && open.some((c) => sameChannel(c, menuAt)) ? menuAt : null
  const combining = combineFrom && open.some((c) => sameChannel(c, combineFrom)) ? combineFrom : null
  const targets = useMemo(
    () => new Set(combining ? open.filter((c) => canCombine(bench, combining, c)).map(channelKey) : []),
    [bench, combining, open],
  )

  // ---- Fitting the picture to the bench ----
  const avail = useSize(benchRef)
  const fit = useMemo(
    () => fitBench(bench, rules, avail, phone ? { label: 22, minG: 0.8, maxG: 1.1 } : { label: 28, minG: 0.7, maxG: 1.25 }),
    [bench, rules, avail, phone],
  )
  // On a computer, shrink further only as far as 22 px labels; past that, and
  // always on a phone, the bench scrolls instead.
  const scale = fit.shrink < 1 && !phone ? Math.max(fit.shrink, 22 / 28) : 1
  const layout = useTweenedLayout(fit.layout, structureOf(bench), !reducedMotion)
  const { fire } = useParticles({ canvasRef, layout: fit.layout, scale, reading, model, reducedMotion })

  // ---- Editing ----
  const apply = useCallback((next: Bench, words: string, group: string | null = null) => {
    setHistory((h) => (next === h.present ? h : change(h, next, group)))
    if (words) setAnnouncement(words)
  }, [])

  const closeTransient = () => {
    setMenuAt(null)
    setCombineFrom(null)
    setExamplesOpen(false)
  }

  const add = (at: Channel, type: DeviceType) => {
    const r = addDevice(bench, at, type)
    if (!r.id) return
    apply(r.bench, 'Device added')
    setSelectedId(r.id)
    setLastAdded(r.id)
    setMenuAt(null)
    focusNext.current = r.id
  }

  const startCombine = (from: Channel) => {
    setMenuAt(null)
    setCombineFrom(from)
    focusNext.current = 'combine-target'
  }

  const onMarker = (c: Channel) => {
    if (combining) {
      if (targets.has(channelKey(c))) {
        const r = combine(bench, combining, c)
        if (r.id) {
          apply(r.bench, 'Beams combined')
          setSelectedId(r.id)
          focusNext.current = r.id
        }
      } else focusNext.current = `marker:${channelKey(combining)}`
      setCombineFrom(null)
      return
    }
    setExamplesOpen(false)
    setMenuAt((m) => (m && sameChannel(m, c) ? null : c))
  }

  const remove = (id: string) => {
    apply(removePart(bench, id), 'Removed')
    setSelectedId(null)
    closeTransient()
    focusNext.current = 'bench'
  }

  const doUndo = () => {
    setHistory((h) => undo(endGroup(h)))
    setAnnouncement('Undone')
    closeTransient()
  }
  const doRedo = () => {
    setHistory((h) => redo(endGroup(h)))
    setAnnouncement('Redone')
    closeTransient()
  }

  const onAngle = (angle: number, inDrag: boolean) => {
    if (!selected || selected.kind !== 'device') return
    if (inDrag && !angleGroupOpen.current) {
      angleGroup.current++
      angleGroupOpen.current = true
    }
    apply(setAngle(bench, selected.id, angle), '', inDrag ? `angle-${angleGroup.current}` : null)
  }
  const onAngleDone = () => {
    angleGroupOpen.current = false
    setHistory((h) => endGroup(h))
  }

  // ---- Keyboard: Delete, undo, redo, Escape ----
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    keys.current = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) doRedo()
        else doUndo()
      } else if (mod && !e.altKey && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        doRedo()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !mod) {
        e.preventDefault()
        remove(selected.id)
      } else if (e.key === 'Escape') {
        if (combining) {
          focusNext.current = `marker:${channelKey(combining)}`
          setCombineFrom(null)
        } else if (menuChannel || examplesOpen) closeTransient()
        else setSelectedId(null)
      }
    }
  })
  useEffect(() => {
    const handler = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // Move keyboard focus to what an action produced, before the next paint.
  useLayoutEffect(() => {
    const target = focusNext.current
    if (!target) return
    focusNext.current = null
    const root = benchRef.current
    if (!root) return
    const el =
      target === 'bench'
        ? root
        : target === 'combine-target'
          ? root.querySelector('.sg-marker[data-state="target"]')
          : target.startsWith('marker:')
            ? root.querySelector(`.sg-marker[data-channel="${target.slice(7)}"]`)
            : root.querySelector(`[data-part="${target}"]`)
    if (el instanceof HTMLElement || el instanceof SVGElement) el.focus()
  })

  const plotDevice: BenchDevice | null = (() => {
    if (selected?.kind === 'device') return selected
    const last = bench.parts.find((p) => p.id === lastAdded)
    if (last?.kind === 'device') return last
    const devices = bench.parts.filter((p): p is BenchDevice => p.kind === 'device')
    return devices[devices.length - 1] ?? null
  })()

  const togglePanel = (which: 'plot' | 'table') =>
    setPanels((p) => {
      const on = !p[which]
      if (phone && on) return { plot: which === 'plot', table: which === 'table' }
      return { ...p, [which]: on }
    })
  const shownPanels = phone && panels.plot && panels.table ? { plot: false, table: true } : panels
  const anyPanel = shownPanels.plot || shownPanels.table

  // ---- The menu beside a marker, in screen coordinates within the stage ----
  const stageW = layout.width * scale
  const stageH = layout.height * scale
  const menuNode = menuChannel ? layout.nodeById.get(`end:${channelKey(menuChannel)}`) : undefined
  // Beside the marker if there is room to its right; otherwise below it (or
  // above it), so the menu never covers the device it belongs to.
  let menuStyle: { top: number; left?: number; right?: number } | null = null
  if (menuNode) {
    const x = menuNode.x * scale
    const y = menuNode.y * scale
    const menuW = 160
    const menuH = 200
    const roomRight = Math.max(stageW, avail.w) - x
    const spare = Math.max(0, (avail.h - stageH) / 2) // the stage is centered in the bench
    if (roomRight > menuW + 30) {
      menuStyle = { top: Math.max(-spare, Math.min(y - 20, stageH + spare - menuH)), left: x + 20 }
    } else {
      const below = stageH + spare - y > menuH + 24
      menuStyle = { top: below ? y + 20 : y - 20 - menuH, right: Math.max(0, stageW - x - 24) }
    }
  }

  const description = describeBench(bench, reading, names)
  const devices = deviceCount(bench)

  return (
    <div className="sg-lab" data-panels={anyPanel || undefined}>
      <header className="sg-lab__header">
        <a className="sg-lab__back" href={ALL_SIMULATIONS_HREF}>
          ← All simulations
        </a>
        <PageTitle className="sg-lab__title">{simulation.name}</PageTitle>
      </header>

      <div
        ref={benchRef}
        className="sg-lab__bench"
        tabIndex={-1}
        onClick={() => {
          closeTransient()
          setSelectedId(null)
        }}
      >
        <div className="sg-stage" style={{ width: stageW, height: stageH }}>
          <BenchPicture
            bench={bench}
            reading={reading}
            layout={layout}
            names={names}
            selected={selected?.id ?? null}
            combining={combining ? { from: combining, targets } : null}
            menuAt={menuChannel ? channelKey(menuChannel) : null}
            onSelect={(id) => {
              closeTransient()
              setSelectedId(id)
            }}
            onMarker={onMarker}
            descriptionId="sg-description"
          />
          <canvas ref={canvasRef} className="sg-particles" aria-hidden="true" />
          {menuChannel && menuStyle && (
            <AddMenu
              key={channelKey(menuChannel)}
              style={menuStyle}
              label={`Add to ${names.channel(menuChannel)}`}
              devices={devices}
              canCombine={open.some((c) => canCombine(bench, menuChannel, c))}
              onAdd={(t) => add(menuChannel, t)}
              onCombine={() => startCombine(menuChannel)}
              onClose={(refocus) => {
                if (refocus) focusNext.current = `marker:${channelKey(menuChannel)}`
                setMenuAt(null)
              }}
            />
          )}
        </div>
        <ul className="visually-hidden" id="sg-description">
          {description.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>

      {anyPanel && (
        <div className="sg-lab__panels">
          {shownPanels.plot && <PlotPanel device={plotDevice} reading={reading} names={names} />}
          {shownPanels.table && <TablePanel bench={bench} reading={reading} names={names} selected={selected?.id ?? null} />}
        </div>
      )}

      <div className="sg-bar">
        <div className="sg-bar__selected" role="group" aria-label="Selected">
          {combining ? (
            <>
              <span className="sg-bar__name">Combining</span>
              <button type="button" className="button" onClick={() => setCombineFrom(null)}>
                Cancel
              </button>
            </>
          ) : selected?.kind === 'device' ? (
            <>
              <span className="sg-bar__name" id="sg-selected-title">
                <RichName text={names.part(selected.id)} />
              </span>
              <DeviceControls
                key={selected.id}
                device={selected}
                onType={(t) => apply(setType(bench, selected.id, t), '')}
                onAngle={onAngle}
                onAngleDone={onAngleDone}
              />
              <button type="button" className="button" onClick={() => remove(selected.id)}>
                Remove
              </button>
            </>
          ) : selected?.kind === 'junction' ? (
            <>
              <span className="sg-bar__name" id="sg-selected-title">
                {names.part(selected.id)}
              </span>
              <button type="button" className="button" onClick={() => remove(selected.id)}>
                Remove
              </button>
            </>
          ) : (
            <span className="sg-bar__name sg-bar__name--none">No selection</span>
          )}
        </div>

        <div className="sg-bar__fire" role="group" aria-label="Fire">
          <button type="button" className="button button--primary" onClick={() => fire(1, 0)}>
            Fire one
          </button>
          <button type="button" className="button" onClick={() => fire(BURST, BURST_SECONDS)}>
            Fire burst
          </button>
        </div>

        <div className="sg-bar__history" role="group" aria-label="History">
          <button type="button" className="button" onClick={doUndo} disabled={history.past.length === 0}>
            Undo
          </button>
          <button type="button" className="button" onClick={doRedo} disabled={history.future.length === 0}>
            Redo
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              apply(OPENING_BENCH, 'Cleared')
              setSelectedId(null)
              setLastAdded('d1')
              closeTransient()
            }}
          >
            Clear
          </button>
        </div>

        <div className="sg-bar__views" role="group" aria-label="Views">
          <div className="sg-examples">
            <button
              ref={examplesButton}
              type="button"
              className="button"
              aria-haspopup="menu"
              aria-expanded={examplesOpen}
              onClick={(e) => {
                e.stopPropagation()
                setMenuAt(null)
                setCombineFrom(null)
                setExamplesOpen((o) => !o)
              }}
            >
              Examples
            </button>
            {examplesOpen && (
              <ExamplesMenu
                examples={BENCH_EXAMPLES}
                onPick={(id) => {
                  const ex = BENCH_EXAMPLES.find((x) => x.id === id)!
                  apply(ex.bench, `${ex.name} loaded`)
                  setSelectedId(null)
                  setLastAdded(null)
                  setExamplesOpen(false)
                  examplesButton.current?.focus()
                }}
                onClose={(refocus) => {
                  setExamplesOpen(false)
                  if (refocus) examplesButton.current?.focus()
                }}
              />
            )}
          </div>
          <button type="button" className="button" aria-pressed={shownPanels.plot} onClick={() => togglePanel('plot')}>
            Plot
          </button>
          <button type="button" className="button" aria-pressed={shownPanels.table} onClick={() => togglePanel('table')}>
            Table
          </button>
        </div>
      </div>

      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  )
}
