// The game's one AudioContext, shared by horns and engines: created on first use and resumed
// once the page has had a click (the Start button), with a master volume, the Sound switch,
// and a listener that follows the camera (Game.tsx).

let ctx: AudioContext | undefined;
let master: GainNode | undefined;
/** Gain node between street NPC voices and master — set to 0 while in station/riding. */
let streetGain: GainNode | undefined;
let _streetMuted = false;
let on = true;
let paused = false;

/** The context and master bus, running; undefined with no Web Audio, before a click, or muted. */
export function audio(): { ctx: AudioContext; master: GainNode } | undefined {
  if (!on || paused) return undefined;
  if (!ctx) {
    const Ctx = globalThis.AudioContext;
    if (!Ctx) return undefined;
    ctx = new Ctx();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx.state === "running" ? { ctx, master: master! } : undefined;
}

/**
 * The street NPC audio sub-bus — voices, chatter and horns that belong to the street world.
 * Muted (gain → 0) while the player is in a station or riding the Metro.
 */
export function streetAudio(): { ctx: AudioContext; bus: GainNode } | undefined {
  const a = audio();
  if (!a) return undefined;
  if (!streetGain) {
    streetGain = a.ctx.createGain();
    streetGain.gain.value = _streetMuted ? 0 : 1;
    streetGain.connect(a.master);
  }
  return { ctx: a.ctx, bus: streetGain };
}

/** Mute/unmute the street audio bus with a 150 ms fade (called by playerContext.ts). */
export function setStreetMuted(muted: boolean) {
  _streetMuted = muted;
  if (!streetGain || !ctx) return;
  streetGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.15);
}

export const isStreetMuted = () => _streetMuted;

// ── Reverb / acoustic space (plan §"Space-aware reverb") ─────────────────────
//
// A simple delay-feedback reverb using two DelayNodes: short and long taps.
// The wet level changes with the acoustic zone (open street, Metro concourse,
// under a flyover). Convolution reverb needs an IR file — this is the
// code-only approximation until real IRs are recorded on site.

type AcousticZone = "street" | "concourse" | "flyover";

let reverbDry: GainNode | undefined;
let reverbWet: GainNode | undefined;
let _zone: AcousticZone = "street";

/** Wet gain by zone. */
const ZONE_WET: Record<AcousticZone, number> = { street: 0.0, concourse: 0.18, flyover: 0.12 };

export function setAcousticZone(zone: AcousticZone) {
  if (zone === _zone) return;
  _zone = zone;
  const a = audio();
  if (!a || !reverbWet) return;
  reverbWet.gain.setTargetAtTime(ZONE_WET[zone], a.ctx.currentTime, 0.3);
}

export function acousticAudio(): { ctx: AudioContext; bus: GainNode } | undefined {
  const a = audio();
  if (!a) return undefined;
  if (!reverbDry) {
    // Build a simple comb-filter reverb: two delay-feedback paths mixed wet.
    reverbDry = a.ctx.createGain();
    reverbWet = a.ctx.createGain();
    reverbDry.gain.value = 1.0;
    reverbWet.gain.value = ZONE_WET[_zone];

    // Short delay (60 ms) and long delay (120 ms) with gentle feedback.
    for (const [delayTime, fbGain] of [[0.06, 0.28], [0.12, 0.18]] as [number, number][]) {
      const delay = a.ctx.createDelay(0.5);
      delay.delayTime.value = delayTime;
      const fb = a.ctx.createGain();
      fb.gain.value = fbGain;
      reverbDry.connect(delay);
      delay.connect(fb);
      fb.connect(delay); // feedback loop
      delay.connect(reverbWet);
    }

    reverbDry.connect(a.master);
    reverbWet.connect(a.master);
  }
  return { ctx: a.ctx, bus: reverbDry };
}

/** Where the listener (camera) is, so non-3D sound (the Web Speech voices) can fade with distance. */
export const listenerPos = { x: 0, y: 0, z: 0 };

/** The pause map is open: everything goes quiet until it closes. */
export function setAudioPaused(value: boolean) {
  paused = value;
  if (value && typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  if (!ctx) return;
  if (value) void ctx.suspend();
  else void ctx.resume();
}

/** Settings: Sound. */
export function setSoundOn(value: boolean) {
  on = value;
  if (!value && typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  if (ctx && master) master.gain.setTargetAtTime(value ? 0.35 : 0, ctx.currentTime, 0.05);
}

export function soundOn() {
  return on;
}

/** Sound is on and not paused (for the Web Speech voices, which aren't on the audio graph). */
export function audioActive() {
  return on && !paused;
}

/** Puts the listener at the camera, facing along (fx, fy, fz). */
export function listen(x: number, y: number, z: number, fx: number, fy: number, fz: number) {
  listenerPos.x = x;
  listenerPos.y = y;
  listenerPos.z = z;
  if (!ctx || ctx.state !== "running") return;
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

// Debug: let a test tap the master bus to check the voices actually sound (not just beep).
if (typeof window !== "undefined") (window as unknown as { nagariAudio: () => { ctx: AudioContext; master: GainNode } | undefined }).nagariAudio = () => audio();
