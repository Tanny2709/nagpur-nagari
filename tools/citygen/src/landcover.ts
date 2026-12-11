// Terrain mesh, parks and water, and placeholder buildings (plain extrusions until the
// M2 facade kit). Building heights use OSM tags where present, otherwise the area rule.

import type { OverpassResult } from "./fetch.ts";
import type { XY } from "./geo.ts";
import { difference, regionFromRings, type Region, type Ring, toPolygons, triangulate } from "./geom/poly.ts";
import { type TileSink, toGame } from "./mesh.ts";
import { emitFlat } from "./roads/surfaces.ts";
import { TERRAIN_STEP_M, type Terrain } from "./terrain.ts";

/** Ground grid for every tile, at the terrain resolution. */
export function emitTerrain(sink: TileSink, terrain: Terrain) {
  const T = sink.tileSize;
  const step = TERRAIN_STEP_M;
  const n = Math.round(T / step);
  for (const t of sink.allTiles()) {
    const b = sink.builder(t, "terrain");
    const x0 = t.i * T;
    const y0 = t.j * T;
    const base = b.pos.length / 3;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = x0 + i * step;
        const y = y0 + j * step;
        b.vertex(...toGame(x, y, terrain.groundAt(x, y)));
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = base + j * (n + 1) + i;
        b.triUp(a, a + 1, a + n + 2);
        b.triUp(a, a + n + 2, a + n + 1);
      }
  }
}

function wayRing(nodes: number[] | undefined, pos: Map<number, XY>): Ring | undefined {
  if (!nodes || nodes.length < 4 || nodes[0] !== nodes.at(-1)) return undefined;
  const pts = nodes.slice(0, -1).map((id) => pos.get(id));
  return pts.every(Boolean) ? (pts as Ring) : undefined;
}

/** Closed outer rings of a way or multipolygon relation (member ways must be closed themselves). */
function rings(osm: OverpassResult, e: OverpassResult["elements"][number], pos: Map<number, XY>, ways: Map<number, number[]>): Ring[] {
  if (e.type === "way") {
    const r = wayRing(e.nodes, pos);
    return r ? [r] : [];
  }
  if (e.type === "relation") {
    return (e.members ?? [])
      .filter((m) => m.type === "way" && m.role === "outer")
      .map((m) => wayRing(ways.get(m.ref), pos))
      .filter((r): r is Ring => !!r);
  }
  return [];
}

export function parksAndWater(osm: OverpassResult, pos: Map<number, XY>) {
  const ways = new Map<number, number[]>();
  for (const e of osm.elements) if (e.type === "way" && e.nodes) ways.set(e.id, e.nodes);
  const park: Ring[] = [];
  const water: Ring[] = [];
  for (const e of osm.elements) {
    const t = e.tags;
    if (!t || e.type === "node") continue;
    const isWater = t.natural === "water" || t.water !== undefined || /^(reservoir|basin)$/.test(t.landuse ?? "");
    const isPark = /^(park|garden|playground|pitch)$/.test(t.leisure ?? "") || /^(grass|recreation_ground|meadow|village_green)$/.test(t.landuse ?? "");
    if (isWater) water.push(...rings(osm, e, pos, ways));
    else if (isPark) park.push(...rings(osm, e, pos, ways));
  }
  return { park: regionFromRings(park), water: regionFromRings(water), ways };
}

export function emitLandcover(sink: TileSink, terrain: Terrain, cover: { park: Region; water: Region }, paved: Region) {
  emitFlat(sink, terrain, difference(cover.park, paved), "park", 0.04, 8, "ground");
  emitFlat(sink, terrain, difference(cover.water, paved), "water", 0.06, 8, "ground");
}

// ---------------------------------------------------------------------------
// Placeholder buildings
// ---------------------------------------------------------------------------

const FACADE: [number, number, number][] = [
  [0.91, 0.85, 0.71], [0.95, 0.89, 0.78], [0.85, 0.71, 0.54], [0.79, 0.55, 0.42], [0.91, 0.77, 0.42],
  [0.81, 0.85, 0.86], [0.96, 0.95, 0.92], [0.71, 0.79, 0.6], [0.91, 0.66, 0.47], [0.62, 0.71, 0.78],
];

/** Deterministic 0..1 from an OSM id, so heights and colours stay the same between builds. */
const hash01 = (id: number) => (((id * 2654435761) >>> 0) % 10_000) / 10_000;

export function buildingHeight(tags: Record<string, string>, id: number): number {
  const h = parseFloat(tags.height);
  if (Number.isFinite(h) && h > 2) return h;
  const levels = parseFloat(tags["building:levels"]);
  if (Number.isFinite(levels) && levels > 0) return levels * 3.2 + 0.6;
  // Untagged: Sitabuldi is mostly 2-6 storey commercial blocks (area rule; M2 refines by zone).
  if (["house", "hut", "shed", "garage", "garages", "roof"].includes(tags.building)) return 3.5 + hash01(id) * 3;
  return (2 + Math.floor(hash01(id) * 5)) * 3.2;
}

export function emitBuildings(sink: TileSink, terrain: Terrain, osm: OverpassResult, pos: Map<number, XY>, ways: Map<number, number[]>) {
  let count = 0;
  for (const e of osm.elements) {
    if (!e.tags?.building || e.type === "node") continue;
    const h = buildingHeight(e.tags, e.id);
    const color = FACADE[Math.floor(hash01(e.id + 7) * FACADE.length)];
    for (const ring of rings(osm, e, pos, ways)) {
      const polys = toPolygons(regionFromRings([ring]));
      if (!polys.length) continue;
      const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length;
      const cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
      const b = sink.at([cx, cy], "building");
      if (!b) continue;
      count++;
      // Sit on the lowest ground under the footprint; walls go 0.5 m below so no gap shows.
      const base = Math.min(...ring.map(([x, y]) => terrain.groundAt(x, y))) - 0.5;
      const top = base + 0.5 + h;
      for (const poly of polys) {
        for (const r of [poly.outer, ...poly.holes]) {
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
        }
      }
      const roof = triangulate(polys);
      const roofColor: [number, number, number] = [color[0] * 0.8, color[1] * 0.8, color[2] * 0.8];
      const start = b.pos.length / 3;
      for (let k = 0; k < roof.xy.length; k += 2) b.vertex(...toGame(roof.xy[k], roof.xy[k + 1], top), roofColor);
      for (let k = 0; k < roof.indices.length; k += 3) b.triUp(start + roof.indices[k], start + roof.indices[k + 1], start + roof.indices[k + 2]);
    }
  }
  return count;
}
