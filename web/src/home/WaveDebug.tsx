import { loseContextForTesting } from './wave/renderer-webgl'
import type { WaveStats } from './wave/WaveField'

/** Shown only with ?debug in the address: timing, grid, and a context-loss test. */
export function WaveDebug({ stats, canvas }: { stats: WaveStats | null; canvas: HTMLCanvasElement | null }) {
  return (
    <div className="wave-debug reading" data-no-wave>
      {stats ? (
        <>
          <div>renderer {stats.renderer}</div>
          <div>
            grid {stats.nx} × {stats.ny}
          </div>
          <div>
            calc {stats.stepMs.toFixed(3)} ms/frame avg, {stats.stepMsMax.toFixed(3)} max
          </div>
          <div>steps/frame {stats.stepsPerFrame}</div>
        </>
      ) : (
        <div>waiting for stats (paused or off screen?)</div>
      )}
      {canvas && stats?.renderer === 'webgl2' && (
        <button type="button" className="button" onClick={() => loseContextForTesting(canvas)}>
          Lose WebGL context
        </button>
      )}
    </div>
  )
}
