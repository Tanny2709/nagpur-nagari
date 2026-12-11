// Buildings (plan D1, ADR 0004): Overture footprints, heights from OSM tags, then Google Open
// Buildings 2.5D, then area rules. Footprints are kept off roads and footpaths.
// Still placeholder boxes: the facade kit replaces the walls later in M2.

import proj4 from "proj4";
import type { RawData } from "./fetch.ts";
import type { Projection, XY } from "./geo.ts";
import { area, clipToRect, difference, intersect, type Polygon, pointInRing, type Region, regionFromRings, type Ring, toPolygons, triangulate, union } from "./geom/poly.ts";
import { rings as osmRings } from "./landcover.ts";
import { type TileSink, toGame } from "./mesh.ts";
import type { Terrain } from "./terrain.ts";

export type HeightSource = "osm" | "open-buildings" | "neighbours" | "rule";

export interface Footprint {
  /** Stable seed for colours and later facade choice. */
  seed: number;
  polys: Polygon[];
  height: number;
  heightSource: HeightSource;
  /** OSM tags when the footprint came from OSM. */
  tags?: Record<string, string>;
}

/** Fewer detected cells than this share of the footprint and we fall back to rules. */
const MIN_BUILT_SHARE = 0.25;
const MIN_BUILT_CELLS = 4;
/** Footprints losing more than this share to roads are dropped (misplaced or mis-detected). */
const MAX_ROAD_SHARE = 0.5;
const MIN_AREA_M2 = 8;
/** Unmeasured buildings take the median height of measured ones within this distance. */
const NEIGHBOUR_M = 60;
const STOREY_M = 3.2;
const PAVED_CELL_M = 50;

const FACADE: [number, number, number][] = [
  [0.91, 0.85, 0.71], [0.95, 0.89, 0.78], [0.85, 0.71, 0.54], [0.79, 0.55, 0.42], [0.91, 0.77, 0.42],
  [0.81, 0.85, 0.86], [0.96, 0.95, 0.92], [0.71, 0.79, 0.6], [0.91, 0.66, 0.47], [0.62, 0.71, 0.78],
];

/** Deterministic 0..1 from a seed, so heights and colours stay the same between builds. */
const hash01 = (n: number) => (((n * 2654435761) >>> 0) % 10_000) / 10_000;

/** FNV-1a: a stable number from an Overture id. */
function seedOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Area rules for buildings with no tag and no detected height. */
export function ruleHeight(tags: Record<string, string> | undefined, seed: number): number {
  if (tags && ["house", "hut", "shed", "garage", "garages", "roof"].includes(tags.building)) return 3.5 + hash01(seed) * 3;
  // Sitabuldi is mostly 2-6 storey commercial blocks (refined by zone later in M2).
  return (2 + Math.floor(hash01(seed) * 5)) * STOREY_M;
}

function tagHeight(tags: Record<string, string> | undefined): number | undefined {
  if (!tags) return undefined;
  const h = Number.parseFloat(tags.height);
  if (Number.isFinite(h) && h > 2) return h;
  const levels = Number.parseFloat(tags["building:levels"]);
  if (Number.isFinite(levels) && levels > 0) return levels * 3.2 + 0.6;
  return undefined;
}

/** Height sampler over the Open Buildings grid (UTM), from lon/lat rings. */
function heightSampler(h: NonNullable<RawData["buildings"]>["heights"]) {
  const { meta, grid } = h;
  const utm = proj4("WGS84", `+proj=utm +zone=${meta.epsg - 32600} +datum=WGS84 +units=m +no_defs`);
  return (lonLatRings: number[][][]): number | undefined => {
    const rs = lonLatRings.map((r) => r.map((p) => utm.forward([p[0], p[1]]) as XY));
    const outer = rs[0];
    const xs = outer.map((p) => p[0]);
    const ys = outer.map((p) => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - meta.x0) / meta.cell));
    const i1 = Math.min(meta.width - 1, Math.floor((Math.max(...xs) - meta.x0) / meta.cell));
    const j0 = Math.max(0, Math.floor((meta.y0 - Math.max(...ys)) / meta.cell));
    const j1 = Math.min(meta.height - 1, Math.floor((meta.y0 - Math.min(...ys)) / meta.cell));
    const values: number[] = [];
    let cells = 0;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c: XY = [meta.x0 + (i + 0.5) * meta.cell, meta.y0 - (j + 0.5) * meta.cell];
        if (!pointInRing(c, outer) || rs.slice(1).some((hole) => pointInRing(c, hole))) continue;
        cells++;
        const v = grid[j * meta.width + i];
        if (v) values.push(v * meta.step);
      }
    if (values.length < MIN_BUILT_CELLS || values.length < cells * MIN_BUILT_SHARE) return undefined;
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length * 0.7)];
  };
}

