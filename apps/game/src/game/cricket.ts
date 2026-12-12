// Gully cricket's rules, pure so they can be tested: deliveries, where the ball is, and what a
// swing makes of it. Two overs or three wickets; street rules: the ball that reaches the end of
// the lane is four, over everyone's heads is six, caught is out, and a big hit into someone's
// house is out too (and the batter fetches it).
//
// Lengths are along the pitch from the batter (m); x is across it, + to the batter's right.

export const PITCH_M = 18;
export const BALLS = 12;
export const WICKETS = 3;
const G = 9.8;
const RELEASE_Y = 2.0;
const BOUNCE_KEEP = 0.55;

export interface Delivery {
  /** m/s along the pitch. */
  speed: number;
  /** Where it pitches, m in front of the batter. */
  length: number;
  /** Across: -0.3 outside off, 0 at the stumps, 0.3 down leg. */
  line: number;
  /** Seconds from release to reaching the batter. */
  time: number;
}

export function delivery(rand: () => number): Delivery {
  const speed = 13 + rand() * 7;
  const length = 2.5 + rand() * 5;
  const line = [-0.3, -0.15, 0, 0, 0.15, 0.3][Math.floor(rand() * 6)];
  return { speed, length, line, time: PITCH_M / speed };
}

/** The ball t seconds after release: distance along the pitch from the batter, height, across. */
export function ballAt(d: Delivery, t: number): { along: number; y: number; x: number } {
  const tb = (PITCH_M - d.length) / d.speed;
  const vy0 = (0.5 * G * tb * tb - RELEASE_Y) / tb;
  let y: number;
  if (t < tb) y = RELEASE_Y + vy0 * t - 0.5 * G * t * t;
  else {
    const vy1 = -BOUNCE_KEEP * (vy0 - G * tb);
    const u = t - tb;
    y = Math.max(0.035, vy1 * u - 0.5 * G * u * u);
  }
  return { along: PITCH_M - d.speed * t, y: Math.max(0.035, y), x: d.line * Math.min(1, t / d.time) };
}

export type Outcome =
  | { kind: "runs"; runs: number; angle: number; distance: number; lofted: boolean; text: string }
  | { kind: "out"; how: "bowled" | "caught" | "house"; angle: number; distance: number; lofted: boolean; text: string }
  | { kind: "dot"; text: string };

/** Fielders: angle from straight (radians, + to the batter's right) and distance (m). */
export const FIELDERS = [
  { angle: 0.15, distance: 14 },
  { angle: -0.7, distance: 17 },
  { angle: 0.75, distance: 20 },
];

/**
 * A swing at `swingT` seconds after release (undefined: no swing), aimed `aim` (-1 left .. 1
 * right), lofted or along the ground. `rand` for the street's luck.
 */
export function play(d: Delivery, swingT: number | undefined, aim: number, lofted: boolean, rand: () => number): Outcome {
  const atBat = ballAt(d, d.time);
  const onStumps = Math.abs(d.line) < 0.1 && atBat.y < 0.75;
  const err = swingT === undefined ? Infinity : swingT - d.time;
  if (Math.abs(err) > 0.14)
    return onStumps ? { kind: "out", how: "bowled", angle: 0, distance: 0, lofted: false, text: "Bowled!" } : { kind: "dot", text: swingT === undefined ? "Left alone" : "Missed" };
  const power = Math.abs(err) < 0.06 ? 1 : 0.55;
  // Early swings go to the leg side (the batter's right is +), late ones to the off.
  const angle = Math.max(-1.2, Math.min(1.2, aim * 0.95 - err * 4));
  if (lofted) {
    const v = 26 * power;
    const carry = (v * v * Math.sin(2 * 0.6)) / G;
    const land = { x: Math.sin(angle) * carry, z: Math.cos(angle) * carry };
    const catcher = FIELDERS.find((f) => Math.hypot(Math.sin(f.angle) * f.distance - land.x, Math.cos(f.angle) * f.distance - land.z) < 4.5);
    if (catcher) return { kind: "out", how: "caught", angle, distance: carry, lofted, text: "Caught!" };
    if (carry >= 45) {
      if (Math.abs(angle) > 0.6 && rand() < 0.4) return { kind: "out", how: "house", angle, distance: carry, lofted, text: "Into a house: out! (Go and get it.)" };
      return { kind: "runs", runs: 6, angle, distance: carry, lofted, text: "SIX!" };
    }
    return { kind: "runs", runs: runsFor(carry + 6), angle, distance: carry + 6, lofted, text: "" };
  }
  // Along the ground: rolls to a stop, unless a fielder is in the way.
  const roll = (22 * power) ** 2 / (2 * 6);
  let distance = roll;
  for (const f of FIELDERS) {
    const off = Math.abs(Math.sin(angle - f.angle) * f.distance);
    if (off < 2.5 && f.distance < roll) distance = Math.min(distance, f.distance);
  }
  return { kind: "runs", runs: runsFor(distance), angle, distance, lofted, text: "" };
}

/** Runs for a ball that went `m` metres: one, two, or four at the end of the lane (30 m). */
export function runsFor(m: number) {
  return m < 10 ? 0 : m < 20 ? 1 : m < 30 ? 2 : 4;
}

export function describe(o: Outcome) {
  if (o.text) return o.text;
  if (o.kind !== "runs") return "";
  return o.runs === 0 ? "Stopped" : o.runs === 4 ? "FOUR!" : `${o.runs} run${o.runs > 1 ? "s" : ""}`;
}
