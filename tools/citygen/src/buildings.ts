// Buildings (plan D1, ADR 0004): Overture footprints, heights from OSM tags, then Google Open
// Buildings 2.5D, then area rules. Footprints are kept off roads and footpaths.
// Walls carry a facade attribute the game's shader draws storeys, windows and shopfronts from
// (apps/game/src/world/facade.ts); the bought facade kit can replace it later.

import proj4 from "proj4";
import type { RawData } from "./fetch.ts";
import type { Landmark } from "./areas.ts";
import type { Projection, XY } from "./geo.ts";
import type { RoadEdge } from "./roads/network.ts";
import { LandCover, landcoverSampler } from "./fetch-landcover.ts";
import { area, clipToRect, difference, intersect, type Polygon, pointInRing, type Region, regionFromRings, type Ring, toPolygons, triangulate, union } from "./geom/poly.ts";
import { rings as osmRings } from "./landcover.ts";
import { type TileSink, toGame } from "./mesh.ts";
import type { Terrain } from "./terrain.ts";
import { SIGN_VARIANTS, type ShopPoint } from "./shops.ts";
import { FOOTPATH_HEIGHT_M } from "./roads/surfaces.ts";

export type HeightSource = "osm" | "open-buildings" | "neighbours" | "rule";

export interface Footprint {
  /** Stable seed for colours and later facade choice. */
  seed: number;
  polys: Polygon[];
  height: number;
  heightSource: HeightSource;
  /** OSM tags when the footprint came from OSM. */
  tags?: Record<string, string>;
  /** Temples, mosques, churches, gurdwaras: plain walls, never shopfronts or signs. */
  worship: boolean;
  /**
   * Ground-floor shops on every street it faces: OSM or Overture say there is a shop, bank, café
   * or office here, or it is a building of two storeys or more on built-up land (WorldCover), as
   * most of Nagpur's bazaar streets are (SHOP_SHARE of them).
   */
  commercial: boolean;
}

/** Facade kinds, as the game's shader reads them. */
export const FacadeKind = { plain: 0, shop: 1, worship: 2 } as const;

const WORSHIP_BUILDING = new Set(["temple", "mosque", "church", "chapel", "cathedral", "shrine", "gurdwara", "synagogue", "monastery", "religious"]);
const COMMERCIAL_BUILDING = new Set(["commercial", "retail", "shop", "kiosk", "office"]);
const COMMERCIAL_AMENITY = new Set(["restaurant", "cafe", "fast_food", "bank", "pharmacy", "bar", "ice_cream", "marketplace", "clinic"]);
/** A shop-like OSM point counts for buildings it is inside or this close to. */
const POI_REACH_M = 10;
/** Share of 2+ storey buildings on built-up land that get ground-floor shops. */
const SHOP_SHARE = 0.6;
const SHOP_MIN_HEIGHT_M = 5;
const isCommercial = (tags: Record<string, string> | undefined, overtureClass?: string) =>
  COMMERCIAL_BUILDING.has(tags?.building ?? "") || COMMERCIAL_BUILDING.has(overtureClass ?? "") || !!tags?.shop;
const isPoi = (t: Record<string, string>) => !!t.shop || !!t.craft || !!t.office || COMMERCIAL_AMENITY.has(t.amenity ?? "");

const isWorship = (tags: Record<string, string> | undefined, overtureClass?: string) =>
  tags?.amenity === "place_of_worship" || WORSHIP_BUILDING.has(tags?.building ?? "") || WORSHIP_BUILDING.has(overtureClass ?? "");

