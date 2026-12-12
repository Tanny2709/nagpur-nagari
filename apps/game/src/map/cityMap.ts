// Everything the minimap, the pause map and the GPS need, built once per area from the citygen
// files: roads by class (from the road graph), water and parks, Metro lines and stations, place
// names, and the router.

import { cityFile, type MapFile } from "../world/cityData";
import type { MetroFile } from "../world/metro/track";
import type { RoadGraph } from "../world/trafficSim";
import { cityStream } from "../world/tiles";
import { Router, type XZ } from "./route";

export type RoadClass = "service" | "minor" | "mid" | "major";
export const ROAD_CLASSES: RoadClass[] = ["service", "minor", "mid", "major"];

export function roadClass(highway = ""): RoadClass {
  const h = highway.replace(/_link$/, "");
  if (h === "motorway" || h === "trunk" || h === "primary") return "major";
  if (h === "secondary" || h === "tertiary") return "mid";
  if (h === "residential" || h === "unclassified" || h === "living_street" || h === "road") return "minor";
  return "service";
}

/** Roads are grouped by square cells this size (m), so a map draws only the cells in view. */
export const MAP_CELL_M = 250;

export interface Label {
  name: string;
  kind: "area" | "water" | "park" | "station" | "landmark";
  x: number;
  z: number;
}

export interface CityMap {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Road polylines ([x, z, x, z, ...]) by cell key "i,j", then by class. */
  cells: Map<string, Record<RoadClass, number[][]>>;
  water: number[][];
  park: number[][];
  metro: { colour: string; pts: number[] }[];
  /** Landmarks, lakes, parks and stations; see allLabels for the neighbourhoods too. */
  labels: Label[];
  router?: Router;
  /** Metres from (x, z) to the nearest water and park, up to `cap` (for the ambient sound). */
  distTo(kind: "water" | "park", x: number, z: number, cap?: number): number;
}

/** The game's hand-made landmarks (game/Game.tsx), for the map and the phone's Directions. */
export const LANDMARKS: Label[] = [
  { name: "Zero Mile", kind: "landmark", x: 0, z: 0 },
  { name: "Deekshabhoomi", kind: "landmark", x: -1425.1, z: 2387.0 },
];

const cache = new Map<string, Promise<CityMap>>();

export function loadCityMap(area: string): Promise<CityMap> {
  let p = cache.get(area);
  if (!p) {
    p = Promise.all([cityFile(area, "roadgraph.json"), cityFile(area, "map.json"), cityFile(area, "metro.json")]).then(([g, m, metro]) => buildCityMap(g, m, metro));
    cache.set(area, p);
  }
  return p;
}

export function buildCityMap(g: RoadGraph | undefined, m: MapFile | undefined, metro: MetroFile | undefined): CityMap {
  const cells = new Map<string, Record<RoadClass, number[][]>>();
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const e of g?.edges ?? []) {
    const flat: number[] = [];
    for (const p of e.pts) {
      flat.push(p[0], p[2]);
      bounds.minX = Math.min(bounds.minX, p[0]);
      bounds.maxX = Math.max(bounds.maxX, p[0]);
      bounds.minZ = Math.min(bounds.minZ, p[2]);
      bounds.maxZ = Math.max(bounds.maxZ, p[2]);
    }
    const mid = e.pts[e.pts.length >> 1];
    const key = `${Math.floor(mid[0] / MAP_CELL_M)},${Math.floor(mid[2] / MAP_CELL_M)}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { service: [], minor: [], mid: [], major: [] }));
    cell[roadClass(e.highway)].push(flat);
  }
  if (!Number.isFinite(bounds.minX)) Object.assign(bounds, { minX: -500, maxX: 500, minZ: -500, maxZ: 500 });

  const labels: Label[] = [...LANDMARKS];
  const seen = new Set<string>();
  for (const l of m?.labels ?? []) {
    if (seen.has(l.name)) continue;
    seen.add(l.name);
    labels.push({ name: l.name, kind: l.kind, x: l.x, z: l.z });
  }
  // One label per station name: interchange platforms share it.
  const stations = new Map<string, { x: number; z: number; n: number }>();
  for (const s of metro?.stations ?? []) {
    const st = stations.get(s.name) ?? { x: 0, z: 0, n: 0 };
    stations.set(s.name, { x: st.x + s.x, z: st.z + s.z, n: st.n + 1 });
  }
  for (const [name, s] of stations) labels.push({ name: `${name} Metro`, kind: "station", x: s.x / s.n, z: s.z / s.n });

  const water = m?.water ?? [];
  const park = m?.park ?? [];
  return {
    bounds,
    cells,
    water,
    park,
    metro: (metro?.lines ?? []).flatMap((l) => l.tracks.map((t) => ({ colour: l.colour, pts: t.filter((_, i) => i % 3 !== 1) }))),
    labels,
    router: g && g.edges.length ? new Router(g) : undefined,
    distTo: ringDistance({ water, park }),
  };
}

/** The map's labels plus the neighbourhoods named in the manifest (loaded with the tiles). */
export function allLabels(map: CityMap): Label[] {
  return [...cityStream.places.map((p) => ({ name: p.name, kind: "area" as const, x: p.x, z: p.z })), ...map.labels];
}

/** Distance to the nearest of a set of rings (0 inside), with a coarse grid of their edges. */
function ringDistance(sets: Record<"water" | "park", number[][]>) {
  const CELL = 100;
  const grids = {} as Record<"water" | "park", Map<string, number[][]>>;
  for (const kind of ["water", "park"] as const) {
    const grid = new Map<string, number[][]>();
    for (const r of sets[kind]) {
      const n = r.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const seg = [r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1]];
        const key = `${Math.floor((seg[0] + seg[2]) / 2 / CELL)},${Math.floor((seg[1] + seg[3]) / 2 / CELL)}`;
        const list = grid.get(key);
        if (list) list.push(seg);
        else grid.set(key, [seg]);
      }
    }
    grids[kind] = grid;
  }
  return (kind: "water" | "park", x: number, z: number, cap = 200) => {
    if (inside(sets[kind], x, z)) return 0;
    let best = cap;
    const r = Math.ceil(cap / CELL) + 1;
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(z / CELL);
    for (let i = ci - r; i <= ci + r; i++)
      for (let j = cj - r; j <= cj + r; j++)
        for (const [ax, az, bx, bz] of grids[kind].get(`${i},${j}`) ?? []) {
          const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2));
          best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
        }
    return best;
  };
}

/** Even-odd point in rings. */
export function inside(rings: number[][], x: number, z: number) {
  let odd = false;
  for (const r of rings) {
    const n = r.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, zi, xj, zj] = [r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1]];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) odd = !odd;
    }
  }
  return odd;
}

export type { XZ };
