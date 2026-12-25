/** About five minutes of heartbeats. */
const SAMPLES = 60;
/** The wall clock moving this far against the monotonic clock means it was set, or the machine slept. */
const JUMP_MS = 2_000;

/**
 * Estimates the gateway's clock minus this machine's clock from heartbeats. A sample is taken on arrival, so
 * it is the real offset minus the time the message was on its way: the largest recent sample is the closest
 * one, and a late heartbeat never makes the data look younger. Samples from before a jump of the wall clock are
 * dropped.
 */
export class ClockOffset {
  private samples: number[] = [];
  private skew: number | null = null;

  constructor(private readonly monotonicNow: () => number = () => performance.now()) {}

  /** Takes in the time a heartbeat carried and returns the offset to use. */
  add(gatewayMs: number): number {
    const wall = Date.now();
    const skew = wall - this.monotonicNow();
    if (this.skew !== null && Math.abs(skew - this.skew) > JUMP_MS) this.samples = [];
    this.skew = skew;
    this.samples.push(gatewayMs - wall);
    if (this.samples.length > SAMPLES) this.samples.shift();
    return Math.max(...this.samples);
  }
}