/** Fewer detected cells than this share of the footprint and we fall back to rules. */
const MIN_BUILT_SHARE = 0.25;
const MIN_BUILT_CELLS = 4;
/** Footprints losing more than this share to roads are dropped (misplaced or mis-detected). */
const MAX_ROAD_SHARE = 0.5;
const MIN_AREA_M2 = 8;
const STOREY_M = 3.2;
/** Target window bay width; each wall gets a whole number of bays so windows meet the corners. */
const BAY_M = 3.4;
/** Main roads whose frontage gets shopfronts. */
const SHOP_STREETS = new Set(["trunk", "primary", "secondary", "tertiary"]);
const ANY_STREET = new Set(["trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]);
/** A wall is a shopfront when it faces a main road no further than this past the road's footpath. */
const SHOP_SETBACK_M = 6;
/** Unmeasured buildings take the median height of measured ones within this distance. */
const NEIGHBOUR_M = 60;
const PAVED_CELL_M = 50;

const r2 = (v: number) => Math.round(v * 100) / 100;
const polyArea = (p: Polygon) => Math.abs(signedArea(p.outer)) - p.holes.reduce((a, h) => a + Math.abs(signedArea(h)), 0);
function signedArea(r: Ring): number {
  let a = 0;
  for (let k = 0; k < r.length; k++) {
    const p = r[k], q = r[(k + 1) % r.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Lime-washed off-white for places of worship. */
const WORSHIP_COLOUR: [number, number, number] = [0.96, 0.94, 0.88];

const FACADE: [number, number, number][] = [
  [0.91, 0.85, 0.71], [0.95, 0.89, 0.78], [0.85, 0.71, 0.54], [0.79, 0.55, 0.42], [0.91, 0.77, 0.42],
  [0.81, 0.85, 0.86], [0.96, 0.95, 0.92], [0.71, 0.79, 0.6], [0.91, 0.66, 0.47], [0.62, 0.71, 0.78],
];

/** Deterministic 0..1 from a seed, so heights and colours stay the same between builds. */
export const hash01 = (n: number) => (((n * 2654435761) >>> 0) % 10_000) / 10_000;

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
  commercial: number;
  heightFromOsm: number;
  heightFromOpenBuildings: number;
  heightFromNeighbours: number;
  heightFromRules: number;
  droppedOnRoads: number;
}

export function collectBuildings(
  raw: RawData,
  proj: Projection,
  osmPos: Map<number, XY>,
  osmWays: Map<number, number[]>,
  roads: Region,
  landmarks: Landmark[] = [],
): { footprints: Footprint[]; stats: BuildingStats } {
  // Hand-made landmarks keep their ground, like roads do.
  const circle = (l: Landmark): Ring => Array.from({ length: 32 }, (_, k) => [l.x + l.radiusM * Math.cos((k / 32) * 2 * Math.PI), l.y + l.radiusM * Math.sin((k / 32) * 2 * Math.PI)] as XY);
  const paved = landmarks.length ? union(roads, regionFromRings(landmarks.map(circle))) : roads;
  const osmById = new Map<string, Record<string, string>>();
  for (const e of raw.osm.elements) if (e.tags?.building && e.type !== "node") osmById.set(`${e.type[0]}${e.id}`, e.tags);

  type Candidate = { seed: number; rings: Ring[][]; tags?: Record<string, string>; sampled?: number; worship: boolean; commercial: boolean };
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
        worship: isWorship(tags, b.cls),
        commercial: isCommercial(tags, b.cls),
      });
    }
  } else {
    for (const e of raw.osm.elements) {
      if (!e.tags?.building || e.type === "node") continue;
      candidates.push({ seed: e.id, rings: osmRings(raw.osm, e, osmPos, osmWays).map((r) => [r]), tags: e.tags, worship: isWorship(e.tags), commercial: isCommercial(e.tags) });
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

  const stats: BuildingStats = { buildings: 0, commercial: 0, heightFromOsm: 0, heightFromOpenBuildings: 0, heightFromNeighbours: 0, heightFromRules: 0, droppedOnRoads: 0 };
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
    footprints.push({ seed: c.seed, polys, height, heightSource, tags: c.tags, worship: c.worship, commercial: c.commercial && !c.worship });
  }

  // Shop-like OSM points mark the building they are in, or the nearest within POI_REACH_M.
  for (const e of raw.osm.elements) {
    if (e.type !== "node" || !e.tags || !isPoi(e.tags) || e.lat === undefined || e.lon === undefined) continue;
    const at = proj.toLocal(e.lat, e.lon);
    let best: Footprint | undefined;
    let bestD = POI_REACH_M;
    for (const f of footprints) {
      if (f.worship) continue;
      for (const p of f.polys) {
        const d = pointInRing(at, p.outer) ? 0 : distanceToRing(at, p.outer);
        if (d < bestD) [best, bestD] = [f, d];
      }
    }
    if (best) best.commercial = true;
  }

  // Bazaar streets: on built-up land, most buildings of two storeys or more have shops below.
  // Runs after the heights are known (below), so it's applied at the end.
  const builtUp = raw.landcover ? landcoverSampler(raw.landcover, proj) : undefined;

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
    const smallHome = ["house", "hut", "shed", "garage", "garages", "roof"].includes(f.tags?.building ?? "");
    if (builtUp && !f.worship && !smallHome && f.height >= SHOP_MIN_HEIGHT_M && hash01(f.seed + 29) < SHOP_SHARE) {
      const r = f.polys[0].outer;
      const c: XY = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
      if (builtUp(c) === LandCover.built) f.commercial = true;
    }
    stats.buildings++;
    if (f.commercial) stats.commercial++;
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
  // A loop, not Math.min(...pts): a big area's road network has more points than fit as arguments.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  const minX = Math.floor(x0 / S / cell) * cell;
  const minY = Math.floor(y0 / S / cell) * cell;
  const span = Math.max(x1 / S - minX, y1 / S - minY);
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

function distanceToRing(p: XY, r: Ring): number {
  let best = Number.POSITIVE_INFINITY;
  for (let k = 0; k < r.length; k++) {
    const a = r[k], b = r[(k + 1) % r.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]));
  }
  return best;
}

