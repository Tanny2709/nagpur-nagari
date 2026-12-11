// Nagpur Metro from OSM: the elevated tracks (railway=subway, bridge=yes) chained into
// continuous runs per line, with heights, and the stations on them. The game draws the viaduct,
// piers, stations and trains from this (apps/game/src/world/metro/).
//
// OSM has no deck heights. TODO-VERIFY (plan TODO-VERIFY 3): rail top RAIL_ABOVE_GROUND_M over
// the ground (smoothed along the line), and where two lines cross, the one OSM puts on the higher
// `layer` lifted CROSSING_LIFT_M more, eased in over CROSSING_RAMP_M either side.

import type { OverpassResult } from "./fetch.ts";
import type { Projection, XY } from "./geo.ts";
import type { Terrain } from "./terrain.ts";

export const RAIL_ABOVE_GROUND_M = 12;
export const CROSSING_LIFT_M = 8;
export const CROSSING_RAMP_M = 500;
/** Track points every this many metres. */
const STEP_M = 10;
/** Ground heights are averaged over this much track either side, so the deck runs smooth. */
const SMOOTH_M = 120;

export interface MetroFile {
  /** Per line: its colour and tracks, each [x, y, z, x, y, z, ...] in game coordinates (z = -north, y = rail top). */
  lines: { name: string; colour: string; tracks: number[][] }[];
  /** Station centres on the track, facing along it (heading: atan2(dx, dz) of the track). */
  stations: { name: string; line: string; x: number; y: number; z: number; heading: number }[];
}

interface Chain {
  line: string;
  pts: XY[];
  layer: number[];
}

/** Line colours, from the name OSM gives the line (the operator's own colour names). */
export function lineColour(name: string) {
  if (/orange/i.test(name)) return "#f07f1b";
  if (/aqua/i.test(name)) return "#1fb3c4";
  return "#9a9a9a";
}

