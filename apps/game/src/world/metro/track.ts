// Metro tracks and the timetable (pure; drawn by Metro.tsx). citygen's metro.json gives each
// line's tracks as points every ~10 m with rail-top heights, and its stations.
//
// Trains run at real speed in real seconds. The timetable is set in "service seconds": real
// seconds since game midnight, which is hour × 60 because a game hour passes each real minute.
// So where the trains are follows from the game clock alone, the same each time.
//
// TODO-VERIFY (plan TODO-VERIFY 3): Nagpur Metro's real headway, service hours, line speed and
// dwell times. These are stand-ins, with trains more often than the real ones so they're seen.

export interface MetroFile {
  lines: { name: string; colour: string; tracks: number[][] }[];
  stations: { name: string; line: string; x: number; y: number; z: number; heading: number }[];
}

/** A train leaves each end this often (real seconds). */
export const HEADWAY_S = 120;
/**
 * Trains leave between these game hours. A run takes about ten game hours (ten real minutes), so
 * the evening's last trains are still out in the small hours: night means fewer trains, not none.
 */
export const FIRST_HOUR = 6;
export const LAST_HOUR = 22;
export const LINE_SPEED = 22; // m/s, about 80 km/h
export const ACCEL = 1.0;
export const BRAKE = 1.0;
export const DWELL_S = 25;
/** Three coaches, each this long with the gap to the next. */
export const COACHES = 3;
export const COACH_M = 22;
export const COACH_GAP_M = 0.8;
export const DAY_S = 24 * 60;

/** A track as a polyline with arc lengths, in the direction trains run on it. */
export class Track {
  readonly n: number;
  readonly s: Float64Array;
  readonly length: number;
  constructor(readonly pts: Float64Array) {
    this.n = pts.length / 3;
    this.s = new Float64Array(this.n);
    for (let i = 1; i < this.n; i++) this.s[i] = this.s[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2], pts[i * 3 + 2] - pts[i * 3 - 1]);
    this.length = this.s[this.n - 1];
  }

  /** Position and heading (atan2(dx, dz)) and pitch (+ nose up) at arc length s. */
  at(s: number, out = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }) {
    const c = Math.max(0, Math.min(this.length, s));
    let lo = 0,
      hi = this.n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.s[mid] <= c) lo = mid;
      else hi = mid;
    }
    const p = this.pts,
      f = (c - this.s[lo]) / Math.max(1e-6, this.s[hi] - this.s[lo]);
    const dx = p[hi * 3] - p[lo * 3],
      dy = p[hi * 3 + 1] - p[lo * 3 + 1],
      dz = p[hi * 3 + 2] - p[lo * 3 + 2];
    out.x = p[lo * 3] + dx * f;
    out.y = p[lo * 3 + 1] + dy * f;
    out.z = p[lo * 3 + 2] + dz * f;
    out.heading = Math.atan2(dx, dz);
    out.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    return out;
  }

  /** Arc length of the point nearest (x, z), and how far it is. */
  nearest(x: number, z: number) {
    let best = { s: 0, d: Infinity };
    for (let i = 0; i < this.n; i++) {
      const d = Math.hypot(this.pts[i * 3] - x, this.pts[i * 3 + 2] - z);
      if (d < best.d) best = { s: this.s[i], d };
    }
    return best;
  }
}

/**
 * Turns a line's tracks into running tracks. Trains keep left, as on Indian railways, so on
 * each track they run the way that has the line's other track on their right.
 */
export function runningTracks(tracks: number[][]): Track[] {
  return tracks.map((t, i) => {
    const pts = Float64Array.from(t);
    const n = pts.length / 3;
    const m = Math.floor(n / 2);
    // The nearest point of any other track of the line, from this track's middle.
    let other: [number, number] | undefined;
    let best = 25;
    tracks.forEach((u, j) => {
      if (j === i) return;
      for (let k = 0; k < u.length; k += 3) {
        const d = Math.hypot(u[k] - pts[m * 3], u[k + 2] - pts[m * 3 + 2]);
        if (d < best) [best, other] = [d, [u[k], u[k + 2]]];
      }
    });
    if (other) {
      const a = Math.max(0, m - 1),
        b = Math.min(n - 1, m + 1);
      const fx = pts[b * 3] - pts[a * 3],
        fz = pts[b * 3 + 2] - pts[a * 3 + 2];
      // Right of a heading's forward (fx, fz) is (-fz, fx).
      const right = (other[0] - pts[m * 3]) * -fz + (other[1] - pts[m * 3 + 2]) * fx;
      if (right < 0) return new Track(reverse(pts));
    }
    return new Track(pts);
  });
}

function reverse(pts: Float64Array) {
  const out = new Float64Array(pts.length);
  const n = pts.length / 3;
  for (let i = 0; i < n; i++) out.set(pts.subarray((n - 1 - i) * 3, (n - i) * 3), i * 3);
  return out;
}

/**
 * A train's run along a track: arc length against time from leaving the start, stopping at
 * each station (arc lengths, in order), sampled each second.
 */
export class Run {
  readonly samples: Float32Array;
  readonly duration: number;
  constructor(length: number, stops: number[]) {
    const out: number[] = [0];
    let s = 0,
      v = 0,
      t = 0,
      dwell = 0;
    const next = [...stops].sort((a, b) => a - b).filter((x) => x > 1 && x < length - 1);
    const dt = 0.05;
    let nextSample = 1;
    while (s < length && t < 3 * 3600) {
      if (dwell > 0) dwell -= dt;
      else {
        const stop = next[0] ?? Infinity;
        const brakeAt = stop - (v * v) / (2 * BRAKE);
        if (s >= brakeAt - 0.01 && stop < Infinity) v = Math.max(0.3, v - BRAKE * dt);
        else v = Math.min(LINE_SPEED, v + ACCEL * dt);
        s += v * dt;
        if (stop < Infinity && s >= stop) {
          s = stop;
          v = 0;
          dwell = DWELL_S;
          next.shift();
        }
      }
      t += dt;
      if (t >= nextSample) {
        out.push(Math.min(s, length));
        nextSample += 1;
      }
    }
    out.push(length); // the last second, arriving at the end
    this.samples = Float32Array.from(out);
    this.duration = out.length - 1;
  }

  /** Arc length at `t` seconds into the run. */
  at(t: number) {
    const c = Math.max(0, Math.min(this.duration, t));
    const i = Math.min(this.duration - 1, Math.floor(c));
    return this.samples[i] + (this.samples[i + 1] - this.samples[i]) * (c - i);
  }
}

/** Seconds into their runs of the trains out now, at `serviceS` seconds after game midnight. */
export function trainsOut(serviceS: number, duration: number, offset = 0) {
  const out: number[] = [];
  for (let dep = FIRST_HOUR * 60 + offset; dep < LAST_HOUR * 60; dep += HEADWAY_S) {
    const tau = (((serviceS - dep) % DAY_S) + DAY_S) % DAY_S;
    if (tau < duration) out.push(tau);
  }
  return out;
}
