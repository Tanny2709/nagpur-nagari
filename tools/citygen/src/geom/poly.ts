// 2D polygon helpers on top of Clipper (integer centimetres internally) and earcut.
// All public functions take and return metres in local (east, north) coordinates.
//
// Clipper is js-angusj-clipper: Angus Johnson's C++ Clipper 1 compiled to WebAssembly.
// It replaced clipper2-js 1.2.4, a JavaScript port with too many bugs for real data: it moved
// input points in place, offset polygons by the wrong amount, crashed in RectClip, returned
// empty PolyTrees, re-sorted its scanline set on every insert, and hung on our junctions.

import {
  ClipType,
  EndType,
  JoinType,
  loadNativeClipperLibInstanceAsync,
  NativeClipperLibRequestedFormat,
  type Path,
  type Paths,
  PolyFillType,
  type PolyNode,
} from "js-angusj-clipper";
import earcut from "earcut";
import type { XY } from "../geo.ts";

const clipper = await loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmWithAsmJsFallback);

const S = 100; // metres -> centimetres

/** Round joins and ends deviate at most this far (cm) from a true arc. */
const ARC_TOLERANCE = 3;

export type Ring = XY[];
/** A set of closed rings in centimetres, NonZero fill (as Clipper returns them). */
export type Region = Paths;
export interface Polygon {
  outer: Ring;
  holes: Ring[];
}

function toPath(pts: readonly XY[]): Path {
  return pts.map(([x, y]) => ({ x: Math.round(x * S), y: Math.round(y * S) }));
}

function toRing(p: Path | readonly { x: number; y: number }[]): Ring {
  return p.map((pt) => [pt.x / S, pt.y / S] as XY);
}

export const emptyRegion = (): Region => [];

function clip(type: ClipType, subject: Region, clipWith?: Region): Region {
  if (!subject.length && type !== ClipType.Union) return [];
  return clipper.clipToPaths({
    clipType: type,
    subjectInputs: [{ data: subject, closed: true }],
    clipInputs: clipWith?.length ? [{ data: clipWith }] : [],
    subjectFillType: PolyFillType.NonZero,
    clipFillType: PolyFillType.NonZero,
  });
}

/** Region from closed rings (e.g. OSM polygons). */
export function regionFromRings(rings: readonly Ring[]): Region {
  const paths = rings.filter((r) => r.length >= 3).map(toPath);
  return paths.length ? clip(ClipType.Union, paths) : [];
}

/**
 * Buffers open polylines by a half-width. Round joins keep bends smooth; ends are round
 * (so roads meeting at a node overlap and merge into a clean junction) or butt.
 */
export function bufferLines(lines: readonly (readonly XY[])[], halfWidth: number, ends: "round" | "butt" = "round"): Region {
  const open = lines.filter((l) => l.length >= 2).map(toPath);
  if (!open.length) return [];
  return (
    clipper.offsetToPaths({
      delta: halfWidth * S,
      arcTolerance: ARC_TOLERANCE,
      offsetInputs: [{ data: open, joinType: JoinType.Round, endType: ends === "round" ? EndType.OpenRound : EndType.OpenButt }],
    }) ?? []
  );
}

export function union(...regions: Region[]): Region {
  const all = regions.flat();
  return all.length ? clip(ClipType.Union, all) : [];
}

export function difference(a: Region, b: Region): Region {
  return clip(ClipType.Difference, a, b);
}

export function intersect(a: Region, b: Region): Region {
  if (!b.length) return [];
  return clip(ClipType.Intersection, a, b);
}

/** Grows (positive) or shrinks (negative) a region with rounded corners. */
export function offset(r: Region, delta: number): Region {
  if (!r.length) return [];
  return (
    clipper.offsetToPaths({
      delta: delta * S,
      arcTolerance: ARC_TOLERANCE,
      offsetInputs: [{ data: r, joinType: JoinType.Round, endType: EndType.ClosedPolygon }],
    }) ?? []
  );
}

export function clipToRect(r: Region, minX: number, minY: number, maxX: number, maxY: number): Region {
  // Only the rings whose bounds touch the rectangle: one that doesn't can neither cross it nor
  // contain it. Clipping a whole city's roads against each tile would be tiles × roads.
  const boxes = ringBoxes(r);
  const [x0, y0, x1, y1] = [minX * S, minY * S, maxX * S, maxY * S];
  const near = r.filter((_, k) => boxes[k * 4] <= x1 && boxes[k * 4 + 2] >= x0 && boxes[k * 4 + 1] <= y1 && boxes[k * 4 + 3] >= y0);
  if (!near.length) return [];
  return intersect(near, [toPath([[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]])]);
}

/** Each ring's bounds [minX, minY, maxX, maxY] in Clipper units, worked out once per region. */
const boxCache = new WeakMap<Region, Float64Array>();
function ringBoxes(r: Region) {
  let b = boxCache.get(r);
  if (b) return b;
  b = new Float64Array(r.length * 4);
  r.forEach((ring, k) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of ring) [x0, y0, x1, y1] = [Math.min(x0, p.x), Math.min(y0, p.y), Math.max(x1, p.x), Math.max(y1, p.y)];
    b!.set([x0, y0, x1, y1], k * 4);
  });
  boxCache.set(r, b);
  return b;
}

/** Area in square metres. */
export function area(r: Region): number {
  let a = 0;
  for (const p of r) a += clipper.area(p);
  return Math.abs(a) / (S * S);
}

/** Splits a region into polygons with holes, using Clipper's outer/hole tree. */
export function toPolygons(r: Region): Polygon[] {
  if (!r.length) return [];
  const tree = clipper.clipToPolyTree({
    clipType: ClipType.Union,
    subjectInputs: [{ data: r, closed: true }],
    subjectFillType: PolyFillType.NonZero,
  });
  const out: Polygon[] = [];
  // Outer nodes hold holes; a hole's children are islands inside it (outer again).
  const visitOuters = (nodes: readonly PolyNode[]) => {
    for (const outer of nodes) {
      if (outer.contour.length < 3) continue;
      const holes: Ring[] = [];
      for (const hole of outer.childs) {
        if (hole.contour.length >= 3) holes.push(toRing(hole.contour));
        visitOuters(hole.childs);
      }
      out.push({ outer: toRing(outer.contour), holes });
    }
  };
  visitOuters(tree.childs);
  return out;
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

/**
 * Exact point-in-region test (even-odd over all paths, so holes count as outside), for
 * Clipper output where outers and holes never overlap. Linear in the region's vertex count.
 */
export function pointInRegion([x, y]: XY, r: Region): boolean {
  const px = x * S, py = y * S;
  // A ring whose bounds don't hold the point can't contain it, so it adds an even number of
  // crossings: skip it (over a city, nearly all of them).
  const boxes = ringBoxes(r);
  let inside = false;
  for (let k = 0; k < r.length; k++) {
    if (px < boxes[k * 4] || px > boxes[k * 4 + 2] || py < boxes[k * 4 + 1] || py > boxes[k * 4 + 3]) continue;
    const path = r[k];
    for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
      const a = path[i], b = path[j];
      if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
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
