/**
 * Fixed-timestep loop with an accumulator. The simulation always advances in
 * exact STEP increments (deterministic); rendering happens once per frame with
 * an interpolation alpha.
 */
export const STEP = 1 / 60;
/**
 * Catch-up cap: a slow frame runs at most this many steps (below ~15 fps the game slows down rather
 * than spiralling: more steps per frame -> a slower frame -> even more steps).
 */
export const MAX_STEPS_PER_FRAME = 4;

export class FixedStepper {
  private acc = 0;
  public steps = 0;

  constructor(
    private readonly update: (dt: number) => void,
    private readonly step = STEP,
    private readonly maxSteps = MAX_STEPS_PER_FRAME,
  ) {}

  /** Advance by a real elapsed time (seconds). Returns the interpolation alpha. */
  advance(elapsed: number): number {
    this.acc += Math.min(Math.max(elapsed, 0), this.step * this.maxSteps);
    let n = 0;
    while (this.acc >= this.step && n < this.maxSteps) {
      this.update(this.step);
      this.acc -= this.step;
      this.steps++;
      n++;
    }
    if (n === this.maxSteps) this.acc = Math.min(this.acc, this.step);
    return this.acc / this.step;
  }
}

/**
 * Browser driver: requestAnimationFrame -> callback with the elapsed frame
 * time. The callback advances the FixedStepper itself (so it can skip it
 * while paused) and renders.
 */
export function startLoop(_stepper: FixedStepper, frameFn: (alpha: number, frameDt: number) => void, onError?: (err: unknown) => void, minFrame?: () => number): () => void {
  let last = performance.now();
  let running = true;
  const frame = (now: number) => {
    if (!running) return;
    const elapsed = (now - last) / 1000;
    // Frame-rate cap (settings): skip display refreshes until the frame is due (2 ms slack for vsync jitter).
    const min = minFrame ? minFrame() : 0;
    if (min > 0 && elapsed < min - 0.002) {
      requestAnimationFrame(frame);
      return;
    }
    last = now;
    try {
      frameFn(0, Math.min(elapsed, 0.1));
    } catch (err) {
      // Never let one bad frame kill the game loop.
      console.error(err);
      onError?.(err);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => {
    running = false;
  };
}
