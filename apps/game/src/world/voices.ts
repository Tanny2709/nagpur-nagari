// Synthesised voices for street chatter and shopkeepers' call-outs (Phase 2 P5b). No recordings and
// no real words: a short "utterance" is a handful of vowel-like blips (a saw through two formant
// band-passes), so you hear someone talking without putting words in anyone's mouth. Positioned in
// 3D, gated by the Sound switch like everything else (audio.ts).

import { audio } from "./audio";

export type Voice = "man" | "woman";

/** Rough first/second formant pairs (Hz) for a few vowels — enough to read as speech, not words. */
const FORMANTS: [number, number][] = [
  [700, 1200], // ah
  [500, 1000], // oh
  [400, 2000], // ee
  [600, 1600], // eh
  [450, 900], // uu
];

/**
 * Speak a short line's worth of sound at (x, y, z): `syllables` vowel blips at a pitch set by the
 * voice, with a little melody. Does nothing when the sound is off.
 */
export function speak(x: number, y: number, z: number, voice: Voice = "man", syllables = 3, seed = Math.random()) {
  const a = audio();
  if (!a) return;
  const { ctx, master } = a;
  const base = voice === "woman" ? 200 : 125;
  const pan = new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 8, rolloffFactor: 1.3, maxDistance: 60, positionX: x, positionY: y, positionZ: z });
  const out = ctx.createGain();
  out.gain.value = 1.35; // voices sit above the music and ambience
  out.connect(pan);
  pan.connect(master);

  let rng = Math.floor(seed * 1e9) >>> 0;
  const rand = () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 2 ** 32);

  const t0 = ctx.currentTime;
  const dur = 0.13;
  const n = Math.max(1, Math.min(6, syllables));
  for (let i = 0; i < n; i++) {
    const t = t0 + i * (dur + 0.04);
    // Pitch wanders a little, dropping towards the end (a falling, friendly cadence).
    const f0 = base * (0.9 + 0.3 * rand()) * (1 - 0.12 * (i / n));
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f0 * (0.96 + 0.08 * rand()), t + dur);
    const [f1, f2] = FORMANTS[Math.floor(rand() * FORMANTS.length)];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.9, t + 0.02);
    g.gain.setValueAtTime(0.9, t + dur - 0.03);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const b1 = ctx.createBiquadFilter();
    b1.type = "bandpass";
    b1.frequency.value = f1 * (voice === "woman" ? 1.15 : 1);
    b1.Q.value = 6;
    const b2 = ctx.createBiquadFilter();
    b2.type = "bandpass";
    b2.frequency.value = f2 * (voice === "woman" ? 1.15 : 1);
    b2.Q.value = 8;
    osc.connect(b1);
    osc.connect(b2);
    b1.connect(g);
    b2.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
  const end = t0 + n * (dur + 0.04) + 0.1;
  out.gain.setValueAtTime(0.5, end - 0.05);
  out.gain.linearRampToValueAtTime(0, end);
  setTimeout(() => (pan.disconnect(), out.disconnect()), (end - t0 + 0.2) * 1000);
}
