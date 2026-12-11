// Road surfaces: ground carriageways (merged, so junctions never overlap), footpaths with
// kerbs, raised medians, and flyover decks with parapets and pillars.

import { dualCarriagewayGaps } from "./dualMedians.ts";
import type { XY } from "../geo.ts";
import {
  bufferLines,
  clipToRect,
  difference,
  intersect,
  offsetPolyline,
  pointAt,
  regionFromRings,
  type Region,
  slicePolyline,
  toPolygons,
  triangulate,
  union,
} from "../geom/poly.ts";
import { type MaterialName, type MeshBuilder, type TileSink, toGame } from "../mesh.ts";
import type { Terrain } from "../terrain.ts";
import { cumulative, isRaised, type RoadEdge, type RoadNetwork, setbacks } from "./network.ts";

/** Kerb corner radius at junctions, metres. */
export const KERB_RADIUS_M = 4;
/**
 * Furthest a kerb fillet reaches along a road from the corner. At sharp corners the radius
 * shrinks to keep within it: a full 4 m arc at 30 degrees would run 15 m out along a road
 * assumed straight, and on a curved road stick out as a thin spike.
 */
const FILLET_REACH_M = 6;
/** Fillets overlap the roads by this much so the union has no cracks. */
const FILLET_OVERLAP_M = 0.1;
export const FOOTPATH_HEIGHT_M = 0.15;
export const MEDIAN_HEIGHT_M = 0.25;
const DECK_THICKNESS_M = 1.2;
const PARAPET_HEIGHT_M = 0.9;
const PARAPET_WIDTH_M = 0.3;
const PILLAR_SPACING_M = 28;
const PILLAR_SIZE_M = 1.6;

export interface GroundRegions {
  carriageway: Region;
  footpath: Region;
  median: Region;
  /** Everything paved, including the footprint of raised roads: the ground is flattened here. */
  paved: Region;
}

export function groundRegions(net: RoadNetwork): GroundRegions {
  const ground = net.edges.filter((e) => !isRaised(e));
  const drivable = ground.filter((e) => e.p.drivable);

  // Carriageway: each road buffered to its width, merged, concave corners rounded.
  const byWidth = new Map<number, XY[][]>();
  for (const e of drivable) {
    const hw = Math.round(e.p.width * 50) / 100; // group by half-width to the centimetre
    if (!byWidth.has(hw)) byWidth.set(hw, []);
    byWidth.get(hw)!.push(e.pts);
  }
  const buffers = [...byWidth].map(([hw, lines]) => bufferLines(lines, hw));
  // Junction corners rounded to the kerb radius.
  const carriageway = union(...buffers, junctionPatches(net, drivable));

  // Footpaths: a strip on each side of the road (one-sided where tagged), plus separate footways.
  const strips: Region[] = [];
  for (const e of drivable) {
    for (const [side, w] of [[1, e.p.footLeft], [-1, e.p.footRight]] as const) {
      if (w <= 0) continue;
      const inner = offsetPolyline(e.pts, side * (e.p.width / 2 - 0.2));
      const outer = offsetPolyline(e.pts, side * (e.p.width / 2 + w));
      strips.push(stripRegion(inner, outer));
    }
  }
  const footways = ground.filter((e) => !e.p.drivable);
  const walk = new Map<number, XY[][]>();
  for (const e of footways) {
    const hw = Math.round(e.p.width * 50) / 100;
    if (!walk.has(hw)) walk.set(hw, []);
    walk.get(hw)!.push(e.pts);
  }
  for (const [hw, lines] of walk) strips.push(bufferLines(lines, hw));
  const footpath = difference(union(...strips), carriageway);

  // Medians stop short of junctions so traffic can cross and turn.
  const medianLines: { hw: number; pts: XY[] }[] = [];
  for (const e of drivable) {
    if (e.p.median <= 0) continue;
    const [a, b] = setbacks(net, e);
    const pts = slicePolyline(e.pts, a + 3, e.length - b - 3);
    if (pts.length >= 2) medianLines.push({ hw: e.p.median / 2, pts });
  }
  // Divided roads mapped as two one-way ways: the strip between the carriageways.
  const dual = difference(dualCarriagewayGaps(drivable), union(carriageway, footpath));
  const median = union(intersect(union(...medianLines.map((m) => bufferLines([m.pts], m.hw, "butt"))), carriageway), dual);

  // Ground under flyovers and their ramps is flattened too.
  const raised = union(...net.edges.filter((e) => isRaised(e) && e.p.drivable).map((e) => bufferLines([e.pts], e.p.width / 2 + 1)));

  return { carriageway, footpath, median, paved: union(carriageway, footpath, raised, dual) };
}

