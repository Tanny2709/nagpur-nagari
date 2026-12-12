// The sound of where you are, synthesised with WebAudio (no recordings, nothing to license):
// a rumble of traffic and a murmur of voices as busy as the street round you, birds by day in
// and near parks, crickets at night, water lapping by the lakes, and rain and thunder.
//
// Each layer is a loop of noise through a filter, or short synthesised calls, with a level set
// a few times a second from what's round the camera (AmbienceView.tsx). None is placed in 3D: they
// are the air of the place, not a source.

import { audio } from "./audio";

export interface AmbienceLevels {
  /** 0..1 each. */
  traffic: number;
  crowd: number;
  birds: number;
  crickets: number;
  water: number;
  rain: number;
}

/** Level (gain) of each layer at 1. */
const MIX = { traffic: 0.22, crowd: 0.12, water: 0.18, rain: 0.3, crickets: 0.035, birds: 0.09 };
/** Seconds for a layer's level to follow a change. */
const FOLLOW_S = 1.2;

type Ctx = AudioContext;

function noiseBuffer(ctx: Ctx, colour: "white" | "brown" | "pink", seconds = 4) {
  const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  let b0 = 0,
    b1 = 0,
    b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (colour === "white") d[i] = w;
    else if (colour === "brown") d[i] = last = (last + 0.02 * w) / 1.02;
    else {
      // Paul Kellet's economy pink filter.
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    }
  }
  // Normalise, and cross-fade the ends so the loop has no click.
  let peak = 0;
  for (const v of d) peak = Math.max(peak, Math.abs(v));
  const fade = Math.floor(ctx.sampleRate * 0.05);
  for (let i = 0; i < d.length; i++) {
    d[i] /= peak || 1;
    if (i < fade) d[i] = d[i] * (i / fade) + d[d.length - fade + i] * (1 - i / fade);
  }
  return b;
}

function loop(ctx: Ctx, out: AudioNode, buffer: AudioBuffer, filters: BiquadFilterOptions[], rate = 1) {
  const src = new AudioBufferSourceNode(ctx, { buffer, loop: true, playbackRate: rate });
  const gain = new GainNode(ctx, { gain: 0 });
  let node: AudioNode = src;
  for (const f of filters) node = node.connect(new BiquadFilterNode(ctx, f));
  node.connect(gain).connect(out);
  src.start(ctx.currentTime, Math.random() * buffer.duration);
  return gain;
}

export class AmbienceSound {
  private ctx?: Ctx;
  private bus?: GainNode;
  private gains?: Record<"traffic" | "crowd" | "water" | "rain" | "crickets", GainNode>;
  private crowdSwell = 0.5;
  private nextBird = 0;
  private nextCricketChange = 0;
  private cricketRate?: OscillatorNode;
  private rumble?: AudioBuffer;

  /** Sets the layers' levels; builds the sound the first time audio is running. */
  update(l: AmbienceLevels) {
    const a = audio();
    if (!a) return;
    if (!this.ctx || this.ctx !== a.ctx) this.build(a.ctx, a.master);
    const ctx = this.ctx!;
    const g = this.gains!;
    const t = ctx.currentTime;
    // Voices rise and fall a little, as a crowd's do.
    this.crowdSwell = Math.max(0.25, Math.min(1, this.crowdSwell + (Math.random() - 0.5) * 0.15));
    const set = (n: GainNode, v: number) => n.gain.setTargetAtTime(v, t, FOLLOW_S / 3);
    set(g.traffic, MIX.traffic * l.traffic);
    set(g.crowd, MIX.crowd * l.crowd * this.crowdSwell);
    set(g.water, MIX.water * l.water);
    set(g.rain, MIX.rain * l.rain);
    set(g.crickets, MIX.crickets * l.crickets);
    if (t > this.nextCricketChange && this.cricketRate) {
      // Crickets chirp in runs: change the pulse rate now and then.
      this.cricketRate.frequency.setTargetAtTime(22 + Math.random() * 18, t, 0.5);
      this.nextCricketChange = t + 3 + Math.random() * 6;
    }
    if (l.birds > 0.05 && t > this.nextBird) {
      this.bird(l.birds);
      this.nextBird = t + (0.6 + Math.random() * 3.5) / l.birds;
    }
  }

