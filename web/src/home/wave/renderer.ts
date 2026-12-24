import type { WavePalette } from './palette'

/** Something that can draw the wave field onto a canvas. */
export interface WaveRenderer {
  readonly kind: 'webgl2' | 'canvas2d'
  /** Draw the field. `field` is row-major, nx × ny, row 0 at the top. */
  draw(field: Float32Array, nx: number, ny: number): void
  /** Match the canvas's drawing buffer to its size on screen. */
  resize(cssWidth: number, cssHeight: number, pixelRatio: number): void
  /** Release everything: GPU memory, listeners. */
  dispose(): void
}

export interface RendererOptions {
  palette: WavePalette
  /** Field height drawn at full color. */
  amplitude: number
}
