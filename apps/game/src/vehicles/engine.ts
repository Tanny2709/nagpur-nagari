// Engine speed for the sound: an automatic gearbox (or a scooter's CVT) turning road speed and
// throttle into rpm and load.

import type { EngineSpec } from "./specs";

export class Engine {
  rpm: number;
  /** 1-based gear (0 for a CVT). */
  gear = 1;
  /** 0..1: how hard it's working (throttle, eased). */
  load = 0;
  /** Seconds left of a gear change (the throttle is cut). */
  shifting = 0;

  constructor(readonly spec: EngineSpec) {
    this.rpm = spec.idle;
  }

  update(dt: number, speed: number, throttle: number) {
    const e = this.spec;
    const v = Math.abs(speed);
    const push = Math.max(0, throttle);
    this.load += (push - this.load) * (1 - Math.exp(-dt * 8));
    let target: number;
    if (!e.gears.length) {
      // CVT: revs rise to a band and hold while the scooter gathers speed.
      const roll = e.idle + (v / 22) * (e.redline - e.idle) * 0.8;
      target = push > 0 ? Math.max(roll, e.idle + (0.55 + 0.3 * push) * (e.redline - e.idle)) : roll;
      this.gear = 0;
    } else {
      this.shifting = Math.max(0, this.shifting - dt);
      const inGear = (g: number) => v * e.gears[g - 1];
      if (this.gear < e.gears.length && inGear(this.gear) > e.redline * 0.82) this.shift(+1);
      else if (this.gear > 1 && inGear(this.gear) < e.redline * (push > 0.6 ? 0.45 : 0.3)) this.shift(-1);
      // The clutch slips at a standstill: revs with the throttle, not the wheels.
      target = Math.max(inGear(this.gear), e.idle + push * (this.gear === 1 ? 0.35 : 0.1) * (e.redline - e.idle));
      if (this.shifting > 0) target *= 0.9;
    }
    target = Math.min(e.redline, Math.max(e.idle, target));
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt * (this.shifting > 0 ? 20 : 7)));
  }

  /** Throttle multiplier: nothing while the clutch is in. */
  get drive() {
    return this.shifting > 0 ? 0.3 : 1;
  }

  private shift(by: number) {
    this.gear += by;
    this.shifting = by > 0 ? 0.25 : 0.12;
  }

  /** Firing pulses per second at the current rpm (the engine note's fundamental). */
  get pulseHz() {
    return (this.rpm / 60) * this.spec.pulsesPerRev;
  }
}
