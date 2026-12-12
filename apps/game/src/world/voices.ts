// Synthesised voices for street chatter, shopkeepers and the storyteller (Phase 2). No recordings
// and no real words: a short "utterance" is built like speech — a continuous voiced (glottal)
// source shaped by three vowel formants that glide from syllable to syllable, with a pitch contour
// and soft consonant onsets — so you hear someone talking, not a string of beeps. Positioned in
// 3D and gated by the Sound switch (audio.ts).

import { audio } from "./audio";

export type Voice = "man" | "woman";

/** Vowel formants (F1, F2, F3) in Hz for a man; scaled up a little for a woman. */
const VOWELS: [number, number, number][] = [
  [730, 1090, 2440], // a
  [530, 1840, 2480], // e
  [270, 2290, 3010], // i
  [570, 840, 2410], // o
  [300, 870, 2240], // u
];

let noiseBuf: AudioBuffer | undefined;
function noise(ctx: AudioContext) {
  if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/**
 * Speak a short line's worth of sound at (x, y, z): `syllables` flowing syllables at a pitch set by
 * the voice. Does nothing when the sound is off.
 */
export function speak(x: number, y: number, z: number, voice: Voice = "man", syllables = 3, seed = Math.random()) {
  const a = audio();
  if (!a) return;
  const { ctx, master } = a;

  let rng = (Math.floor(seed * 1e9) >>> 0) || 1;
  const rand = () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 2 ** 32);

  const n = Math.max(2, Math.min(9, Math.round(syllables)));
  const f0 = (voice === "woman" ? 190 : 115) * (0.95 + rand() * 0.12);
  const fScale = voice === "woman" ? 1.16 : 1;

  // Syllable timing.
  const durs: number[] = [];
  for (let i = 0; i < n; i++) durs.push(0.15 + rand() * 0.08);
  const starts: number[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    starts.push(acc);
    acc += durs[i];
  }
  const total = acc;

  const t0 = ctx.currentTime + 0.02;
  const pan = new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 8, rolloffFactor: 1.3, maxDistance: 60, positionX: x, positionY: y, positionZ: z });
  pan.connect(master);
  const out = ctx.createGain();
  out.gain.value = 1.4;
  out.connect(pan);

  // The syllable amplitude envelope sits after the formants: a hump per syllable that dips but
  // doesn't go silent between them (so it flows), with an overall fade in and out.
  const body = ctx.createGain();
  body.connect(out);
  body.gain.setValueAtTime(0, t0);
  for (let i = 0; i < n; i++) {
    const t = t0 + starts[i];
    body.gain.linearRampToValueAtTime(0.95, t + 0.03);
    body.gain.linearRampToValueAtTime(0.42, t + durs[i] - 0.02);
  }
  body.gain.linearRampToValueAtTime(0, t0 + total + 0.05);

  // Voiced (glottal) source: two slightly detuned saws. A little goes straight through a low-pass
  // for warmth; most is shaped by the formants.
  const oscs = [0, 1].map((k) => {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.detune.value = k === 0 ? -4 : 4;
    return o;
  });
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2600;
  lp.Q.value = 0.5;
  const lpGain = ctx.createGain();
  lpGain.gain.value = 0.22;
  for (const o of oscs) o.connect(lp);
  lp.connect(lpGain).connect(body);

  // Pitch contour: a gentle rise into the line and a fall at the end, with a wobble per syllable.
  const setF0 = (osc: OscillatorNode) => {
    osc.frequency.setValueAtTime(f0 * 0.96, t0);
    for (let i = 0; i < n; i++) {
      const t = t0 + starts[i];
      const bump = 1 + (i < n - 1 ? 0.06 : -0.1) + (rand() - 0.5) * 0.06;
      osc.frequency.linearRampToValueAtTime(f0 * bump, t + durs[i] * 0.5);
    }
    osc.frequency.linearRampToValueAtTime(f0 * 0.85, t0 + total);
  };
  oscs.forEach(setF0);

  // Three formant band-passes in parallel, their frequencies gliding to each syllable's vowel.
  const formGains = [1.0, 0.6, 0.3];
  for (let b = 0; b < 3; b++) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 6 + b * 2;
    const g = ctx.createGain();
    g.gain.value = formGains[b];
    for (const o of oscs) o.connect(bp);
    bp.connect(g).connect(body);
    const v0 = VOWELS[Math.floor(rand() * VOWELS.length)];
    bp.frequency.setValueAtTime(v0[b] * fScale, t0);
    for (let i = 0; i < n; i++) {
      const v = VOWELS[Math.floor(rand() * VOWELS.length)];
      const t = t0 + starts[i];
      bp.frequency.linearRampToValueAtTime(v[b] * fScale * (0.97 + rand() * 0.06), t + 0.05);
    }
  }

  // Soft consonant onsets: a short filtered-noise tick at the start of most syllables.
  for (let i = 0; i < n; i++) {
    if (i > 0 && rand() < 0.35) continue;
    const t = t0 + starts[i];
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1200 + rand() * 2500;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.14, t + 0.012);
    ng.gain.linearRampToValueAtTime(0, t + 0.05);
    src.connect(hp).connect(ng).connect(out);
    src.start(t);
    src.stop(t + 0.07);
  }

  const end = t0 + total + 0.1;
  oscs.forEach((o) => {
    o.start(t0);
    o.stop(end);
  });
  setTimeout(() => (out.disconnect(), pan.disconnect()), (end - ctx.currentTime + 0.2) * 1000);
}
