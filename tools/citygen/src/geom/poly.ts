// 2D polygon helpers on top of Clipper2 (integer centimetres internally) and earcut.
// All public functions take and return metres in local (east, north) coordinates.

import {
  Clipper,
  EndType,
  FillRule,
  JoinType,
  Path64,
  Paths64,
} from "clipper2-js";
import earcut from "earcut";
import type { XY } from "../geo.ts";

const S = 100; // metres -> centimetres

export type Ring = XY[];
/** A set of closed rings with NonZero fill (as Clipper returns them). */
export type Region = Paths64;
export interface Polygon {
  outer: Ring;
  holes: Ring[];
}

function toPath(pts: readonly XY[]): Path64 {
  const p = new Path64();
  for (const [x, y] of pts) p.push({ x: Math.round(x * S), y: Math.round(y * S) });
  return p;
}

function toRing(p: Path64): Ring {
  return p.map((pt) => [pt.x / S, pt.y / S] as XY);
}

const paths = (list: Path64[]) => {
  const out = new Paths64();
  for (const p of list) out.push(p);
  return out;
};

export const emptyRegion = () => new Paths64();

/**
 * Every Clipper call gets copies of its inputs. clipper2-js 1.2.4 shares point objects between
 * a result and its inputs and later moves them in place, so one union could silently change
 * regions used elsewhere (the carriageway grew from 247,000 to 634,000 m² after an unrelated
 * union). Copying costs milliseconds.
 */
function copy(r: Region): Paths64 {
  const out = new Paths64();
  for (const p of r) {
    const q = new Path64();
    for (const pt of p) q.push({ x: pt.x, y: pt.y });
    out.push(q);
  }
  return out;
}

/** Region from closed rings (e.g. OSM polygons). */
export function regionFromRings(rings: readonly Ring[]): Region {
  return Clipper.Union(paths(rings.filter((r) => r.length >= 3).map(toPath)), undefined, FillRule.NonZero);
}

/**
 * Buffers open polylines by a half-width. Round joins keep bends smooth; ends are round
 * (so roads meeting at a node overlap and merge into a clean junction) or butt.
 */
export function bufferLines(lines: readonly (readonly XY[])[], halfWidth: number, ends: "round" | "butt" = "round"): Region {
  const open = paths(lines.filter((l) => l.length >= 2).map(toPath));
  if (!open.length) return new Paths64();
  // For open paths Clipper2's delta is the full width, not the half-width.
  return Clipper.InflatePaths(open, 2 * halfWidth * S, JoinType.Round, ends === "round" ? EndType.Round : EndType.Butt);
}

export function union(...regions: Region[]): Region {
  const all = new Paths64();
  for (const r of regions) for (const p of copy(r)) all.push(p);
  return Clipper.Union(all, undefined, FillRule.NonZero);
}

export function difference(a: Region, b: Region): Region {
  if (!b.length) return copy(a);
  return Clipper.Difference(copy(a), copy(b), FillRule.NonZero);
}

export function intersect(a: Region, b: Region): Region {
  return Clipper.Intersect(copy(a), copy(b), FillRule.NonZero);
}

/** Grows (positive) or shrinks (negative) a region with rounded corners. */
export function offset(r: Region, delta: number): Region {
  if (!r.length) return copy(r);
  return Clipper.InflatePaths(copy(r), delta * S, JoinType.Round, EndType.Polygon);
}

