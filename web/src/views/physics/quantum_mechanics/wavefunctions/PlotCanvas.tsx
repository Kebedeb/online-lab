import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { prepare } from './draw'

interface Props {
  /** Draws the whole graph; called whenever it or the size changes. */
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
  /** The pointer's position in CSS pixels within the canvas, or null when it leaves. */
  onPointer?: (px: number | null, py: number | null, width: number) => void
  onPick?: (px: number, py: number, width: number, height: number) => void
  onKeyDown?: (e: KeyboardEvent<HTMLCanvasElement>) => void
  label: string
  /** Text equivalent of the picture, for screen readers. */
  description?: string
  className?: string
  focusable?: boolean
  children?: ReactNode
}

/** A canvas that fills its box, redraws on resize, and reports the pointer. */
export function PlotCanvas({ draw, onPointer, onPick, onKeyDown, label, description, className, focusable, children }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const descriptionId = useId()

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ro = new ResizeObserver(() => setSize({ w: canvas.clientWidth, h: canvas.clientHeight }))
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [])

  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas || size.w === 0 || size.h === 0) return
    const ctx = prepare(canvas)
    if (ctx) draw(ctx, size.w, size.h)
  })

  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }

  return (
    <div className={`wf-plot ${className ?? ''}`}>
      <canvas
        ref={ref}
        className="wf-plot__canvas"
        role="img"
        aria-label={label}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={focusable ? 0 : undefined}
        onKeyDown={onKeyDown}
        onPointerMove={(e) => {
          const [x, y] = at(e)
          onPointer?.(x, y, size.w)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') onPointer?.(null, null, size.w)
        }}
        onPointerDown={(e) => {
          const [x, y] = at(e)
          onPointer?.(x, y, size.w)
        }}
        onClick={(e) => {
          const [x, y] = at(e)
          onPick?.(x, y, size.w, size.h)
        }}
      />
      {description && (
        <p className="visually-hidden" id={descriptionId}>
          {description}
        </p>
      )}
      {children}
    </div>
  )
}
