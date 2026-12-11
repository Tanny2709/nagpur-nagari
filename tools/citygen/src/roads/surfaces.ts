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
  // Junction corners: a convex patch per junction, instead of a morphological closing of the
  // whole network (Clipper's offset of a 9,000-point region took minutes).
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
 * For each junction, the convex hull of where each road's kerbs leave it. Fills the corners
 * between roads with straight chamfers, which is close to how Nagpur's Squares are paved.
 */
function junctionPatches(net: RoadNetwork, drivable: RoadEdge[]): Region {
  const ids = new Set(drivable.map((e) => e.id));
  const rings: XY[][] = [];
  for (const [nodeId, n] of net.nodes) {
    const here = n.edges.map((i) => net.edges[i]).filter((e) => ids.has(e.id));
    if (here.length < 3) continue;
    const maxHw = Math.max(...here.map((e) => e.p.width / 2));
    const pts: XY[] = [n.p];
    for (const e of here) {
      const [sb0, sb1] = setbacks(net, e);
      const sb = Math.min(e.from === nodeId ? sb0 : sb1, maxHw * 2 + KERB_RADIUS_M, e.length);
      const { p, dir } = pointAt(e.pts, e.from === nodeId ? sb : e.length - sb);
      const hw = e.p.width / 2;
      pts.push([p[0] - dir[1] * hw, p[1] + dir[0] * hw], [p[0] + dir[1] * hw, p[1] - dir[0] * hw]);
    }
    rings.push(convexHull(pts));
  }
  return regionFromRings(rings);
}

/** Andrew's monotone chain. */
function convexHull(points: XY[]): XY[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: XY[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: XY[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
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