/** Finds walls facing a main road across its footpath: those get shopfronts. */
export function shopFrontage(edges: RoadEdge[], streets: ReadonlySet<string> = SHOP_STREETS, setback = SHOP_SETBACK_M) {
  const CELL = 25;
  type Seg = { a: XY; b: XY; reach: number };
  const grid = new Map<string, Seg[]>();
  for (const e of edges) {
    if (!e.p.drivable || !streets.has(e.p.highway) || e.p.layer > 0 || e.lift.some((l) => l > 0.5)) continue;
    const reach = e.p.width / 2 + Math.max(e.p.footLeft, e.p.footRight) + setback;
    for (let k = 0; k + 1 < e.pts.length; k++) {
      const seg = { a: e.pts[k], b: e.pts[k + 1], reach };
      const [x0, x1] = [Math.min(seg.a[0], seg.b[0]) - reach, Math.max(seg.a[0], seg.b[0]) + reach];
      const [y0, y1] = [Math.min(seg.a[1], seg.b[1]) - reach, Math.max(seg.a[1], seg.b[1]) + reach];
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
          const key = `${i},${j}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key)!.push(seg);
        }
    }
  }
  return (mid: XY, outward: XY): boolean => {
    for (const s of grid.get(`${Math.floor(mid[0] / CELL)},${Math.floor(mid[1] / CELL)}`) ?? []) {
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
      const t = Math.max(0, Math.min(1, ((mid[0] - s.a[0]) * dx + (mid[1] - s.a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const tx = s.a[0] + t * dx - mid[0], ty = s.a[1] + t * dy - mid[1];
      const d = Math.hypot(tx, ty);
      if (d <= s.reach && (tx * outward[0] + ty * outward[1]) / (d || 1) > 0.7) return true;
    }
    return false;
  };
}

/** Things on flat roofs, in game coordinates (x, y, z = -north), for the game to instance. */
export interface RoofProps {
  /** [x, y, z, scale] per black plastic water tank. */
  tanks: number[];
  /** [x, y, z, width, depth, height, rotationY] per stair room (the box over the staircase). */
  stairs: number[];
  /**
   * Near-geometry building kit — AC units and balconies on wall faces (plan R4 §"Buildings").
   * Flat [x, y, z, kind, rotY, scale] per item.
   * kind 0 = split AC unit (white box on exterior wall), 1 = balcony slab, 2 = dish antenna.
   */
  kits: number[];
}

/** Flat-roof parapet: walls carry on this far above the roof. */
const PARAPET_M = 0.9;

/** Points inside the footprint at least `inset` from every wall, from a jittered grid. */
function roofSpots(poly: Polygon, inset: number, seed: number): XY[] {
  const xs = poly.outer.map((p) => p[0]), ys = poly.outer.map((p) => p[1]);
  const out: XY[] = [];
  const step = 2.5;
  for (let x = Math.min(...xs) + inset; x <= Math.max(...xs) - inset; x += step)
    for (let y = Math.min(...ys) + inset; y <= Math.max(...ys) - inset; y += step) {
      const p: XY = [x + (hash01(seed + x * 31 + y * 17) - 0.5), y + (hash01(seed + x * 7 + y * 53) - 0.5)];
      if (!pointInRing(p, poly.outer) || poly.holes.some((h) => pointInRing(p, h))) continue;
      if ([poly.outer, ...poly.holes].some((r) => distanceToRing(p, r) < inset)) continue;
      out.push(p);
    }
  return out;
}

/** A real shop goes on a street-facing wall at most this far from its mapped point. */
export const SHOP_REACH_M = 20;
/** Preferring the building the point is inside: other buildings' walls count as this much further. */
const OTHER_BUILDING_PENALTY_M = 4;
/**
 * Real shops may also use walls set further back (blocks behind a forecourt, or on inner lanes
 * OSM doesn't map), counted this much further than walls right on the street.
 */
const SET_BACK_SHOP_M = 20;
const SET_BACK_PENALTY_M = 3;

/** Outward unit normal of wall p→q of a polygon, and whether it is the wall's right-hand side. */
function wallNormal(poly: Polygon, p: XY, q: XY, len: number): { n: XY; rightIsOutside: boolean; mid: XY } {
  const mid: XY = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const right: XY = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len];
  const probe: XY = [mid[0] + right[0] * 0.2, mid[1] + right[1] * 0.2];
  const rightIsOutside = !(pointInRing(probe, poly.outer) && !poly.holes.some((h) => pointInRing(probe, h)));
  return { n: rightIsOutside ? right : [-right[0], -right[1]], rightIsOutside, mid };
}

/** Where a real shop sits on a wall: t from the wall's start (0) to its end (1). */
interface WallShop {
  t: number;
  cat: number;
  variant: number;
}

/**
 * Gives each real shop the nearest street-facing outer wall, preferring the building it is in.
 * Keyed "footprint:polygon:edge".
 */
function assignShops(footprints: Footprint[], shops: ShopPoint[], onStreet: (mid: XY, n: XY) => boolean, setBack: (mid: XY, n: XY) => boolean): Map<string, WallShop[]> {
  type Wall = { key: string; p: XY; q: XY; f: Footprint; penalty: number };
  const CELL = 25;
  const grid = new Map<string, Wall[]>();
  footprints.forEach((f, fi) => {
    if (f.worship) return;
    f.polys.forEach((poly, pi) => {
      const r = poly.outer;
      for (let k = 0; k < r.length; k++) {
        const p = r[k], q = r[(k + 1) % r.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 3) continue;
        const { n, mid } = wallNormal(poly, p, q, len);
        const penalty = onStreet(mid, n) ? 0 : setBack(mid, n) ? SET_BACK_PENALTY_M : -1;
        if (penalty < 0) continue;
        const key = `${Math.floor(mid[0] / CELL)},${Math.floor(mid[1] / CELL)}`;
        const list = grid.get(key) ?? [];
        list.push({ key: `${fi}:${pi}:${k}`, p, q, f, penalty });
        grid.set(key, list);
      }
    });
  });
  // Each shop's candidate walls, best first; then shops with the closest fit choose first, and a
  // wall takes one shop per bay (listings often share one address point: the overflow goes to
  // the next wall along, as a row of shops would).
  const reach = Math.ceil((SHOP_REACH_M + 30) / CELL);
  const options = shops.map((s) => {
    const [ci, cj] = [Math.floor(s.at[0] / CELL), Math.floor(s.at[1] / CELL)];
    const found: { w: Wall; t: number; score: number }[] = [];
    for (let i = ci - reach; i <= ci + reach; i++)
      for (let j = cj - reach; j <= cj + reach; j++)
        for (const w of grid.get(`${i},${j}`) ?? []) {
          const dx = w.q[0] - w.p[0], dy = w.q[1] - w.p[1];
          const t = Math.max(0, Math.min(1, ((s.at[0] - w.p[0]) * dx + (s.at[1] - w.p[1]) * dy) / (dx * dx + dy * dy)));
          const d = Math.hypot(w.p[0] + t * dx - s.at[0], w.p[1] + t * dy - s.at[1]);
          if (d > SHOP_REACH_M) continue;
          const inside = w.f.polys.some((poly) => pointInRing(s.at, poly.outer));
          found.push({ w, t, score: d + (inside ? 0 : OTHER_BUILDING_PENALTY_M) + w.penalty });
        }
    return { s, found: found.sort((a, b) => a.score - b.score) };
  });
  const out = new Map<string, WallShop[]>();
  for (const { s, found } of options.filter((o) => o.found.length).sort((a, b) => a.found[0].score - b.found[0].score)) {
    const pick = found.find(({ w }) => (out.get(w.key)?.length ?? 0) < Math.max(1, Math.round(Math.hypot(w.q[0] - w.p[0], w.q[1] - w.p[1]) / BAY_M)));
    if (!pick) continue;
    pick.w.f.commercial = true;
    const list = out.get(pick.w.key) ?? [];
    list.push({ t: pick.t, cat: s.cat, variant: s.variant });
    out.set(pick.w.key, list);
  }
  // Shops of one trade in one building (a frontage is often several wall edges) get different
  // names, cycling through the trade's variants in order along the walls.
  const byBuilding = new Map<string, WallShop[]>();
  for (const [key, list] of [...out.entries()].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))) {
    const f = key.split(":")[0];
    byBuilding.set(f, [...(byBuilding.get(f) ?? []), ...[...list].sort((x, y) => x.t - y.t)]);
  }
  for (const list of byBuilding.values()) {
    const next = new Map<number, number>();
    for (const shop of list) {
      if (shop.cat < 0) continue;
      const v = next.get(shop.cat) ?? shop.variant;
      shop.variant = v % SIGN_VARIANTS;
      next.set(shop.cat, v + 1);
    }
  }
  return out;
}

/**
 * Splits a wall of `bays` bays among its shops, in order along it, cutting halfway between
 * neighbours (snapped to a bay so a board is never cut). Returns [fromBay, toBay, signCode]
 * runs; signCode is 1 + the atlas cell, or 0 for a shop of unknown trade.
 */
export function shopRuns(shops: WallShop[], bays: number): [number, number, number][] {
  const sorted = [...shops].sort((a, b) => a.t - b.t).slice(0, Math.max(bays, 1));
  const n = sorted.length;
  // The bay each shop's board centres on: nearest to its point, in order, one each.
  const at = sorted.map((s) => Math.min(bays - 1, Math.max(0, Math.floor(s.t * bays))));
  for (let i = 1; i < n; i++) at[i] = Math.max(at[i], at[i - 1] + 1);
  for (let i = n - 1; i >= 0; i--) at[i] = Math.min(at[i], bays - (n - i));
  const runs: [number, number, number][] = [];
  sorted.forEach((s, i) => {
    const from = i === 0 ? 0 : Math.floor((at[i - 1] + at[i]) / 2) + 1;
    const to = i === n - 1 ? bays : Math.floor((at[i] + at[i + 1]) / 2) + 1;
    let variant = s.variant;
    // Two shops of one trade side by side get different names.
    if (s.cat >= 0 && runs.at(-1)?.[2] === 1 + s.cat * SIGN_VARIANTS + variant) variant = (variant + 1) % SIGN_VARIANTS;
    runs.push([from, to, s.cat < 0 ? 0 : 1 + s.cat * SIGN_VARIANTS + variant]);
  });
  return runs;
}

export function emitBuildings(
  sink: TileSink,
  terrain: Terrain,
  footprints: Footprint[],
  roads: RoadEdge[],
  shops: ShopPoint[] = [],
): { buildings: number; shopWalls: number; realShops: number; roof: RoofProps } {
  const roofProps: RoofProps = { tanks: [], stairs: [], kits: [] };
  const facesShopStreet = shopFrontage(roads);
  const facesAnyStreet = shopFrontage(roads, ANY_STREET);
  const wallShops = assignShops(footprints, shops, facesAnyStreet, shopFrontage(roads, ANY_STREET, SET_BACK_SHOP_M));
  let count = 0;
  let shopWalls = 0;
  let realShops = 0;
  footprints.forEach((f, fi) => {
    const all = f.polys.flatMap((p) => p.outer);
    const cx = all.reduce((a, p) => a + p[0], 0) / all.length;
    const cy = all.reduce((a, p) => a + p[1], 0) / all.length;
    const b = sink.at([cx, cy], "building");
    if (!b) return;
    count++;
    const color = f.worship ? WORSHIP_COLOUR : FACADE[Math.floor(hash01(f.seed + 7) * FACADE.length)];
    // The ground floor sits on the HIGHEST ground under the footprint, lifted to the footpath
    // surface, so shopfronts and doors never end up below the footpath. (It used to sit on the
    // lowest point, which sank the uphill shopfront into a slope.) Walls run down past the lowest
    // ground so the downhill side still shows no gap.
    let gMin = Infinity,
      gMax = -Infinity;
    for (const [x, y] of all) {
      const g = terrain.groundAt(x, y);
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
    }
    const ground = gMax + FOOTPATH_HEIGHT_M;
    const base = gMin - 0.5;
    const top = ground + f.height;
    // Whole storeys, so the roofline meets a floor line.
    const storeys = Math.max(1, Math.round(f.height / STOREY_M));
    const seed = hash01(f.seed + 13);
    const smallHome = ["house", "hut", "shed", "garage", "garages", "roof"].includes(f.tags?.building ?? "");
    // Flat concrete roofs with a parapet; the walls simply carry on above the roof (they are
    // double-sided, so the inside of the parapet needs no extra triangles).
    const wallTop = smallHome ? top : top + PARAPET_M;
    f.polys.forEach((poly, pi) => {
      for (const r of [poly.outer, ...poly.holes]) {
        // Bays are numbered on round the ring, so a frontage split into several edges (common in
        // footprint data) doesn't repeat the same bay pattern and sign on every edge.
        let off = 0;
        for (let k = 0; k < r.length; k++) {
          const p = r[k];
          const q = r[(k + 1) % r.length];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (len < 1e-3) continue;
          // Walls too short for a window get none (bays 0).
          const bays = len < 2.2 ? 0 : Math.max(1, Math.round(len / BAY_M));
          // Outward normal: the side of the wall that isn't building.
          const { n, rightIsOutside, mid } = wallNormal(poly, p, q, len);
          const real = r === poly.outer ? wallShops.get(`${fi}:${pi}:${k}`) : undefined;
          let kind: number = f.worship ? FacadeKind.worship : FacadeKind.plain;
          if (real || (kind === FacadeKind.plain && !smallHome && r === poly.outer && len >= 3 && (f.commercial ? facesAnyStreet : facesShopStreet)(mid, n))) {
            kind = FacadeKind.shop;
            shopWalls++;
          }
          // Real shops each get their stretch of the wall and their sign; other shop walls a
          // random sign per bay (code 0).
          const runs: [number, number, number][] = real ? shopRuns(real, bays) : [[0, bays, 0]];
          if (real) realShops += runs.length;
          for (const [from, to, code] of runs) {
            const [t0, t1] = bays ? [from / bays, to / bays] : [0, 1];
            const a: XY = [p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0];
            const c: XY = [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1];
            // Bays count left to right as seen from outside, so sign text never reads mirrored.
            const [ua, uc] = rightIsOutside ? [off + from, off + to] : [off + bays - from, off + bays - to];
            // w also carries the run's own 0-1 coordinate in its fraction (left to right, seen from
            // outside), so the shader can paint one board across a real shop's whole frontage.
            const fac = (u: number, y: number): [number, number, number, number] => [
              u / 256,
              Math.max(0, (y - ground) / (f.height / storeys)) / 64,
              seed,
              (kind * 128 + code + 0.05 + 0.9 * (u === Math.min(ua, uc) ? 0 : 1)) / 512,
            ];
            const v0 = b.vertex(...toGame(a[0], a[1], base), color, fac(ua, base));
            const v1 = b.vertex(...toGame(c[0], c[1], base), color, fac(uc, base));
            const v2 = b.vertex(...toGame(c[0], c[1], wallTop), color, fac(uc, wallTop));
            const v3 = b.vertex(...toGame(a[0], a[1], wallTop), color, fac(ua, wallTop));
            b.tri(v0, v1, v2);
            b.tri(v0, v2, v3);
          }
          // Wrap well inside u's 0-256 range.
          off = (off + bays) % 128;
        }
      }
    });
    const roof = triangulate(f.polys);
    const roofColor: [number, number, number] = [color[0] * 0.8, color[1] * 0.8, color[2] * 0.8];
    const start = b.pos.length / 3;
    for (let k = 0; k < roof.xy.length; k += 2) b.vertex(...toGame(roof.xy[k], roof.xy[k + 1], top), roofColor, [0, 0, seed, 0]);
    for (let k = 0; k < roof.indices.length; k += 3) b.triUp(start + roof.indices[k], start + roof.indices[k + 1], start + roof.indices[k + 2]);

    // Water tanks on most flat roofs, and a stair room on bigger buildings of 2+ storeys.
    if (smallHome || f.worship) return;
    const main = f.polys.reduce((a, p) => (polyArea(p) > polyArea(a) ? p : a));
    const roofArea = polyArea(main);
    if (roofArea < 40) return;
    const spots = roofSpots(main, 1.4, f.seed);
    if (!spots.length) return;
    const pick = (salt: number) => spots[Math.floor(hash01(f.seed + salt) * spots.length)];
    const used: XY[] = [];
    if (storeys >= 2 && roofArea >= 80 && hash01(f.seed + 41) < 0.65) {
      const at = pick(43);
      used.push(at);
      // Square to the building's longest wall.
      let best = 0, angle = 0;
      for (let k = 0; k < main.outer.length; k++) {
        const a = main.outer[k], c = main.outer[(k + 1) % main.outer.length];
        const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (l > best) [best, angle] = [l, Math.atan2(c[1] - a[1], c[0] - a[0])];
      }
      const [gx, gy, gz] = toGame(at[0], at[1], top);
      roofProps.stairs.push(r2(gx), r2(gy), r2(gz), 3, 3.6, 2.6, r2(angle));
    }
    const tanks = roofArea > 200 ? 2 : 1;
    for (let t = 0; t < tanks && hash01(f.seed + 50 + t) < 0.85; t++) {
      const at = pick(60 + t * 7);
      if (used.some((u) => Math.hypot(u[0] - at[0], u[1] - at[1]) < 3.2)) continue;
      used.push(at);
      const [gx, gy, gz] = toGame(at[0], at[1], top);
      roofProps.tanks.push(r2(gx), r2(gy), r2(gz), r2(0.85 + 0.4 * hash01(f.seed + 70 + t)));
    }

    // Near-geometry kit items on wall faces (plan R4 §"Building near-geometry kit").
    // AC units and balconies for multi-storey non-worship buildings, one per wall segment.
    if (!f.worship && storeys >= 2) {
      const outer = main.outer;
      for (let k = 0; k < outer.length; k++) {
        const a = outer[k], c = outer[(k + 1) % outer.length];
        const wallLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (wallLen < 4) continue;
        // Wall outward normal (OSM rings are CCW in map coords).
        const nx = -(c[1] - a[1]) / wallLen, ny = (c[0] - a[0]) / wallLen;
        // AC unit on the 2nd-floor outer wall (~3.2m above ground).
        if (hash01(f.seed + k * 7 + 11) < 0.5) {
          const mx = (a[0] + c[0]) / 2 + nx * 0.1, my = (a[1] + c[1]) / 2 + ny * 0.1;
          const [gx, gy, gz] = toGame(mx, my, ground + 3.2);
          const rotY = Math.atan2(ny, nx);
          roofProps.kits.push(r2(gx), r2(gy), r2(gz), 0, r2(rotY), 1);
        }
        // Balcony slab on 3rd+ floor if building is tall enough.
        if (storeys >= 3 && wallLen >= 5 && hash01(f.seed + k * 13 + 29) < 0.4) {
          const bx = a[0] + (c[0] - a[0]) * 0.3, by = a[1] + (c[1] - a[1]) * 0.3;
          const [gx, gy, gz] = toGame(bx + nx * 0.05, by + ny * 0.05, ground + 6.0);
          const rotY = Math.atan2(ny, nx);
          roofProps.kits.push(r2(gx), r2(gy), r2(gz), 1, r2(rotY), 1);
        }
        // Dish antenna on upper storeys of residential buildings.
        if (storeys >= 3 && hash01(f.seed + k * 19 + 41) < 0.2) {
          const dx = a[0] + (c[0] - a[0]) * 0.65, dy = a[1] + (c[1] - a[1]) * 0.65;
          const [gx, gy, gz] = toGame(dx + nx * 0.05, dy + ny * 0.05, top - 1.0);
          const rotY = Math.atan2(ny, nx);
          roofProps.kits.push(r2(gx), r2(gy), r2(gz), 2, r2(rotY), 1);
        }
      }
    }
  });
  return { buildings: count, shopWalls, realShops, roof: roofProps };
}