/**
 * Kerb corners: at each junction, between each pair of neighbouring roads, the corner between
 * their kerb lines is filled with an arc tangent to both (a fillet).
 * Exact geometry rather than a morphological closing (grow then shrink the whole network):
 * cheaper, and it can't fill the gaps between roads that run close together.
 */
export function junctionPatches(net: RoadNetwork, drivable: RoadEdge[]): Region {
  const ids = new Set(drivable.map((e) => e.id));
  const rings: XY[][] = [];
  for (const [nodeId, n] of net.nodes) {
    const here = [...new Set(n.edges)].map((i) => net.edges[i]).filter((e) => ids.has(e.id) && e.from !== e.to);
    if (here.length < 3) continue;
    const arms = here
      .map((e) => {
        const d = Math.min(10, e.length / 2);
        const { p } = pointAt(e.pts, e.from === nodeId ? d : e.length - d);
        const u = unit([p[0] - n.p[0], p[1] - n.p[1]]);
        const out = e.from === nodeId ? e.pts : [...e.pts].reverse();
        return { u, hw: e.p.width / 2, len: e.length, pts: out, angle: Math.atan2(u[1], u[0]) };
      })
      .sort((x, y) => x.angle - y.angle);
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      const b = arms[(i + 1) % arms.length];
      let theta = b.angle - a.angle;
      if (theta <= 0) theta += 2 * Math.PI;
      const fillet = kerbFillet(a, b, theta);
      if (fillet) rings.push(fillet);
    }
  }
  return regionFromRings(rings);
}

/** A road leaving a junction: `pts` run outward from the junction; `u` its general direction. */
export type Arm = { u: XY; hw: number; len: number; pts: XY[] };

/**
 * Fillet between arm a and the next arm b counter-clockwise, `theta` radians apart, built on the
 * real kerb lines (the centrelines offset by half their width), so its sides lie exactly on the
 * kerbs even where a road curves: no hairline wedges where the two disagree.
 */
