import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { prepare } from './draw'

/** A pointer position in CSS pixels within the canvas, with the canvas size. */
export interface At {
  px: number
  py: number
  width: number
  height: number
}

interface Props {
  /** Draws the whole graph; called whenever it or the size changes. */
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
  /** Return true to capture the pointer for a drag. */
  onDown?: (at: At) => boolean | void
  onMove?: (at: At, dragging: boolean) => void
  onUp?: (at: At) => void
  onLeave?: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLCanvasElement>) => void
  label: string
  /** Text equivalent of the picture, for screen readers. */
  description?: string
  className?: string
  focusable?: boolean
  /** HTML laid over the canvas (labels, handles), given the canvas size. */
  overlay?: (width: number, height: number) => ReactNode
}

/** A canvas that fills its box, redraws on resize, and reports the pointer. */
export function PlotCanvas({ draw, onDown, onMove, onUp, onLeave, onKeyDown, label, description, className, focusable, overlay }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const descriptionId = useId()
  const dragging = useRef(false)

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

  const at = (event: PointerEvent<HTMLCanvasElement>): At => {
    const r = ref.current!.getBoundingClientRect()
    return { px: event.clientX - r.left, py: event.clientY - r.top, width: size.w, height: size.h }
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
        onPointerDown={(e) => {
          if (e.button !== 0) return
          if (onDown?.(at(e))) {
            dragging.current = true
            e.currentTarget.setPointerCapture?.(e.pointerId)
            e.preventDefault()
          }
        }}
        onPointerMove={(e) => onMove?.(at(e), dragging.current)}
        onPointerUp={(e) => {
          if (!dragging.current) return
          dragging.current = false
          onUp?.(at(e))
        }}
        onPointerCancel={(e) => {
          if (!dragging.current) return
          dragging.current = false
          onUp?.(at(e))
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !dragging.current) onLeave?.()
        }}
      />
      {description && (
        <p className="visually-hidden" id={descriptionId}>
          {description}
        </p>
      )}
      {size.w > 0 && overlay?.(size.w, size.h)}
    </div>
  )
}