export function clipToRect(r: Region, minX: number, minY: number, maxX: number, maxY: number): Region {
  if (!r.length) return copy(r);
  // Not Clipper.RectClipPaths: clipper2-js 1.2.4 crashes inside it (getIntersection) on our data.
  const rect = regionFromRings([[[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]]);
  return Clipper.Intersect(copy(r), rect, FillRule.NonZero);
}

/** Area in square metres. */
export function area(r: Region): number {
  return Math.abs(Clipper.areaPaths(r)) / (S * S);
}

/**
 * Splits a region into polygons with holes. Clipper returns outer rings counter-clockwise
 * and holes clockwise; each hole goes to the smallest outer ring that contains it.
 * (clipper2-js 1.2.4's PolyTree output comes back empty, so we don't use it.)
 */
export function toPolygons(r: Region): Polygon[] {
  if (!r.length) return [];
  const clean = Clipper.Union(copy(r), undefined, FillRule.NonZero);
  const outers: { ring: Ring; area: number; holes: Ring[] }[] = [];
  const holes: Ring[] = [];
  for (const p of clean) {
    if (p.length < 3) continue;
    const a = Clipper.area(p);
    if (a > 0) outers.push({ ring: toRing(p), area: a, holes: [] });
    else if (a < 0) holes.push(toRing(p));
  }
  outers.sort((x, y) => x.area - y.area);
  for (const h of holes) {
    const probe = h[0];
    const owner = outers.find((o) => pointInRing(probe, o.ring));
    owner?.holes.push(h);
  }
  return outers.map((o) => ({ outer: o.ring, holes: o.holes }));
}

export function pointInRing([x, y]: XY, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Inserts points so no edge is longer than maxLen (so draped surfaces follow the terrain). */
export function densifyRing(ring: Ring, maxLen: number): Ring {
  const out: Ring = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    out.push(a);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.floor(len / maxLen);
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export interface Triangulation {
  /** x, y pairs (local metres). */
  xy: number[];
  indices: number[];
}

/** Triangulates polygons (with holes); edges densified to maxEdge metres first. */
export function triangulate(polys: Polygon[], maxEdge = 0): Triangulation {
  const xy: number[] = [];
  const indices: number[] = [];
  for (const poly of polys) {
    const rings = [poly.outer, ...poly.holes].map((r) => (maxEdge > 0 ? densifyRing(r, maxEdge) : r));
    const flat: number[] = [];
    const holeIdx: number[] = [];
    for (let i = 0; i < rings.length; i++) {
      if (i > 0) holeIdx.push(flat.length / 2);
      for (const [x, y] of rings[i]) flat.push(x, y);
    }
    const tri = earcut(flat, holeIdx, 2);
    const base = xy.length / 2;
    for (const t of tri) indices.push(base + t);
    xy.push(...flat);
  }
  return { xy, indices };
}

/** Total area of a triangulation (square metres), for overlap checks. */
export function triangulationArea(t: Triangulation): number {
  let a = 0;
  for (let i = 0; i < t.indices.length; i += 3) {
    const [p, q, r] = [t.indices[i], t.indices[i + 1], t.indices[i + 2]];
    const ax = t.xy[p * 2], ay = t.xy[p * 2 + 1];
    const bx = t.xy[q * 2], by = t.xy[q * 2 + 1];
    const cx = t.xy[r * 2], cy = t.xy[r * 2 + 1];
    a += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return a;
}

// ---------------------------------------------------------------------------
// Polylines
// ---------------------------------------------------------------------------

export function polylineLength(pts: readonly XY[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

/** Part of a polyline between arc lengths s0 and s1. */
export function slicePolyline(pts: readonly XY[], s0: number, s1: number): XY[] {
  const out: XY[] = [];
  if (s1 <= s0) return out;
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    const segStart = s;
    const segEnd = s + len;
    if (segEnd >= s0 && segStart <= s1) {
      const t0 = Math.max(0, (s0 - segStart) / len);
      const t1 = Math.min(1, (s1 - segStart) / len);
      const p0: XY = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
      const p1: XY = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
      if (!out.length) out.push(p0);
      out.push(p1);
    }
    s = segEnd;
  }
  return out;
}

/** Point and unit direction at arc length s. */
export function pointAt(pts: readonly XY[], s: number): { p: XY; dir: XY } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    if (acc + len >= s || i === pts.length - 1) {
      const t = Math.min(1, Math.max(0, (s - acc) / len));
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] };
    }
    acc += len;
  }
  return { p: pts[0], dir: [1, 0] };
}

/** Offsets a polyline sideways; positive = left of the direction of travel. Mitred, capped. */
export function offsetPolyline(pts: readonly XY[], d: number): XY[] {
  if (d === 0 || pts.length < 2) return pts.map((p) => [p[0], p[1]] as XY);
  const out: XY[] = [];
  const n = pts.length;
  const segNormal = (i: number): XY => {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  for (let i = 0; i < n; i++) {
    let nx: number, ny: number;
    if (i === 0) [nx, ny] = segNormal(0);
    else if (i === n - 1) [nx, ny] = segNormal(n - 2);
    else {
      const a = segNormal(i - 1);
      const b = segNormal(i);
      const mx = a[0] + b[0];
      const my = a[1] + b[1];
      const ml = Math.hypot(mx, my);
      if (ml < 1e-6) [nx, ny] = a;
      else {
        // miter length 1/cos(half angle), capped at 3x so hairpins don't spike
        const cosHalf = (mx / ml) * a[0] + (my / ml) * a[1];
        const scale = Math.min(3, 1 / Math.max(cosHalf, 1e-3));
        nx = (mx / ml) * scale;
        ny = (my / ml) * scale;
      }
    }
    out.push([pts[i][0] + nx * d, pts[i][1] + ny * d]);
  }
  return out;
}