export function kerbFillet(a: Arm, b: Arm, theta: number): XY[] | undefined {
  // Only real corners: not nearly straight-on continuations, not sliver-thin wedges.
  if (theta < (20 * Math.PI) / 180 || theta > (160 * Math.PI) / 180) return undefined;
  const radius = Math.min(KERB_RADIUS_M, FILLET_REACH_M * Math.tan(theta / 2));
  // Centrelines near the junction, run back a little past it so kerbs always meet.
  const near = (arm: Arm) => {
    const pts = slicePolyline(arm.pts, 0, Math.min(arm.len * 0.8, FILLET_REACH_M + 20));
    if (pts.length < 2) return undefined;
    const d = unit([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]]);
    const back = arm.hw + KERB_RADIUS_M + 2;
    return [[pts[0][0] - d[0] * back, pts[0][1] - d[1] * back] as XY, ...pts];
  };
  const ca = near(a), cb = near(b);
  if (!ca || !cb) return undefined;
  // a's kerb on its left (towards b) and b's kerb on its right (towards a).
  const kerbA = offsetPolyline(ca, a.hw), kerbB = offsetPolyline(cb, -b.hw);
  const corner = crossing(kerbA, kerbB);
  const c = crossing(offsetPolyline(ca, a.hw + radius), offsetPolyline(cb, -(b.hw + radius)))?.p;
  if (!corner || !c) return undefined;
  const ta = nearestOn(kerbA, c), tb = nearestOn(kerbB, c);
  // Tangent points past the corner, on the kerbs at the radius, and not too far out.
  if (ta.s <= corner.sA || tb.s <= corner.sB) return undefined;
  if (Math.abs(Math.hypot(ta.p[0] - c[0], ta.p[1] - c[1]) - radius) > 0.05) return undefined;
  if (Math.abs(Math.hypot(tb.p[0] - c[0], tb.p[1] - c[1]) - radius) > 0.05) return undefined;
  if (ta.s - corner.sA > FILLET_REACH_M + 1 || tb.s - corner.sB > FILLET_REACH_M + 1) return undefined;
  // Corner, out along a's kerb to ta, round the arc to tb, back along b's kerb.
  const a0 = Math.atan2(ta.p[1] - c[1], ta.p[0] - c[0]);
  let sweep = Math.atan2(tb.p[1] - c[1], tb.p[0] - c[0]) - a0;
  if (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (sweep < -Math.PI) sweep += 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 16)));
  const arc: XY[] = [];
  for (let k = 1; k < steps; k++) {
    const ang = a0 + (sweep * k) / steps;
    arc.push([c[0] + Math.cos(ang) * radius, c[1] + Math.sin(ang) * radius]);
  }
  // The sides run FILLET_OVERLAP_M inside the roads rather than along their edges: the road
  // buffers' round joins and these mitred kerbs differ by millimetres, which would leave
  // hairline cracks between fillet and road.
  const inA = offsetPolyline(ca, a.hw - FILLET_OVERLAP_M), inB = offsetPolyline(cb, -(b.hw - FILLET_OVERLAP_M));
  const inCorner = crossing(inA, inB);
  if (!inCorner) return undefined;
  const taIn = nearestOn(inA, ta.p), tbIn = nearestOn(inB, tb.p);
  return [inCorner.p, ...between(inA, inCorner.sA, taIn.s), taIn.p, ta.p, ...arc, tb.p, tbIn.p, ...between(inB, inCorner.sB, tbIn.s).reverse()];
}

/** First crossing of two polylines (by distance along the first). */
function crossing(A: XY[], B: XY[]): { p: XY; sA: number; sB: number } | undefined {
  let best: { p: XY; sA: number; sB: number } | undefined;
  let sa = 0;
  for (let i = 0; i + 1 < A.length; i++) {
    const [p, p2] = [A[i], A[i + 1]];
    const r: XY = [p2[0] - p[0], p2[1] - p[1]];
    const la = Math.hypot(r[0], r[1]);
    let sb = 0;
    for (let j = 0; j + 1 < B.length; j++) {
      const [q, q2] = [B[j], B[j + 1]];
      const d: XY = [q2[0] - q[0], q2[1] - q[1]];
      const lb = Math.hypot(d[0], d[1]);
      const den = r[0] * d[1] - r[1] * d[0];
      if (Math.abs(den) > 1e-12) {
        const t = ((q[0] - p[0]) * d[1] - (q[1] - p[1]) * d[0]) / den;
        const u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (!best || sa + t * la < best.sA))
          best = { p: [p[0] + r[0] * t, p[1] + r[1] * t], sA: sa + t * la, sB: sb + u * lb };
      }
      sb += lb;
    }
    sa += la;
  }
  return best;
}

/** Nearest point on a polyline, with its distance along it. */
function nearestOn(line: XY[], p: XY): { p: XY; s: number } {
  let best = { p: line[0], s: 0, d: Number.POSITIVE_INFINITY };
  let s = 0;
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b] = [line[k], line[k + 1]];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l))) : 0;
    const q: XY = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { p: q, s: s + t * l, d };
    s += l;
  }
  return { p: best.p, s: best.s };
}

/** A polyline's vertices strictly between distances s0 and s1 along it. */
function between(line: XY[], s0: number, s1: number): XY[] {
  const out: XY[] = [];
  let s = 0;
  for (let k = 0; k < line.length; k++) {
    if (k > 0) s += Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
    if (s > s0 + 1e-6 && s < s1 - 1e-6) out.push(line[k]);
  }
  return out;
}

