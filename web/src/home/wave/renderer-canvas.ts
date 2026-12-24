import type { RendererOptions, WaveRenderer } from './renderer'

/**
 * Canvas 2D fallback for when WebGL2 is unavailable. It colors one pixel per
 * grid node with the same cyan–background–amber mapping and a simpler slope
 * shading, then lets the browser scale the image up smoothly.
 */
export function createCanvasRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions,
): WaveRenderer | null {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return null
  const small = document.createElement('canvas')
  const sctx = small.getContext('2d')
  if (!sctx) return null

  const { background: bg, negative: neg, positive: pos, sheen } = options.palette
  const invAmp = 1 / options.amplitude
  let image: ImageData | null = null

  return {
    kind: 'canvas2d',
    draw(field, nx, ny) {
      if (!image || image.width !== nx || image.height !== ny) {
        small.width = nx
        small.height = ny
        image = sctx.createImageData(nx, ny)
      }
      const px = image.data
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i
          const v = Math.max(-1, Math.min(1, field[k] * invAmp))
          const a = Math.abs(v)
          const m = (1 - (1 - a) * (1 - a)) * 0.9
          const target = v < 0 ? neg : pos
          // Light from the upper left: brighter where the surface faces it,
          // i.e. where it is higher here than toward the light.
          const left = i > 0 ? field[k - 1] : field[k]
          const up = j > 0 ? field[k - nx] : field[k]
          const light = Math.max(-0.12, Math.min(0.12, (2 * field[k] - left - up) * invAmp * 0.6))
          const o = k * 4
          px[o] = 255 * Math.min(1, Math.max(0, bg[0] + (target[0] - bg[0]) * m + sheen[0] * light))
          px[o + 1] = 255 * Math.min(1, Math.max(0, bg[1] + (target[1] - bg[1]) * m + sheen[1] * light))
          px[o + 2] = 255 * Math.min(1, Math.max(0, bg[2] + (target[2] - bg[2]) * m + sheen[2] * light))
          px[o + 3] = 255
        }
      }
      sctx.putImageData(image, 0, 0)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(small, 0, 0, canvas.width, canvas.height)
    },
    resize(w, h, ratio) {
      // Upscaling a small image gains nothing from high density; keep it cheap.
      const r = Math.min(ratio, 1)
      const width = Math.max(1, Math.round(w * r))
      const height = Math.max(1, Math.round(h * r))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
    },
    dispose() {
      image = null
      small.width = 0
      small.height = 0
    },
  }
}
