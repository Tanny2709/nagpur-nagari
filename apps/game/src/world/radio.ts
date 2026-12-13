// The radio: three invented stations of music composed as it plays, synthesised with WebAudio
// (no recordings or tracks, so nothing to license). Each "song" is generated from a seed: key,
// tempo, scale, chords, a melody and drum patterns; after it, a short station chime, and the next.
//
//   Nagari FM 99.7        upbeat, with synthesised tabla (keherwa, 8 beats), bass, pads, a lead
//   Orange City Lo-fi 88.4 slow, swung beats, soft electric-piano chords, vinyl crackle
//   Raag Rang 105.1       tanpura drone and plucked melody in the raga of the hour, slow tabla
//
// The raga follows the time of day as Hindustani tradition associates them (Bhairav at dawn,
// Bilawal by morning, Bhimpalasi in the afternoon, Yaman in the evening, Malkauns late at night).
// The music is generic and generated: it isn't, and doesn't imitate, any real recording.

import { mulberry32 } from "../game/math";
import { audio } from "./audio";
import { dayClock } from "./sky";

export type Style = "filmi" | "lofi" | "classical";
export interface Station {
  name: string;
  freq: string;
  style: Style;
}

/** Invented names and frequencies. */
export const STATIONS: Station[] = [
  { name: "Nagari FM", freq: "99.7", style: "filmi" },
  { name: "Orange City Lo-fi", freq: "88.4", style: "lofi" },
  { name: "Raag Rang", freq: "105.1", style: "classical" },
];

const RAGAS: { name: string; from: number; to: number; scale: number[] }[] = [
  { name: "Bhairav", from: 4, to: 9, scale: [0, 1, 4, 5, 7, 8, 11] },
  { name: "Bilawal", from: 9, to: 13, scale: [0, 2, 4, 5, 7, 9, 11] },
  { name: "Bhimpalasi", from: 13, to: 17, scale: [0, 2, 3, 5, 7, 9, 10] },
  { name: "Yaman", from: 17, to: 22, scale: [0, 2, 4, 6, 7, 9, 11] },
  { name: "Malkauns", from: 22, to: 28, scale: [0, 3, 5, 8, 10] },
];

/** The raga for an hour of the day. */
export function ragaAt(hour: number) {
  const h = hour < 4 ? hour + 24 : hour;
  return RAGAS.find((r) => h >= r.from && h < r.to) ?? RAGAS[4];
}

const FILMI_SCALES = [
  [0, 2, 3, 5, 7, 9, 10], // Kafi (Dorian)
  [0, 1, 3, 5, 7, 8, 10], // Bhairavi (Phrygian)
  [0, 2, 4, 5, 7, 9, 10], // Khamaj (Mixolydian)
  [0, 2, 3, 5, 7, 8, 10], // Asavari (Aeolian)
];
const TITLE_A = ["Monsoon", "Santra", "Midnight", "Chai", "Sunday", "Neon", "Slow", "Golden", "Rooftop", "First Rain", "Late Bus", "Old City"];
const TITLE_B = ["Over Sitabuldi", "Sunset", "Shuffle", "Express", "Dreams", "at Futala", "Lights", "Ride", "Song", "Evening", "Breeze", "Steps"];

/** A song: everything needed to play it, from a seed. Pure, so it can be tested. */
export interface Song {
  title: string;
  style: Style;
  bpm: number;
  /** Sa (the tonic), Hz. */
  root: number;
  scale: number[];
  bars: number;
  beatsPerBar: number;
  swing: number;
  /** Chord roots per bar, as scale degrees. */
  chords: number[];
  /** Melody: per eighth-note step, a scale degree (from Sa, may go past an octave) or null. */
  melody: (number | null)[];
  raga?: string;
}