function unit(v: XY): XY {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** Closed polygon between two parallel polylines. */
function stripRegion(a: XY[], b: XY[]): Region {
  return regionFromRings([[...a, ...[...b].reverse()]]);
}

// ---------------------------------------------------------------------------
// Meshes
// ---------------------------------------------------------------------------

/** Drapes a region onto the road profile (or the finished ground) + dy, clipped per tile. */
export function emitFlat(
  sink: TileSink,
  terrain: Terrain,
  region: Region,
  material: MaterialName,
  dy: number,
  maxEdge = 6,
  surface: "road" | "ground" = "road",
) {
  const heightAt = (x: number, y: number) => (surface === "road" ? terrain.roadAt(x, y) : terrain.groundAt(x, y));
  for (const t of sink.allTiles()) {
    const T = sink.tileSize;
    const clipped = clipToRect(region, t.i * T, t.j * T, (t.i + 1) * T, (t.j + 1) * T);
    if (!clipped.length) continue;
    const tri = triangulate(toPolygons(clipped), maxEdge);
    if (!tri.indices.length) continue;
    const b = sink.builder(t, material);
    const base = b.pos.length / 3;
    for (let k = 0; k < tri.xy.length; k += 2) {
      const x = tri.xy[k];
      const y = tri.xy[k + 1];
      b.vertex(...toGame(x, y, heightAt(x, y) + dy));
    }
    for (let k = 0; k < tri.indices.length; k += 3) b.triUp(base + tri.indices[k], base + tri.indices[k + 1], base + tri.indices[k + 2]);
  }
}

/** Vertical walls around a region's outline from the road profile up to dy (kerbs). */
export function emitWalls(sink: TileSink, terrain: Terrain, region: Region, material: MaterialName, dy: number, maxEdge = 6) {
  for (const poly of toPolygons(region)) {
    for (const ring of [poly.outer, ...poly.holes]) {
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k];
        const c = ring[(k + 1) % ring.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const n = Math.max(1, Math.ceil(len / maxEdge));
        for (let s = 0; s < n; s++) {
          const p: XY = [a[0] + ((c[0] - a[0]) * s) / n, a[1] + ((c[1] - a[1]) * s) / n];
          const q: XY = [a[0] + ((c[0] - a[0]) * (s + 1)) / n, a[1] + ((c[1] - a[1]) * (s + 1)) / n];
          const mid: XY = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          const b = sink.at(mid, material);
          if (!b) continue;
          const hp = terrain.roadAt(p[0], p[1]);
          const hq = terrain.roadAt(q[0], q[1]);
          const v0 = b.vertex(...toGame(p[0], p[1], hp - 0.05));
          const v1 = b.vertex(...toGame(q[0], q[1], hq - 0.05));
          const v2 = b.vertex(...toGame(q[0], q[1], hq + dy));
          const v3 = b.vertex(...toGame(p[0], p[1], hp + dy));
          // Material is double-sided in the game, so winding doesn't matter here.
          b.tri(v0, v1, v2);
          b.tri(v0, v2, v3);
        }
      }
    }
  }
}

/** Height of a point on an edge's surface: road profile + flyover lift. */
export function edgeHeights(terrain: Terrain, e: RoadEdge): number[] {
  return e.pts.map((p, i) => terrain.roadAt(p[0], p[1]) + e.lift[i]);
}

/** Lift at arc length s along an edge. */
export function liftAt(e: RoadEdge, s: number, cum = cumulative(e.pts)): number {
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= s) {
      const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      return e.lift[i - 1] + (e.lift[i] - e.lift[i - 1]) * Math.min(1, Math.max(0, t));
    }
  }
  return e.lift.at(-1) ?? 0;
}

