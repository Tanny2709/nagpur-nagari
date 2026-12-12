// What the in-game map draws besides the roads (which it takes from roadgraph.json): water and
// parks, as simplified outlines. The game also uses them to tell where the player is (by the
// lake, in a park) for the ambient sound.
//
// Rings are in game coordinates, [x, z] pairs flattened (x east, z = -north), to 0.1 m. Outer
// rings and holes come together: draw with the even-odd rule.

import type { XY } from "./geo.ts";
import type { OverpassResult } from "./fetch.ts";
import { clipToRect, type Region, toPolygons } from "./geom/poly.ts";
import { rings } from "./landcover.ts";

export interface MapFile {
  version: 1;
  water: number[][];
  park: number[][];
  /** Named lakes and parks (OSM name:en, else name), at the middle of their biggest outline. */
  labels: { name: string; kind: "water" | "park"; x: number; z: number }[];
  /** Places of worship: flat [x, z, radius] per site, so the game can keep them peaceful (P6). */
  worship?: number[];
}

/** Outlines are simplified to within this (m): the map never shows them closer up than that. */
const SIMPLIFY_M = 1.5;
/** Patches smaller than this (m²) are left off. */
const MIN_AREA_M2 = 150;

type Rect = { minX: number; maxX: number; minY: number; maxY: number };

export function buildMapData(cover: { park: Region; water: Region }, rect: Rect, osm: OverpassResult, pos: Map<number, XY>, ways: Map<number, number[]>): MapFile {
  const outlines = (r: Region) =>
    toPolygons(clipToRect(r, rect.minX, rect.minY, rect.maxX, rect.maxY))
      .filter((p) => Math.abs(ringArea(p.outer)) >= MIN_AREA_M2)
      .flatMap((p) => [p.outer, ...p.holes.filter((h) => Math.abs(ringArea(h)) >= MIN_AREA_M2)])
      .map((ring) => simplifyRing(ring, SIMPLIFY_M))
      .filter((ring) => ring.length >= 3)
      .map((ring) => ring.flatMap(([x, y]) => [round(x), round(-y)]));
  return { version: 1, water: outlines(cover.water), park: outlines(cover.park), labels: labels(osm, pos, ways, rect) };
}

function labels(osm: OverpassResult, pos: Map<number, XY>, ways: Map<number, number[]>, rect: Rect): MapFile["labels"] {
  const out: MapFile["labels"] = [];
  for (const e of osm.elements) {
    const t = e.tags;
    const name = t?.["name:en"] ?? t?.name;
    if (!t || !name || e.type === "node") continue;
    const kind = t.natural === "water" ? "water" : t.leisure === "park" ? "park" : undefined;
    if (!kind) continue;
    const biggest = rings(osm, e, pos, ways).sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
    if (!biggest || Math.abs(ringArea(biggest)) < 2000) continue;
    const [x, y] = centroid(biggest);
    if (x < rect.minX || x > rect.maxX || y < rect.minY || y > rect.maxY) continue;
    out.push({ name, kind, x: round(x), z: round(-y) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Area centroid of a ring. */
export function centroid(r: readonly XY[]): XY {
  let a = 0,
    cx = 0,
    cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f;
    cx += (r[j][0] + r[i][0]) * f;
    cy += (r[j][1] + r[i][1]) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : r[0];
}

const round = (v: number) => Math.round(v * 10) / 10 || 0;

export function ringArea(r: readonly XY[]) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

/** Douglas–Peucker on a closed ring, split at its first point and the point farthest from it. */
export function simplifyRing(r: readonly XY[], tol: number): XY[] {
  if (r.length <= 4) return [...r];
  let far = 0;
  let best = -1;
  for (let i = 1; i < r.length; i++) {
    const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]);
    if (d > best) [best, far] = [d, i];
  }
  const a = simplifyLine(r.slice(0, far + 1), tol);
  const b = simplifyLine([...r.slice(far), r[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function simplifyLine(pts: readonly XY[], tol: number): XY[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = pts[s];
    const [bx, by] = pts[e];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = 0;
    let at = -1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at >= 0 && worst > tol) {
      keep[at] = 1;
      stack.push([s, at], [at, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