export interface BuildingStats {
  buildings: number;
  heightFromOsm: number;
  heightFromOpenBuildings: number;
  heightFromNeighbours: number;
  heightFromRules: number;
  droppedOnRoads: number;
}

export function collectBuildings(raw: RawData, proj: Projection, osmPos: Map<number, XY>, osmWays: Map<number, number[]>, paved: Region): { footprints: Footprint[]; stats: BuildingStats } {
  const osmById = new Map<string, Record<string, string>>();
  for (const e of raw.osm.elements) if (e.tags?.building && e.type !== "node") osmById.set(`${e.type[0]}${e.id}`, e.tags);

  type Candidate = { seed: number; rings: Ring[][]; tags?: Record<string, string>; sampled?: number };
  const candidates: Candidate[] = [];
  if (raw.buildings) {
    const sample = heightSampler(raw.buildings.heights);
    for (const b of raw.buildings.overture) {
      const polys = b.geometry.type === "Polygon" ? [b.geometry.coordinates] : b.geometry.coordinates;
      const tags = b.osm ? osmById.get(b.osm) : undefined;
      candidates.push({
        seed: seedOf(b.id),
        rings: polys.map((poly) => poly.map((ring) => ring.map(([lon, lat]) => proj.toLocal(lat, lon)))),
        tags: tags ?? (b.height ? { height: String(b.height) } : b.floors ? { "building:levels": String(b.floors) } : undefined),
        sampled: sample(polys[0]),
      });
    }
  } else {
    for (const e of raw.osm.elements) {
      if (!e.tags?.building || e.type === "node") continue;
      candidates.push({ seed: e.id, rings: osmRings(raw.osm, e, osmPos, osmWays).map((r) => [r]), tags: e.tags });
    }
  }

  // Paved surfaces cut into 50 m cells once, so each footprint only clips against its neighbours.
  const pavedCells = splitIntoCells(paved, PAVED_CELL_M);
  const pavedNear = (minX: number, minY: number, maxX: number, maxY: number) => {
    const parts: Region[] = [];
    for (let i = Math.floor(minX / PAVED_CELL_M); i <= Math.floor(maxX / PAVED_CELL_M); i++)
      for (let j = Math.floor(minY / PAVED_CELL_M); j <= Math.floor(maxY / PAVED_CELL_M); j++) {
        const piece = pavedCells.get(`${i},${j}`);
        if (piece) parts.push(piece);
      }
    return parts.length ? union(...parts) : [];
  };

  const stats: BuildingStats = { buildings: 0, heightFromOsm: 0, heightFromOpenBuildings: 0, heightFromNeighbours: 0, heightFromRules: 0, droppedOnRoads: 0 };
  const footprints: Footprint[] = [];
  for (const c of candidates) {
    // Each polygon is [outer, ...holes].
    const region = union(...c.rings.map(([outer, ...holes]) => difference(regionFromRings([outer]), regionFromRings(holes))));
    const full = area(region);
    if (full < MIN_AREA_M2) continue;
    const pts = c.rings.flatMap((r) => r[0]);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const near = pavedNear(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    const onRoad = near.length ? area(intersect(region, near)) : 0;
    if (onRoad > full * MAX_ROAD_SHARE) {
      stats.droppedOnRoads++;
      continue;
    }
    const kept = onRoad > 0 ? difference(region, near) : region;
    const polys = toPolygons(kept).filter((p) => area(regionFromRings([p.outer])) >= MIN_AREA_M2 / 2);
    if (!polys.length) continue;

    const fromTags = tagHeight(c.tags);
    let height: number;
    let heightSource: HeightSource;
    if (fromTags !== undefined) {
      height = fromTags;
      heightSource = "osm";
    } else if (c.sampled !== undefined) {
      height = c.sampled;
      heightSource = "open-buildings";
    } else {
      height = 0; // filled from measured neighbours below
      heightSource = "rule";
    }
    footprints.push({ seed: c.seed, polys, height, heightSource, tags: c.tags });
  }

  // Unmeasured buildings: the median measured height within NEIGHBOUR_M, give or take a storey.
  // Only with no measured neighbours do the area rules apply.
  const centre = (f: Footprint): XY => {
    const r = f.polys[0].outer;
    return [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
  };
  const measured = footprints.filter((f) => f.heightSource !== "rule").map((f) => ({ at: centre(f), h: f.height }));
  const buckets = new Map<string, { at: XY; h: number }[]>();
  const key = (x: number, y: number) => `${Math.floor(x / NEIGHBOUR_M)},${Math.floor(y / NEIGHBOUR_M)}`;
  for (const m of measured) {
    const k = key(...m.at);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(m);
  }
  for (const f of footprints) {
    if (f.heightSource !== "rule") continue;
    const [x, y] = centre(f);
    const near: number[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const m of buckets.get(key(x + i * NEIGHBOUR_M, y + j * NEIGHBOUR_M)) ?? [])
          if (Math.hypot(m.at[0] - x, m.at[1] - y) <= NEIGHBOUR_M) near.push(m.h);
    if (near.length >= 3) {
      near.sort((a, b) => a - b);
      f.height = near[Math.floor(near.length / 2)] + (Math.floor(hash01(f.seed) * 3) - 1) * STOREY_M;
      f.heightSource = "neighbours";
    } else f.height = ruleHeight(f.tags, f.seed);
  }
  for (const f of footprints) {
    f.height = Math.min(100, Math.max(3, f.height));
    stats.buildings++;
    if (f.heightSource === "osm") stats.heightFromOsm++;
    else if (f.heightSource === "open-buildings") stats.heightFromOpenBuildings++;
    else if (f.heightSource === "neighbours") stats.heightFromNeighbours++;
    else stats.heightFromRules++;
  }
  return { footprints, stats };
}

/**
 * Cuts a region into a grid of cells keyed "i,j", by splitting into quarters recursively: each
 * cut only processes the piece from the level above (cutting the whole road network once per
 * 50 m cell took 70 s for 1 km²).
 */
function splitIntoCells(r: Region, cell: number): Map<string, Region> {
  const out = new Map<string, Region>();
  const pts = r.flat();
  if (!pts.length) return out;
  const S = 100; // Region is in centimetres
  const minX = Math.floor(Math.min(...pts.map((p) => p.x)) / S / cell) * cell;
  const minY = Math.floor(Math.min(...pts.map((p) => p.y)) / S / cell) * cell;
  const span = Math.max(Math.max(...pts.map((p) => p.x)) / S - minX, Math.max(...pts.map((p) => p.y)) / S - minY);
  let size = cell;
  while (size < span) size *= 2;
  const split = (piece: Region, x: number, y: number, s: number) => {
    if (!piece.length) return;
    if (s <= cell) {
      out.set(`${Math.round(x / cell)},${Math.round(y / cell)}`, piece);
      return;
    }
    const h = s / 2;
    for (const [qx, qy] of [[x, y], [x + h, y], [x, y + h], [x + h, y + h]]) split(clipToRect(piece, qx, qy, qx + h, qy + h), qx, qy, h);
  };
  split(r, minX, minY, size);
  return out;
}

export function emitBuildings(sink: TileSink, terrain: Terrain, footprints: Footprint[]): number {
  let count = 0;
  for (const f of footprints) {
    const all = f.polys.flatMap((p) => p.outer);
    const cx = all.reduce((a, p) => a + p[0], 0) / all.length;
    const cy = all.reduce((a, p) => a + p[1], 0) / all.length;
    const b = sink.at([cx, cy], "building");
    if (!b) continue;
    count++;
    const color = FACADE[Math.floor(hash01(f.seed + 7) * FACADE.length)];
    // Sit on the lowest ground under the footprint; walls go 0.5 m below so no gap shows.
    const base = Math.min(...all.map(([x, y]) => terrain.groundAt(x, y))) - 0.5;
    const top = base + 0.5 + f.height;
    for (const poly of f.polys)
      for (const r of [poly.outer, ...poly.holes])
        for (let k = 0; k < r.length; k++) {
          const p = r[k];
          const q = r[(k + 1) % r.length];
          const v0 = b.vertex(...toGame(p[0], p[1], base), color);
          const v1 = b.vertex(...toGame(q[0], q[1], base), color);
          const v2 = b.vertex(...toGame(q[0], q[1], top), color);
          const v3 = b.vertex(...toGame(p[0], p[1], top), color);
          b.tri(v0, v1, v2);
          b.tri(v0, v2, v3);
        }
    const roof = triangulate(f.polys);
    const roofColor: [number, number, number] = [color[0] * 0.8, color[1] * 0.8, color[2] * 0.8];
    const start = b.pos.length / 3;
    for (let k = 0; k < roof.xy.length; k += 2) b.vertex(...toGame(roof.xy[k], roof.xy[k + 1], top), roofColor);
    for (let k = 0; k < roof.indices.length; k += 3) b.triUp(start + roof.indices[k], start + roof.indices[k + 1], start + roof.indices[k + 2]);
  }
  return count;
}