export function buildMetro(osm: OverpassResult, proj: Projection, terrain: Terrain, rect: { minX: number; maxX: number; minY: number; maxY: number }): MetroFile {
  const nodes = new Map<number, XY>();
  for (const e of osm.elements) if (e.type === "node" && e.lat !== undefined) nodes.set(e.id, proj.toLocal(e.lat, e.lon!));

  // Running lines only: not crossovers or depot sidings.
  const ways = osm.elements.filter((e) => e.type === "way" && e.tags?.railway === "subway" && e.tags.name && !e.tags.service && (e.nodes?.length ?? 0) >= 2);
  const chains: Chain[] = [];
  const byLine = new Map<string, typeof ways>();
  for (const w of ways) byLine.set(w.tags!.name, [...(byLine.get(w.tags!.name) ?? []), w]);
  for (const [line, list] of byLine) {
    // Join ways end to end where exactly two meet.
    const ends = new Map<number, number[]>();
    list.forEach((w, i) => {
      for (const n of [w.nodes![0], w.nodes!.at(-1)!]) ends.set(n, [...(ends.get(n) ?? []), i]);
    });
    const used = new Set<number>();
    for (let start = 0; start < list.length; start++) {
      if (used.has(start)) continue;
      used.add(start);
      let ids = [...list[start].nodes!];
      let layers = ids.map(() => Number(list[start].tags!.layer ?? 0));
      const grow = (atEnd: boolean) => {
        for (;;) {
          const n = atEnd ? ids.at(-1)! : ids[0];
          const next = (ends.get(n) ?? []).filter((i) => !used.has(i));
          if ((ends.get(n) ?? []).length !== 2 || next.length !== 1) return;
          const w = list[next[0]];
          used.add(next[0]);
          let more = [...w.nodes!];
          if ((atEnd && more[0] !== n) || (!atEnd && more.at(-1) !== n)) more = more.reverse();
          const l = more.map(() => Number(w.tags!.layer ?? 0));
          if (atEnd)
            [ids, layers] = [
              [...ids, ...more.slice(1)],
              [...layers, ...l.slice(1)],
            ];
          else
            [ids, layers] = [
              [...more.slice(0, -1), ...ids],
              [...l.slice(0, -1), ...layers],
            ];
        }
      };
      grow(true);
      grow(false);
      const pts: XY[] = [];
      const lay: number[] = [];
      ids.forEach((id, k) => {
        const p = nodes.get(id);
        if (p) [pts[pts.length], lay[lay.length]] = [p, layers[k]];
      });
      if (pts.length >= 2) chains.push({ line, pts, layer: lay });
    }
  }

  // Resample, clip to the area, and give each point a height.
  const inside = ([x, y]: XY) => x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY;
  const runs: Chain[] = [];
  for (const c of chains) {
    const res = resample(c, STEP_M);
    let run: Chain | undefined;
    res.pts.forEach((p, k) => {
      if (!inside(p)) {
        run = undefined;
        return;
      }
      if (!run) runs.push((run = { line: c.line, pts: [], layer: [] }));
      run.pts.push(p);
      run.layer.push(res.layer[k]);
    });
  }
  const tracks = runs.filter((r) => r.pts.length >= 3);
  const base = tracks.map((r) => smoothGround(r.pts, terrain));
  const heights = base.map((h) => h.slice());

  // Where tracks of two lines cross, lift the one on the higher layer (several crossings don't stack).
  tracks.forEach((a, ia) => {
    for (const b of tracks) {
      if (a.line === b.line) continue;
      for (let i = 0; i + 1 < a.pts.length; i++)
        for (let j = 0; j + 1 < b.pts.length; j++) {
          if (a.layer[i] <= b.layer[j] || !segmentsCross(a.pts[i], a.pts[i + 1], b.pts[j], b.pts[j + 1])) continue;
          const at = a.pts[i];
          a.pts.forEach((p, k) => {
            const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
            if (d < CROSSING_RAMP_M) heights[ia][k] = Math.max(heights[ia][k], base[ia][k] + CROSSING_LIFT_M * 0.5 * (1 + Math.cos((Math.PI * d) / CROSSING_RAMP_M)));
          });
        }
    }
  });

  const lines = [...new Set(tracks.map((t) => t.line))].sort().map((name) => ({
    name,
    colour: lineColour(name),
    tracks: tracks.flatMap((t, i) => (t.line === name ? [t.pts.flatMap(([x, y], k) => [round(x), round(heights[i][k]), round(-y)])] : [])),
  }));

  // Stations: on the nearest track; centred between the two tracks of their line where both pass.
  // Where OSM has a stop position on a line ("Sitabuldi (Aqua Line)"), that places the station on
  // that line; otherwise the station node does. An interchange gets a station on each line.
  const stations: MetroFile["stations"] = [];
  const seen = new Set<string>();
  const metroStops = osm.elements.filter((e) => e.type === "node" && e.lat !== undefined && e.tags?.public_transport === "stop_position" && /\((.+ line)\)/i.test(e.tags.name ?? ""));
  const metroStations = osm.elements.filter((e) => e.type === "node" && e.lat !== undefined && e.tags?.railway === "station" && e.tags.station === "subway");
  for (const e of [...metroStops, ...metroStations]) {
    const t = e.tags!;
    const name = (t["name:en"] ?? t.name ?? "").replace(/\s*\(.*\)\s*$/, "");
    const onLine = /\((.+ line)\)/i.exec(t.name ?? "")?.[1];
    const p = proj.toLocal(e.lat!, e.lon!);
    if (!inside(p)) continue;
    const near = tracks
      .map((tr, i) => ({ i, ...nearestOn(tr.pts, p) }))
      .filter((n) => n.d < 60 && (!onLine || tracks[n.i].line.toLowerCase().includes(onLine.toLowerCase())))
      .sort((a, b) => a.d - b.d);
    if (!near.length) continue;
    const first = near[0];
    const line = tracks[first.i].line;
    if (seen.has(`${name}|${line}`) || (!onLine && [...seen].some((k) => k.startsWith(`${name}|`)))) continue;
    seen.add(`${name}|${line}`);
    const same = near.filter((n) => tracks[n.i].line === line).slice(0, 2);
    const x = same.reduce((s, n) => s + n.at[0], 0) / same.length;
    const y = same.reduce((s, n) => s + n.at[1], 0) / same.length;
    const h = same.reduce((s, n) => s + heights[n.i][n.k], 0) / same.length;
    const pts = tracks[first.i].pts;
    const a = pts[Math.max(0, first.k - 1)],
      b = pts[Math.min(pts.length - 1, first.k + 1)];
    stations.push({ name, line, x: round(x), y: round(h), z: round(-y), heading: round(Math.atan2(b[0] - a[0], -(b[1] - a[1])), 1000) });
  }
  return { lines, stations };
}

const round = (v: number, f = 100) => Math.round(v * f) / f;

function resample(c: Chain, step: number): Chain {
  const pts: XY[] = [c.pts[0]];
  const layer = [c.layer[0]];
  let carry = 0;
  for (let i = 0; i + 1 < c.pts.length; i++) {
    const [a, b] = [c.pts[i], c.pts[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let s = step - carry;
    for (; s <= len; s += step) {
      const f = s / len;
      pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      layer.push(Math.max(c.layer[i], c.layer[i + 1]));
    }
    carry = len - (s - step);
  }
  const last = c.pts.at(-1)!;
  if (Math.hypot(last[0] - pts.at(-1)![0], last[1] - pts.at(-1)![1]) > 1) [pts[pts.length], layer[layer.length]] = [last, c.layer.at(-1)!];
  return { line: c.line, pts, layer };
}

/** Rail-top height along a run: the ground averaged over SMOOTH_M either side, plus the deck. */
function smoothGround(pts: XY[], terrain: Terrain) {
  const g = pts.map(([x, y]) => terrain.groundAt(x, y));
  const w = Math.round(SMOOTH_M / STEP_M);
  return g.map((_, k) => {
    let s = 0,
      n = 0;
    for (let j = Math.max(0, k - w); j <= Math.min(g.length - 1, k + w); j++) [s, n] = [s + g[j], n + 1];
    return s / n + RAIL_ABOVE_GROUND_M;
  });
}

export function segmentsCross(a: XY, b: XY, c: XY, d: XY) {
  const o = (p: XY, q: XY, r: XY) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

function nearestOn(pts: XY[], p: XY) {
  let best = { d: Infinity, k: 0, at: pts[0] as XY };
  pts.forEach((q, k) => {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < best.d) best = { d, k, at: q };
  });
  return best;
}
