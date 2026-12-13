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
