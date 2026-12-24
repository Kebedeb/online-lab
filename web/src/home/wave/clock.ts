/**
 * Turns real elapsed time into a whole number of fixed simulation steps, so
 * the simulation runs at the same speed on a 60 Hz and a 144 Hz screen.
 *
 * After a slow frame or a hidden tab, it runs at most `maxSteps` steps and
 * drops the rest, so the page never freezes while it tries to catch up.
 */
export class FixedStepClock {
  private accumulator = 0
  readonly dt: number
  readonly maxSteps: number

  constructor(dt: number, maxSteps: number) {
    if (!(dt > 0) || !Number.isFinite(dt)) throw new RangeError(`dt must be above 0, got ${dt}`)
    if (!Number.isInteger(maxSteps) || maxSteps < 1) {
      throw new RangeError(`maxSteps must be a whole number ≥ 1, got ${maxSteps}`)
    }
    this.dt = dt
    this.maxSteps = maxSteps
  }

  /** Add `elapsed` seconds of real time; returns how many steps to run now. */
  advance(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0
    this.accumulator += elapsed
    let steps = Math.floor(this.accumulator / this.dt)
    if (steps > this.maxSteps) {
      steps = this.maxSteps
      this.accumulator = 0
    } else {
      this.accumulator -= steps * this.dt
    }
    return steps
  }

  /** Forget any banked time, e.g. after a pause. */
  reset(): void {
    this.accumulator = 0
  }
}
