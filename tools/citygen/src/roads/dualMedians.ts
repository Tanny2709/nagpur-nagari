// Medians of divided roads. OSM maps a divided road as two one-way ways, one per carriageway,
// so the strip between them would otherwise be bare ground. In left-hand traffic the opposite
// carriageway is on the driver's right; where one is found close by, running the other way,
// the gap between the two kerbs becomes a raised median.

import { type Region, regionFromRings } from "../geom/poly.ts";
import type { XY } from "../geo.ts";
import { isRaised, type RoadEdge } from "./network.ts";

const SAMPLE_M = 3;
/** Gaps wider than this are separate roads, not a median. */
export const MAX_MEDIAN_GAP_M = 15;
const MIN_MEDIAN_GAP_M = 0.3;
/** Quads reach this far under each carriageway, so the union has no slivers at the kerbs. */
const OVERLAP_M = 0.3;
const GRID_M = 25;
const DIVIDED_CLASSES = new Set(["trunk", "primary", "secondary", "tertiary"]);

interface Seg {
  e: RoadEdge;
  a: XY;
  b: XY;
}

/** The ground strip between paired one-way carriageways, overlapping both a little. */
export function dualCarriagewayGaps(edges: RoadEdge[]): Region {
  const oneway = edges.filter((e) => e.p.drivable && e.p.lanesBwd === 0 && !isRaised(e) && DIVIDED_CLASSES.has(e.p.highway));
  const grid = new Map<string, Seg[]>();
  const key = (i: number, j: number) => `${i},${j}`;
  for (const e of oneway)
    for (let k = 0; k < e.pts.length - 1; k++) {
      const s = { e, a: e.pts[k], b: e.pts[k + 1] };
      const [i0, i1] = [Math.floor(Math.min(s.a[0], s.b[0]) / GRID_M), Math.floor(Math.max(s.a[0], s.b[0]) / GRID_M)];
      const [j0, j1] = [Math.floor(Math.min(s.a[1], s.b[1]) / GRID_M), Math.floor(Math.max(s.a[1], s.b[1]) / GRID_M)];
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const list = grid.get(key(i, j)) ?? [];
          list.push(s);
          grid.set(key(i, j), list);
        }
    }

  const rings: XY[][] = [];
  for (const A of oneway) {
    const hwA = A.p.width / 2;
    const reach = hwA + MAX_MEDIAN_GAP_M + 10;
    type Hit = { near: XY; far: XY; edge: RoadEdge };
    // One ring per continuous run against the same partner: Clipper's union of thousands of
    // small quads never finished, a few dozen strips take milliseconds.
    let run: Hit[] = [];
    const flush = () => {
      if (run.length >= 2) rings.push([...run.map((h) => h.near), ...run.map((h) => h.far).reverse()]);
      run = [];
    };
    for (const { p, d } of samples(A.pts)) {
      const r: XY = [d[1], -d[0]]; // right of travel
      let best: (Hit & { dist: number }) | undefined;
      const [ci, cj] = [Math.floor(p[0] / GRID_M), Math.floor(p[1] / GRID_M)];
      const span = Math.ceil(reach / GRID_M);
      const seen = new Set<Seg>();
      for (let i = ci - span; i <= ci + span; i++)
        for (let j = cj - span; j <= cj + span; j++)
          for (const s of grid.get(key(i, j)) ?? []) {
            if (s.e === A || seen.has(s)) continue;
            seen.add(s);
            const sd = unit([s.b[0] - s.a[0], s.b[1] - s.a[1]]);
            if (sd[0] * d[0] + sd[1] * d[1] > -0.85) continue; // must run the other way
            const q = closest(p, s.a, s.b);
            const v: XY = [q[0] - p[0], q[1] - p[1]];
            const dist = Math.hypot(v[0], v[1]);
            if (dist > reach || v[0] * r[0] + v[1] * r[1] < 0.9 * dist) continue; // on the right, across
            const gap = dist - hwA - s.e.p.width / 2;
            if (gap < MIN_MEDIAN_GAP_M || gap > MAX_MEDIAN_GAP_M) continue;
            if (best && best.dist <= dist) continue;
            best = {
              dist,
              edge: s.e,
              near: [p[0] + r[0] * (hwA - OVERLAP_M), p[1] + r[1] * (hwA - OVERLAP_M)],
              far: [q[0] - r[0] * (s.e.p.width / 2 - OVERLAP_M), q[1] - r[1] * (s.e.p.width / 2 - OVERLAP_M)],
            };
          }
      if (!best || (run.length && run[run.length - 1].edge !== best.edge)) flush();
      if (best) run.push(best);
    }
    flush();
  }
  return regionFromRings(rings);
}

function* samples(pts: XY[]): Generator<{ p: XY; d: XY }> {
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const d: XY = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n = Math.max(1, Math.round(len / SAMPLE_M));
    const last = k === pts.length - 2;
    for (let i = 0; i < n + (last ? 1 : 0); i++) {
      const t = (i / n) * len;
      yield { p: [a[0] + d[0] * t, a[1] + d[1] * t], d };
    }
  }
}

function unit(v: XY): XY {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

function closest(p: XY, a: XY, b: XY): XY {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return [a[0] + dx * t, a[1] + dy * t];
}