export function composeSong(style: Style, seed: number, hour = 12): Song {
  const r = mulberry32(seed);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const raga = style === "classical" ? ragaAt(hour) : undefined;
  const bpm = style === "filmi" ? 96 + Math.floor(r() * 24) : style === "lofi" ? 70 + Math.floor(r() * 14) : 54 + Math.floor(r() * 12);
  const beatsPerBar = style === "classical" ? 16 : style === "filmi" ? 8 : 4;
  const bars = style === "classical" ? 6 : style === "filmi" ? 16 : 24;
  const scale = raga
    ? raga.scale
    : style === "filmi"
      ? pick(FILMI_SCALES)
      : pick([
          [0, 2, 3, 5, 7, 8, 10],
          [0, 2, 4, 5, 7, 9, 11],
        ]);
  // Sa between about C#3 and G#3: a comfortable middle for every voice.
  const root = 138.6 * 2 ** (Math.floor(r() * 7) / 12);
  const progressions =
    style === "lofi"
      ? [
          [1, 4, 0, 5],
          [0, 5, 3, 4],
          [5, 3, 0, 4],
        ]
      : [
          [0, 6, 5, 6],
          [0, 3, 4, 0],
          [0, 5, 3, 4],
          [0, 0, 3, 4],
        ];
  const prog = pick(progressions);
  const chords = Array.from({ length: bars }, (_, b) => prog[b % prog.length]);
  // Melody: a phrase of short steps round the scale, repeated with changes, resting on Sa or Pa.
  const steps = bars * beatsPerBar * 2;
  const melody: (number | null)[] = [];
  const phraseLen = beatsPerBar * 2 * (style === "classical" ? 1 : 2);
  let motif: (number | null)[] = [];
  let deg = style === "classical" ? 0 : 7;
  const n = scale.length;
  for (let i = 0; i < steps; i++) {
    const inPhrase = i % phraseLen;
    if (inPhrase === 0 && (motif.length === 0 || r() < 0.4)) motif = [];
    if (motif.length > inPhrase && r() < 0.8) {
      melody.push(motif[inPhrase]);
      continue;
    }
    const rest = style === "classical" ? 0.45 : style === "lofi" ? 0.55 : 0.3;
    let note: number | null = null;
    if (inPhrase >= phraseLen - 2)
      note = r() < 0.5 ? null : r() < 0.6 ? n : 4; // land on Sa' or Pa
    else if (r() > rest) {
      const step = r() < 0.75 ? (r() < 0.5 ? 1 : -1) : Math.floor(r() * 5) - 2;
      deg = Math.max(0, Math.min(2 * n - 1, deg + step));
      note = deg;
    }
    melody.push(note);
    motif[inPhrase] = note;
  }
  const title = raga ? `Raag ${raga.name}` : `${pick(TITLE_A)} ${pick(TITLE_B)}`;
  return { title, style, bpm, root, scale, bars, beatsPerBar, swing: style === "lofi" ? 0.62 : 0.5, chords, melody, raga: raga?.name };
}

/** Frequency of a scale degree (may be negative or past the octave). */
export function degreeHz(s: Song, deg: number, octave = 0) {
  const n = s.scale.length;
  const o = Math.floor(deg / n);
  const semis = s.scale[((deg % n) + n) % n] + 12 * (o + octave);
  return s.root * 2 ** (semis / 12);
}

// Tabla strokes (bols) per beat. Keherwa: dha ge na ti | na ka dhi na. Teentaal: 16 beats.
const KEHERWA = ["dha", "ge", "na", "ti", "na", "ka", "dhi", "na"];
const TEENTAAL = ["dha", "dhin", "dhin", "dha", "dha", "dhin", "dhin", "dha", "dha", "tin", "tin", "ta", "ta", "dhin", "dhin", "dha"];

const LOOKAHEAD_S = 0.25;

/** Plays a station. One per game; `play` switches station, `stop` fades out. */
export class Radio {
  private ctx?: AudioContext;
  private bus?: GainNode;
  private timer?: ReturnType<typeof setInterval>;
  private song?: Song;
  private step = 0;
  private nextAt = 0;
  private seed = Math.floor(Math.random() * 1e6);
  private noise?: AudioBuffer;
  private drone: OscillatorNode[] = [];
  private station?: Station;
  /** Called with each new song's title. */
  onSong?: (title: string) => void;

  play(station: Station) {
    const a = audio();
    if (!a) return false;
    if (this.station === station && this.timer) return true;
    this.stop(0.05);
    this.ctx = a.ctx;
    // A car stereo: no deep bass, no fizz.
    this.bus = new GainNode(a.ctx, { gain: 0 });
    const hp = new BiquadFilterNode(a.ctx, { type: "highpass", frequency: 90 });
    const lp = new BiquadFilterNode(a.ctx, { type: "lowpass", frequency: 7500 });
    this.bus.connect(hp).connect(lp).connect(a.master);
    this.bus.gain.setTargetAtTime(0.3, a.ctx.currentTime, 0.3); // music kept quiet under the voices (P5b mix)
    this.noise ??= whiteNoise(a.ctx);
    this.station = station;
    this.newSong(a.ctx.currentTime + 0.1);
    this.timer = setInterval(() => this.schedule(), 50);
    return true;
  }

  /** Lower the music under an announcement, then bring it back (metro2 MT3). */
  duck(on: boolean) {
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(on ? 0.05 : 0.3, this.ctx.currentTime, 0.15);
  }

  stop(fadeS = 0.4) {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const bus = this.bus;
    const ctx = this.ctx;
    for (const d of this.drone) d.stop((ctx?.currentTime ?? 0) + fadeS + 0.1);
    this.drone = [];
    if (bus && ctx) {
      bus.gain.setTargetAtTime(0, ctx.currentTime, fadeS / 3);
      setTimeout(() => bus.disconnect(), (fadeS + 0.5) * 1000);
    }
    this.bus = undefined;
    this.station = undefined;
  }

