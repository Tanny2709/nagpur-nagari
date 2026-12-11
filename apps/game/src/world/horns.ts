// Vehicle horns, synthesised with WebAudio (no recordings, so nothing to license): two
// detuned square waves a third apart for cars, a thin single tone for two-wheelers, a low pair
// for buses and tempos, and a nasal "pom" for autos. Placed in 3D at the vehicle.

import type { VehicleKind } from "./trafficSim";

interface Voice {
  /** Tone frequencies (Hz) sounded together. */
  freqs: number[];
  type: OscillatorType;
  /** Low-pass cut-off (Hz): lower is duller. */
  cutoff: number;
  gain: number;
  beepS: number;
}

const VOICES: Record<VehicleKind, Voice> = {
  bike: { freqs: [520], type: "sawtooth", cutoff: 2600, gain: 0.5, beepS: 0.13 },
  cycle: { freqs: [1900], type: "triangle", cutoff: 4000, gain: 0.25, beepS: 0.06 }, // a bell-ish ting
  auto: { freqs: [440, 466], type: "square", cutoff: 1400, gain: 0.55, beepS: 0.18 },
  car: { freqs: [415, 523], type: "square", cutoff: 2200, gain: 0.5, beepS: 0.2 },
  tempo: { freqs: [330, 415], type: "square", cutoff: 1600, gain: 0.7, beepS: 0.24 },
  bus: { freqs: [262, 330], type: "sawtooth", cutoff: 1300, gain: 0.85, beepS: 0.3 },
};

/** Horns further than this aren't played at all. */
export const HORN_RANGE_M = 90;
/** At most this many horns sounding at once. */
const MAX_VOICES = 4;

export class Horns {
  private ctx?: AudioContext;
  private master?: GainNode;
  private sounding = 0;
  enabled = true;

  private context(): AudioContext | undefined {
    if (this.ctx) return this.ctx;
    const Ctx = globalThis.AudioContext;
    if (!Ctx) return undefined;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.35;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  /** Moves the listener to the camera. */
  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setValueAtTime(x, t);
      l.positionY.setValueAtTime(y, t);
      l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(fy, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(x, y, z);
      l.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  play(kind: VehicleKind, beeps: number, long: boolean, x: number, y: number, z: number) {
    if (!this.enabled || this.sounding >= MAX_VOICES) return;
    const ctx = this.context();
    if (!ctx || !this.master) return;
    if (ctx.state === "suspended") void ctx.resume(); // needs a click first: the Start button
    if (ctx.state !== "running") return;
    const v = VOICES[kind];
    const pan = new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 6, rolloffFactor: 1.3, positionX: x, positionY: y + 1, positionZ: z });
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: v.cutoff, Q: 0.8 });
    const env = new GainNode(ctx, { gain: 0 });
    env.connect(filter).connect(pan).connect(this.master);
    const t0 = ctx.currentTime + 0.02;
    const beep = long ? v.beepS * 3.5 : v.beepS;
    const gapS = 0.09;
    let t = t0;
    const n = long ? 1 : beeps;
    for (let k = 0; k < n; k++) {
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(v.gain, t + 0.012);
      env.gain.setValueAtTime(v.gain, t + beep - 0.03);
      env.gain.linearRampToValueAtTime(0, t + beep);
      t += beep + gapS;
    }
    const oscs = v.freqs.map((f) => new OscillatorNode(ctx, { type: v.type, frequency: f * (0.97 + 0.06 * Math.random()) }));
    for (const o of oscs) {
      o.connect(env);
      o.start(t0);
      o.stop(t + 0.05);
    }
    this.sounding++;
    oscs[0].onended = () => {
      this.sounding--;
      env.disconnect();
      pan.disconnect();
    };
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = undefined;
  }
}
