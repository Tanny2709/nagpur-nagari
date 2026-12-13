// The Metro as transport (Phase 2 P3): buy a ticket with coins at any station and travel to any
// other — ride the line (a glide along the real track, with a skip) or fast-travel straight there.
// Pure helpers here (stations, fares, the ride path); the UI and the glide are in ui/MetroView.
//
// Fares are a stand-in: a base plus so much per kilometre (TODO-VERIFY Nagpur Metro's real bands).

import type { MetroFile } from "../world/metro/track";

export interface Station {
  name: string;
  /** Representative platform position (averaged over the lines that stop here). */
  x: number;
  y: number;
  z: number;
  /** Line name -> that line's platform position, for routing a same-line ride. */
  onLine: Record<string, { x: number; y: number; z: number }>;
  lines: string[];
  /** The platform's heading (radians), for the station's local frame (concourse/platform layout). */
  heading: number;
}

export const FARE_BASE = 10;
export const FARE_PER_KM = 4;

/** One Station per name, wherever a name appears on more than one line (an interchange). */
export function stationsOf(metro: MetroFile | undefined): Station[] {
  const by = new Map<string, Station>();
  for (const s of metro?.stations ?? []) {
    let st = by.get(s.name);
    if (!st) by.set(s.name, (st = { name: s.name, x: 0, y: 0, z: 0, onLine: {}, lines: [], heading: s.heading }));
    st.onLine[s.line] = { x: s.x, y: s.y, z: s.z };
    if (!st.lines.includes(s.line)) st.lines.push(s.line);
  }
  for (const st of by.values()) {
    const ps = Object.values(st.onLine);
    st.x = ps.reduce((a, p) => a + p.x, 0) / ps.length;
    st.y = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    st.z = ps.reduce((a, p) => a + p.z, 0) / ps.length;
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const dist2d = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** The fare from a to b, in coins. */
export function fareFor(a: Station, b: Station): number {
  return Math.max(FARE_BASE, Math.round(FARE_BASE + (dist2d(a, b) / 1000) * FARE_PER_KM));
}

/** A line both stations stop at (for a track-following ride), if any. */
export function sharedLine(a: Station, b: Station): string | undefined {
  return a.lines.find((l) => b.lines.includes(l));
}

/** Nearest point index on a flat [x,y,z,...] track to (x, z). */
function nearestIdx(track: number[], x: number, z: number): number {
  let best = 0,
    bd = Infinity;
  for (let i = 0; i < track.length; i += 3) {
    const d = (track[i] - x) ** 2 + (track[i + 2] - z) ** 2;
    if (d < bd) [bd, best] = [d, i / 3];
  }
  return best;
}

/**
 * The 3D path a ride follows from a to b. If they share a line, the slice of that line's track
 * between them (a real route through the stations in between); otherwise a direct line (we don't
 * model interchanges — the ride just glides there). Points are [x, y, z], y a little above the rail.
 */
export function ridePath(metro: MetroFile | undefined, a: Station, b: Station): [number, number, number][] {
  const line = sharedLine(a, b);
  const track = line && metro?.lines.find((l) => l.name === line)?.tracks[0];
  if (track && track.length >= 6) {
    const pa = a.onLine[line!];
    const pb = b.onLine[line!];
    let i = nearestIdx(track, pa.x, pa.z);
    let j = nearestIdx(track, pb.x, pb.z);
    const step = i <= j ? 3 : -3;
    const out: [number, number, number][] = [];
    for (let k = i; step > 0 ? k <= j : k >= j; k += step / 3) {
      const o = k * 3;
      out.push([track[o], track[o + 1] + 2.4, track[o + 2]]);
    }
    if (out.length >= 2) return out;
  }
  return [
    [a.x, a.y + 2.4, a.z],
    [b.x, b.y + 2.4, b.z],
  ];
}

/** Total ground length of a path (m). */
export function pathLength(path: [number, number, number][]): number {
  let L = 0;
  for (let i = 1; i < path.length; i++) L += Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]);
  return L;
}

/** Cumulative along-distance at each path point. */
export function pathCum(path: [number, number, number][]): number[] {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]));
  return cum;
}

/** The point on a path at along-distance s (x, y, z). */
export function pointAt(path: [number, number, number][], cum: number[], s: number): [number, number, number] {
  if (s <= 0) return path[0];
  if (s >= cum[cum.length - 1]) return path[path.length - 1];
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const seg = cum[i] - cum[i - 1] || 1;
  const u = (s - cum[i - 1]) / seg;
  return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * u, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * u, path[i - 1][2] + (path[i][2] - path[i - 1][2]) * u];
}

/**
 * The stations the ride passes through, as along-distances on the path (so the train can stop at
 * each). Every station on the shared line whose nearest point on the path is well inside it, in
 * order, plus the destination at the end.
 */
export function rideStops(all: Station[], a: Station, b: Station, path: [number, number, number][]): { along: number; name: string }[] {
  const cum = pathCum(path);
  const total = cum[cum.length - 1];
  const line = sharedLine(a, b);
  const out: { along: number; name: string }[] = [];
  if (line) {
    for (const s of all) {
      if (s.name === a.name || s.name === b.name || !s.lines.includes(line)) continue;
      // Nearest along-distance of this station to the path.
      let best = Infinity, bestS = 0;
      for (let i = 0; i < path.length; i++) {
        const d = (path[i][0] - s.x) ** 2 + (path[i][2] - s.z) ** 2;
        if (d < best) [best, bestS] = [d, cum[i]];
      }
      // Only if it's genuinely on the way (near the track and not at the very ends).
      if (Math.sqrt(best) < 40 && bestS > total * 0.04 && bestS < total * 0.96) out.push({ along: bestS, name: s.name });
    }
    out.sort((p, q) => p.along - q.along);
  }
  out.push({ along: total, name: b.name });
  return out;
}
