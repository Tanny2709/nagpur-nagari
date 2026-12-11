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

/**
 * Joins open ways end to end into closed node loops, as OSM multipolygons draw one outline
 * across several ways (Futala Lake's is two). Ways that never close up are left out.
 */
export function stitch(parts: number[][]): number[][] {
  const closed: number[][] = [];
  const open = parts.filter((p) => p.length >= 2).map((p) => [...p]);
  while (open.length) {
    const cur = open.pop()!;
    for (;;) {
      if (cur[0] === cur.at(-1)) {
        closed.push(cur);
        break;
      }
      const end = cur.at(-1)!;
      const k = open.findIndex((p) => p[0] === end || p.at(-1) === end);
      if (k < 0) break;
      const next = open.splice(k, 1)[0];
      cur.push(...(next[0] === end ? next : next.reverse()).slice(1));
    }
  }
  return closed;
}

/** Closed outer rings of a way or multipolygon relation (open member ways are joined up). */
export function rings(osm: OverpassResult, e: OverpassResult["elements"][number], pos: Map<number, XY>, ways: Map<number, number[]>): Ring[] {
  if (e.type === "way") {
    const r = wayRing(e.nodes, pos);
    return r ? [r] : [];
  }
  if (e.type === "relation") {
    const outer = (e.members ?? []).filter((m) => m.type === "way" && m.role === "outer").map((m) => ways.get(m.ref));
    return stitch(outer.filter((n): n is number[] => !!n))
      .map((n) => wayRing(n, pos))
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
