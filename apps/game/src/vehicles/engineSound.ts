// The player's engine and tyres, synthesised (no recordings, nothing to license).
//
// Engine: a sawtooth at the firing rate (rpm / 60 x pulses per turn) with its second harmonic
// and a sub-octave for a four-stroke's lope, plus a burst of noise on each firing, through a
// soft clipper and a low-pass that opens with revs and throttle. A single cylinder at idle
// fires about 13 times a second: the scooter's and the auto's putt-putt.
//
// Tyres: noise shaped by the surface under the wheels, louder with speed: a low hum on asphalt,
// a tick over every paving-tile joint, a gritty hiss on bare ground, a soft swish on grass.

import { audio } from "../world/audio";
import type { EngineSpec } from "./specs";

export type Surface = "asphalt" | "paving" | "dirt" | "grass" | "concrete";

/** The surface a city material (world/materials.ts) is to tyres. */
export function surfaceOf(material: string | undefined): Surface {
  switch (material) {
    case "asphalt":
    case "deck":
      return "asphalt";
    case "footpath":
      return "paving";
    case "median":
    case "park":
      return "grass";
    case "terrain":
      return "dirt";
    default:
      return "concrete";
  }
}

/** Tyre noise per surface: filter, centre (Hz), Q, loudness at 15 m/s, tile-joint ticking. */
const TYRES: Record<Surface, { type: BiquadFilterType; hz: number; q: number; gain: number; joints: number }> = {
  asphalt: { type: "lowpass", hz: 420, q: 0.7, gain: 0.35, joints: 0 },
  concrete: { type: "lowpass", hz: 650, q: 0.7, gain: 0.4, joints: 0 },
  paving: { type: "bandpass", hz: 700, q: 0.8, gain: 0.45, joints: 0.8 },
  dirt: { type: "bandpass", hz: 1900, q: 0.5, gain: 0.7, joints: 0 },
  grass: { type: "lowpass", hz: 1500, q: 0.5, gain: 0.35, joints: 0 },
};
/** Paving tiles are about this long (m): one tick per joint. */
const TILE_M = 0.5;