  private newSong(at: number) {
    this.song = composeSong(this.station!.style, this.seed++, dayClock.hour);
    this.step = 0;
    this.nextAt = at;
    if (this.song.style === "classical") this.startDrone(at);
    this.onSong?.(this.song.title);
  }

  private schedule() {
    const ctx = this.ctx!;
    const s = this.song!;
    const stepS = 60 / s.bpm / 2; // eighth notes
    while (this.nextAt < ctx.currentTime + LOOKAHEAD_S) {
      const total = s.bars * s.beatsPerBar * 2;
      if (this.step >= total) {
        this.chime(this.nextAt + 0.2);
        for (const d of this.drone) d.stop(this.nextAt + 1.5);
        this.drone = [];
        this.newSong(this.nextAt + 2.2);
        continue;
      }
      // Swing: the off-beat eighth comes late.
      const t = this.nextAt + (this.step % 2 ? (s.swing - 0.5) * 2 * stepS : 0);
      this.playStep(s, this.step, t, stepS);
      this.step++;
      this.nextAt += stepS;
    }
  }

  private playStep(s: Song, step: number, t: number, stepS: number) {
    const beat = Math.floor(step / 2);
    const bar = Math.floor(beat / s.beatsPerBar);
    const inBar = beat % s.beatsPerBar;
    const onBeat = step % 2 === 0;
    const chord = s.chords[bar];
    const note = s.melody[step];
    if (s.style === "filmi") {
      if (onBeat) this.tabla(KEHERWA[inBar], t, s.root);
      if (onBeat && inBar % 4 === 0) this.bass(degreeHz(s, chord, -1), t, stepS * 3);
      if (onBeat && inBar === 0) this.pad(s, chord, t, stepS * 16, 0.05);
      if (note !== null) this.lead(degreeHz(s, note, 1), t, stepS * 0.95, 0.09);
    } else if (s.style === "lofi") {
      if (onBeat && (inBar === 0 || (inBar === 2 && bar % 2) || (step % 8 === 5 && bar % 2 === 0))) this.kick(t);
      if (onBeat && (inBar === 1 || inBar === 3)) this.snare(t);
      this.hat(t, onBeat ? 0.05 : 0.03);
      if (onBeat && inBar === 0) {
        this.pad(s, chord, t, stepS * 8, 0.07, true);
        this.bass(degreeHz(s, chord, -1), t, stepS * 3);
      }
      if (note !== null && bar % 4 > 1) this.lead(degreeHz(s, note, 1), t, stepS * 1.6, 0.05, true);
      if (Math.random() < 0.3) this.crackle(t);
    } else {
      // The first two cycles are alap: no drums, slow notes.
      const alap = bar < 2;
      if (!alap && onBeat) this.tabla(TEENTAAL[inBar], t, s.root * 1.5);
      if (note !== null && (!alap || step % 4 === 0)) this.pluck(degreeHz(s, note, 1), t, alap ? 0.16 : 0.11);
    }
  }

  // ---- instruments ----

  private env(t: number, attack: number, peak: number, decay: number) {
    const g = new GainNode(this.ctx!, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay / 3);
    g.connect(this.bus!);
    return g;
  }

