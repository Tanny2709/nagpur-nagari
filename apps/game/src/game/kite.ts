// Kite flying's rules, pure so they can be tested. The kite sits on the wind window: an angle
// across the wind (az, radians, + to the flyer's right), a height angle (el) and the length of
// line out. Pulling (khinch) climbs and reels in a little; letting go (dheel) pays out line and
// the kite sinks. Rival kites wander the same sky; when the lines cross, a pech: pull hard and
// your manja saws through theirs, or theirs through yours.

export const MIN_EL = 0.14;
export const MAX_EL = 1.25;
export const MIN_LINE = 25;
export const MAX_LINE = 110;
export const ROUND_S = 120;

export interface Kite {
  az: number;
  el: number;
  line: number;
}

export const newKite = (): Kite => ({ az: 0, el: 0.5, line: 35 });

/** Moves the kite for dt seconds: pull (hold), steer -1..1. Returns false if it came down. */
export function stepKite(k: Kite, pull: boolean, steer: number, dt: number): boolean {
  if (pull) {
    k.el += (MAX_EL - k.el) * 0.7 * dt;
    k.line = Math.max(MIN_LINE, k.line - 3 * dt);
  } else {
    k.el += (0.3 - k.el) * 0.22 * dt;
    k.line = Math.min(MAX_LINE, k.line + 6 * dt);
  }
  k.az = Math.max(-1.1, Math.min(1.1, k.az + steer * dt * (pull ? 1.1 : 0.55)));
  // Out at the edge of the window the kite sinks.
  k.el -= Math.max(0, Math.abs(k.az) - 0.8) * 0.4 * dt;
  return k.el > MIN_EL;
}

/** The kite in metres from the flyer: x across (right), y up, z downwind. */
export function kiteOffset(k: Kite) {
  const h = k.line * Math.cos(k.el);
  return { x: h * Math.sin(k.az), y: k.line * Math.sin(k.el), z: h * Math.cos(k.az) };
}

export interface Pech {
  /** -1: your line is cut; 1: theirs is. */
  balance: number;
  /** How hard the rival pulls, 0..1. */
  strength: number;
}

/** A pech for dt seconds. Pulling saws faster but a longer line out (more manja to work) helps too. */
export function stepPech(p: Pech, pull: boolean, line: number, dt: number, rand: () => number): "cut" | "lost" | undefined {
  const mine = (pull ? 0.75 : 0.15) + 0.25 * ((line - MIN_LINE) / (MAX_LINE - MIN_LINE));
  const theirs = 0.35 + 0.5 * p.strength + 0.3 * (rand() - 0.5);
  p.balance += (mine - theirs) * dt * 0.9;
  return p.balance >= 1 ? "cut" : p.balance <= -1 ? "lost" : undefined;
}

/** Distance from point p to the segment a-b (3D). */
export function segDist(p: number[], a: number[], b: number[]) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const L = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = L ? Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L)) : 0;
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
}