let noise: AudioBuffer | undefined;
function noiseBuffer(ctx: AudioContext) {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

function clipCurve() {
  const c = new Float32Array(256);
  for (let i = 0; i < c.length; i++) c[i] = Math.tanh(((i / 255) * 2 - 1) * 2.2);
  return c;
}

export class EngineSound {
  private ctx?: AudioContext;
  private stopAll: (() => void)[] = [];
  private osc: OscillatorNode[] = [];
  private fire?: OscillatorNode;
  private fireDepth?: GainNode;
  private burst?: BiquadFilterNode;
  private tone?: BiquadFilterNode;
  private level?: GainNode;
  private tyre?: BiquadFilterNode;
  private tyreLevel?: GainNode;
  private joints?: OscillatorNode;
  private jointDepth?: GainNode;
  private pan?: PannerNode;
  private surface: Surface = "asphalt";

  constructor(readonly spec: EngineSpec) {}

  /** Builds the sound graph once audio can run; true when running. */
  private ensure(): boolean {
    if (this.ctx) return true;
    const a = audio();
    if (!a) return false;
    const { ctx, master } = a;
    this.ctx = ctx;
    const pan = new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 4, rolloffFactor: 1 });
    pan.connect(master);
    // Engine.
    const level = new GainNode(ctx, { gain: 0 });
    const tone = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 400, Q: 1.2 });
    const shaper = new WaveShaperNode(ctx, { curve: clipCurve(), oversample: "2x" });
    const mix = new GainNode(ctx, { gain: 0.5 });
    mix.connect(shaper).connect(tone).connect(level).connect(pan);
    const voices: [OscillatorType, number, number][] = [
      ["sawtooth", 1, 0.6],
      ["square", 2, 0.22],
      ["sine", 0.5, 0.45],
    ];
    this.osc = voices.map(([type, mult, gain]) => {
      const o = new OscillatorNode(ctx, { type, frequency: 20 * mult });
      o.connect(new GainNode(ctx, { gain })).connect(mix);
      o.start();
      return o;
    });
    // A burst of noise on every firing: noise through a gain the firing oscillator opens.
    const n = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer(ctx), loop: true });
    const burst = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 900, Q: 0.9 });
    const gate = new GainNode(ctx, { gain: 0.1 });
    const fire = new OscillatorNode(ctx, { type: "square", frequency: 20 });
    const fireDepth = new GainNode(ctx, { gain: 0.1 });
    fire.connect(fireDepth).connect(gate.gain);
    n.connect(burst).connect(gate).connect(mix);
    n.start();
    fire.start();
    // Tyres.
    const tn = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer(ctx), loop: true, loopStart: 0.37 });
    const tyre = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 420, Q: 0.7 });
    const tyreLevel = new GainNode(ctx, { gain: 0 });
    const joints = new OscillatorNode(ctx, { type: "square", frequency: 1 });
    const jointDepth = new GainNode(ctx, { gain: 0 });
    joints.connect(jointDepth).connect(tyreLevel.gain);
    tn.connect(tyre).connect(tyreLevel).connect(pan);
    tn.start();
    joints.start();
    Object.assign(this, { pan, level, tone, fire, fireDepth, burst, tyre, tyreLevel, joints, jointDepth });
    this.stopAll = [...this.osc, n, fire, tn, joints].map((s) => () => s.stop());
    this.stopAll.push(() => pan.disconnect());
    return true;
  }

  /**
   * Call each frame while driving. rpm and load (0..1) from the Engine; speed (m/s); the surface
   * under the wheels; the vehicle's position.
   */
  update(pulseHz: number, rpm: number, load: number, speed: number, surface: Surface, x: number, y: number, z: number) {
    if (!this.ensure()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const e = this.spec;
    const set = (p: AudioParam, v: number, tc = 0.04) => p.setTargetAtTime(v, t, tc);
    const revs = (rpm - e.idle) / (e.redline - e.idle);
    for (const [i, o] of this.osc.entries()) set(o.frequency, pulseHz * [1, 2, 0.5][i]);
    set(this.fire!.frequency, pulseHz);
    set(this.fireDepth!.gain, 0.08 + 0.25 * load);
    set(this.burst!.frequency, Math.min(3000, 500 + pulseHz * 12));
    set(this.tone!.frequency, 180 + e.bright * (0.25 + 0.75 * revs) * (0.65 + 0.35 * load));
    set(this.level!.gain, e.loud * (0.35 + 0.3 * load + 0.25 * revs));
    // Tyres: louder with speed, ticking over tile joints.
    const v = Math.abs(speed);
    const ty = TYRES[surface];
    if (surface !== this.surface) {
      this.surface = surface;
      this.tyre!.type = ty.type;
    }
    set(this.tyre!.frequency, ty.hz * (0.8 + 0.02 * v), 0.1);
    set(this.tyre!.Q, ty.q, 0.1);
    const loud = ty.gain * Math.min(1.3, v / 15) * (v > 0.5 ? 1 : v / 0.5);
    set(this.tyreLevel!.gain, loud * (1 - 0.5 * ty.joints), 0.08);
    set(this.jointDepth!.gain, loud * 0.5 * ty.joints, 0.08);
    set(this.joints!.frequency, Math.max(0.1, v / TILE_M));
    this.pan!.positionX.setValueAtTime(x, t);
    this.pan!.positionY.setValueAtTime(y, t);
    this.pan!.positionZ.setValueAtTime(z, t);
  }

  /** Engine off: a short fade, then everything stops. */
  stop() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.level!.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    this.tyreLevel!.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    const stops = this.stopAll;
    this.stopAll = [];
    this.ctx = undefined;
    setTimeout(() => stops.forEach((s) => s()), 400);
  }
}