  /** A clap of thunder, `delayS` after the flash (light outruns sound), rolling for seconds. */
  thunder(delayS: number) {
    const a = audio();
    if (!a || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delayS;
    this.rumble ??= noiseBuffer(ctx, "brown", 5);
    const src = new AudioBufferSourceNode(ctx, { buffer: this.rumble });
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 260 + Math.random() * 200 });
    const env = new GainNode(ctx, { gain: 0 });
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1.1, t + 0.08);
    env.gain.setTargetAtTime(0.45, t + 0.1, 0.4);
    env.gain.setTargetAtTime(0, t + 1.2, 1.1);
    src.connect(lp).connect(env).connect(this.bus!);
    src.start(t);
    src.stop(t + 5);
    src.onended = () => env.disconnect();
  }

  private build(ctx: Ctx, master: GainNode) {
    this.ctx = ctx;
    this.bus = new GainNode(ctx, { gain: 0.7 }); // ambience under the voices (P5b mix)
    this.bus.connect(master);
    const white = noiseBuffer(ctx, "white");
    const brown = noiseBuffer(ctx, "brown");
    const pink = noiseBuffer(ctx, "pink");
    const gains = {
      // Engines and tyres blurred together: a low rumble.
      traffic: loop(ctx, this.bus, brown, [{ type: "lowpass", frequency: 420, Q: 0.5 }]),
      // Voices: the speech band of pink noise.
      crowd: loop(ctx, this.bus, pink, [
        { type: "bandpass", frequency: 650, Q: 0.6 },
        { type: "peaking", frequency: 1800, Q: 1, gain: 4 },
      ]),
      // Water against the bank: low noise, slowly swelling (below).
      water: loop(ctx, this.bus, brown, [{ type: "bandpass", frequency: 520, Q: 0.4 }], 1.6),
      // Rain: a hiss of drops over a soft roar.
      rain: loop(ctx, this.bus, white, [
        { type: "highpass", frequency: 900 },
        { type: "lowpass", frequency: 7000 },
      ]),
      crickets: new GainNode(ctx, { gain: 0 }),
    };
    // Water swells every few seconds.
    const swell = new OscillatorNode(ctx, { frequency: 0.18 });
    const depth = new GainNode(ctx, { gain: 0.5 });
    const waterAmp = new GainNode(ctx, { gain: 0.5 });
    gains.water.disconnect();
    gains.water.connect(waterAmp).connect(this.bus);
    swell.connect(depth).connect(waterAmp.gain);
    swell.start();
    // Crickets: a high tone pulsed on and off.
    const tone = new OscillatorNode(ctx, { type: "sine", frequency: 4700 });
    // The square wave (-1..1) halved and lifted by the gain's own 0.5: on, off, on, off.
    const pulse = new GainNode(ctx, { gain: 0.5 });
    const rate = new OscillatorNode(ctx, { type: "square", frequency: 30 });
    rate.connect(new GainNode(ctx, { gain: 0.5 })).connect(pulse.gain);
    tone.connect(pulse).connect(gains.crickets).connect(this.bus);
    tone.start();
    rate.start();
    this.cricketRate = rate;
    this.gains = gains;
  }

  /** One bird: a few quick whistled notes, sweeping, somewhere off to one side. */
  private bird(level: number) {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + 0.02;
    const pan = new StereoPannerNode(ctx, { pan: Math.random() * 1.6 - 0.8 });
    const env = new GainNode(ctx, { gain: 0 });
    const osc = new OscillatorNode(ctx, { type: "sine" });
    osc.connect(env).connect(pan).connect(this.bus!);
    const notes = 2 + Math.floor(Math.random() * 5);
    const base = 2200 + Math.random() * 2400;
    const len = 0.05 + Math.random() * 0.08;
    const vol = MIX.birds * (0.4 + 0.6 * level) * (0.4 + Math.random() * 0.6);
    let t = t0;
    for (let i = 0; i < notes; i++) {
      const f = base * (0.85 + Math.random() * 0.4);
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t + len);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(vol, t + 0.01);
      env.gain.linearRampToValueAtTime(0, t + len);
      t += len + 0.03 + Math.random() * 0.06;
    }
    osc.start(t0);
    osc.stop(t + 0.05);
    osc.onended = () => pan.disconnect();
  }
}

/** The layers' levels for a place: pure, so it can be tested. */
export function ambienceLevels(p: {
  /** Sum over nearby vehicles and people of (1 - distance / range): see streetState.busy. */
  vehicles: number;
  people: number;
  /** Metres to the nearest water and park (0 inside). */
  waterM: number;
  parkM: number;
  /** 0 day .. 1 night. */
  night: number;
  rain: number;
}): AmbienceLevels {
  const near = (m: number, range: number) => Math.max(0, 1 - m / range);
  const rainHush = 1 - 0.7 * p.rain; // birds and crickets fall quiet in the rain
  return {
    traffic: Math.min(1, 0.15 + p.vehicles / 6),
    crowd: Math.min(1, p.people / 8) * (1 - 0.6 * p.rain),
    birds: (1 - p.night) * (0.12 + 0.88 * Math.max(near(p.parkM, 120), 0.6 * near(p.waterM, 150))) * rainHush,
    crickets: p.night * (0.35 + 0.65 * near(p.parkM, 150)) * rainHush,
    water: near(p.waterM, 90),
    rain: p.rain,
  };
}