/** Flyover decks: road surface, deck edge, parapets, pillars. */
export function emitRaised(sink: TileSink, terrain: Terrain, net: RoadNetwork) {
  for (const e of net.edges) {
    if (!isRaised(e) || !e.p.drivable) continue;
    // Resample every 4 m so the deck follows the ramp smoothly.
    const cum = cumulative(e.pts);
    const n = Math.max(1, Math.ceil(e.length / 4));
    const samples: { p: XY; h: number; lift: number }[] = [];
    for (let k = 0; k <= n; k++) {
      const s = (e.length * k) / n;
      const p = pointAt(e.pts, s).p;
      const lift = liftAt(e, s, cum);
      samples.push({ p, h: terrain.roadAt(p[0], p[1]) + lift, lift });
    }
    const line = samples.map((s) => s.p);
    const hw = e.p.width / 2;
    const L = offsetPolyline(line, hw);
    const R = offsetPolyline(line, -hw);
    const PL = offsetPolyline(line, hw + PARAPET_WIDTH_M);
    const PR = offsetPolyline(line, -hw - PARAPET_WIDTH_M);

    for (let k = 0; k < samples.length - 1; k++) {
      const mid: XY = [(line[k][0] + line[k + 1][0]) / 2, (line[k][1] + line[k + 1][1]) / 2];
      const h0 = samples[k].h;
      const h1 = samples[k + 1].h;
      const raisedHere = Math.max(samples[k].lift, samples[k + 1].lift) > 0.3;

      const road = sink.at(mid, "asphalt");
      if (!road) continue;
      quadUp(road, [L[k], h0], [R[k], h0], [R[k + 1], h1], [L[k + 1], h1]);

      if (!raisedHere) continue;
      const deck = sink.at(mid, "deck")!;
      // Parapet tops and outer faces, deck sides and underside.
      for (const [inner, outer] of [[L, PL], [R, PR]] as const) {
        quadUp(deck, [inner[k], h0 + PARAPET_HEIGHT_M], [outer[k], h0 + PARAPET_HEIGHT_M], [outer[k + 1], h1 + PARAPET_HEIGHT_M], [inner[k + 1], h1 + PARAPET_HEIGHT_M]);
        wall(deck, inner[k], inner[k + 1], h0, h1, PARAPET_HEIGHT_M, 0);
        wall(deck, outer[k], outer[k + 1], h0, h1, PARAPET_HEIGHT_M, -DECK_THICKNESS_M);
      }
      quadUp(deck, [PL[k], h0 - DECK_THICKNESS_M], [PR[k], h0 - DECK_THICKNESS_M], [PR[k + 1], h1 - DECK_THICKNESS_M], [PL[k + 1], h1 - DECK_THICKNESS_M]);
    }

    // Pillars under the deck where it's high enough to walk under.
    for (let s = PILLAR_SPACING_M / 2; s < e.length; s += PILLAR_SPACING_M) {
      const lift = liftAt(e, s, cum);
      if (lift < 3.5) continue;
      const p = pointAt(e.pts, s).p;
      const top = terrain.roadAt(p[0], p[1]) + lift - DECK_THICKNESS_M;
      const bottom = terrain.groundAt(p[0], p[1]) - 0.2;
      const b = sink.at(p, "concrete");
      if (b) box(b, p, PILLAR_SIZE_M, bottom, top);
    }
  }
}

function quadUp(b: MeshBuilder, ...c: [XY, number][]) {
  const v = c.map(([p, h]) => b.vertex(...toGame(p[0], p[1], h)));
  b.triUp(v[0], v[1], v[2]);
  b.triUp(v[0], v[2], v[3]);
}

function wall(b: MeshBuilder, p: XY, q: XY, hp: number, hq: number, top: number, bottom: number) {
  const v0 = b.vertex(...toGame(p[0], p[1], hp + bottom));
  const v1 = b.vertex(...toGame(q[0], q[1], hq + bottom));
  const v2 = b.vertex(...toGame(q[0], q[1], hq + top));
  const v3 = b.vertex(...toGame(p[0], p[1], hp + top));
  b.tri(v0, v1, v2);
  b.tri(v0, v2, v3);
}

function box(b: MeshBuilder, c: XY, size: number, bottom: number, top: number) {
  const h = size / 2;
  const corners: XY[] = [
    [c[0] - h, c[1] - h],
    [c[0] + h, c[1] - h],
    [c[0] + h, c[1] + h],
    [c[0] - h, c[1] + h],
  ];
  for (let k = 0; k < 4; k++) {
    const p = corners[k];
    const q = corners[(k + 1) % 4];
    wall(b, p, q, 0, 0, top, bottom);
  }
}