  private tone(type: OscillatorType, f: number, t: number, len: number, out: AudioNode, f2?: number) {
    const o = new OscillatorNode(this.ctx!, { type, frequency: f });
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + Math.min(len, 0.25));
    o.connect(out);
    o.start(t);
    o.stop(t + len + 0.05);
    o.onended = () => out.disconnect();
    return o;
  }

  private noiseHit(t: number, len: number, filter: BiquadFilterOptions, peak: number) {
    const src = new AudioBufferSourceNode(this.ctx!, { buffer: this.noise });
    const f = new BiquadFilterNode(this.ctx!, filter);
    const g = this.env(t, 0.002, peak, len);
    src.connect(f).connect(g);
    src.start(t, Math.random() * 1.5);
    src.stop(t + len * 1.5);
    src.onended = () => g.disconnect();
  }

  /** Tabla: the bayan's low boom (with a rising "ge") and the dayan's ringing tone. */
  private tabla(bol: string, t: number, sa: number) {
    const low = bol === "dha" || bol === "dhin" || bol === "dhi" || bol === "ge";
    const high = bol !== "ge" && bol !== "ka";
    if (low) this.tone("sine", 75, t, 0.4, this.env(t, 0.004, 0.42, 0.35), bol === "ge" ? 105 : 62);
    if (high) {
      const ring = bol === "na" || bol === "ta" || bol === "dha" || bol === "tin" ? 0.22 : 0.1;
      this.tone("sine", sa * 2, t, ring, this.env(t, 0.002, 0.22, ring));
      this.tone("triangle", sa * 4.02, t, 0.05, this.env(t, 0.001, 0.06, 0.05));
    }
    this.noiseHit(t, 0.03, { type: "bandpass", frequency: bol === "ka" || bol === "ti" ? 2500 : 1200, Q: 1.5 }, bol === "ka" ? 0.18 : 0.08);
  }

  private kick(t: number) {
    this.tone("sine", 120, t, 0.3, this.env(t, 0.003, 0.5, 0.28), 45);
  }

  private snare(t: number) {
    this.noiseHit(t, 0.16, { type: "bandpass", frequency: 1700, Q: 0.7 }, 0.16);
  }

  private hat(t: number, peak: number) {
    this.noiseHit(t, 0.035, { type: "highpass", frequency: 7000 }, peak);
  }

  private crackle(t: number) {
    this.noiseHit(t + Math.random() * 0.2, 0.004, { type: "highpass", frequency: 3000 }, 0.05 + Math.random() * 0.05);
  }

  private bass(f: number, t: number, len: number) {
    const g = this.env(t, 0.01, 0.22, len);
    const lp = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: 500 });
    lp.connect(g);
    this.tone("triangle", f, t, len, lp);
  }

  /** A chord on the scale degree: three voices (four with the seventh for lo-fi). */
  private pad(s: Song, deg: number, t: number, len: number, peak: number, keys = false) {
    const g = this.env(t, keys ? 0.01 : 0.4, peak, keys ? len * 0.6 : len);
    const lp = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: keys ? 1800 : 1200 });
    lp.connect(g);
    for (const d of keys ? [0, 2, 4, 6] : [0, 2, 4]) {
      const f = degreeHz(s, deg + d);
      this.tone(keys ? "sine" : "sawtooth", f, t, len, lp);
      if (!keys) this.tone("sawtooth", f * 1.004, t, len, lp);
    }
  }

  /** A sung or blown line: triangle with a little vibrato. */
  private lead(f: number, t: number, len: number, peak: number, soft = false) {
    const g = this.env(t, soft ? 0.03 : 0.015, peak, len);
    const o = this.tone(soft ? "sine" : "triangle", f, t, len, g);
    const vib = new OscillatorNode(this.ctx!, { frequency: 5.5 });
    const depth = new GainNode(this.ctx!, { gain: f * 0.006 });
    vib.connect(depth).connect(o.frequency);
    vib.start(t);
    vib.stop(t + len + 0.05);
  }

  /**
   * A plucked string: bright saw and square through a filter that closes as the note rings,
   * with a slight slide up into the note. (Not Karplus–Strong: a WebAudio feedback loop can't
   * delay less than 128 samples, too long for strings above about 340 Hz.)
   */
  private pluck(f: number, t: number, peak: number) {
    const ctx = this.ctx!;
    const g = this.env(t, 0.003, peak, 1.4);
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 4200, Q: 3 });
    lp.frequency.setTargetAtTime(700, t, 0.18);
    lp.connect(g);
    for (const type of ["sawtooth", "square"] as const) {
      const o = this.tone(type, f * 0.985, t, 1.6, lp);
      o.frequency.setTargetAtTime(f, t, 0.03);
    }
  }

  /** Tanpura: Pa, Sa, Sa, low Sa, through a slowly opening filter. */
  private startDrone(t: number) {
    const s = this.song!;
    const g = new GainNode(this.ctx!, { gain: 0 });
    g.gain.linearRampToValueAtTime(0.06, t + 2);
    const lp = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: 900, Q: 2 });
    lp.connect(g).connect(this.bus!);
    const sa = s.root / 2;
    for (const f of [sa * 1.5, sa * 2, sa * 2.003, sa]) {
      const o = new OscillatorNode(this.ctx!, { type: "sawtooth", frequency: f });
      o.connect(lp);
      o.start(t);
      this.drone.push(o);
    }
    const lfo = new OscillatorNode(this.ctx!, { frequency: 0.7 });
    const depth = new GainNode(this.ctx!, { gain: 500 });
    lfo.connect(depth).connect(lp.frequency);
    lfo.start(t);
    this.drone.push(lfo);
  }

  /** The station's chime between songs: three bell notes. */
  private chime(t: number) {
    const base = this.station?.style === "lofi" ? 523 : this.station?.style === "classical" ? 440 : 587;
    [1, 1.25, 1.5].forEach((m, i) => this.tone("sine", base * m, t + i * 0.16, 0.6, this.env(t + i * 0.16, 0.005, 0.12, 0.6)));
  }
}

function whiteNoise(ctx: AudioContext) {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
