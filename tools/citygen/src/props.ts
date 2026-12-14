// Street dressing: street lights along main roads, utility poles with overhead wires along side
// streets, and trees. OSM maps neither around Zero Mile.
// Trees follow ESA WorldCover (10 m): dense where it sees tree cover, sparse on grass and bare
// ground, plus street trees along footpaths; parks are planted densely. Individual trees and all
// lamps are placed by rule, not where real ones stand. Written to props.json; the game
// instances them and drops each onto the ground with a raycast.

import { PointGrid } from "./geom/pointGrid.ts";
import type { Landmark } from "./areas.ts";
import type { Projection, XY } from "./geo.ts";
import { LandCover, type LandcoverMeta, landcoverSampler } from "./fetch-landcover.ts";
import { intersect, pointInRegion, type Region, regionFromRings, toPolygons, union } from "./geom/poly.ts";
import type { Footprint } from "./buildings.ts";
import { isRaised, type RoadNetwork } from "./roads/network.ts";

const S = 100; // Region coordinates are centimetres

const LAMP_SPACING_M = 30;
const LAMP_STREETS = new Set(["trunk", "primary", "secondary", "tertiary"]);
/** Lamps stay this far from junction centres (signals and turning traffic). */
const LAMP_JUNCTION_CLEAR_M = 14;
/** Medians at least this wide get a double-armed lamp instead of kerbside ones. */
const LAMP_MEDIAN_MIN_M = 0.8;

/** Overhead power lines run along side streets; main roads mostly have theirs underground. */
const POLE_STREETS = new Set(["tertiary", "unclassified", "residential", "living_street"]);
/** Street vendors set up by the footpaths of these, most where there are shops. */
const VENDOR_STREETS = new Set(["trunk", "primary", "secondary", "tertiary"]);
const VENDOR_SPACING_M = 7;
const VENDOR_SHOP_REACH_M = 25;
/** Clear of junction mouths and crossings. */
const VENDOR_JUNCTION_CLEAR_M = 10;
/** Parked vehicles line these, off the carriageway: on the shoulder or a shop's forecourt. */
const PARK_STREETS = new Set(["secondary", "tertiary", "unclassified", "residential", "living_street"]);
const PARK_JUNCTION_CLEAR_M = 14;
/** Half-sizes (length, width) of what's parked, with a little room round each. */
const PARKED_HALF: Record<number, [number, number]> = { 0: [2.2, 0.95], 1: [1.45, 0.75], 2: [1.05, 0.4], 3: [1.0, 0.4] };
const POLE_SPACING_M = 35;
/** Poles further apart than this (a gap where one couldn't stand) get no wire between them. */
const WIRE_MAX_M = 75;
/** Longest span added between chains (across junctions). */
const JOIN_MAX_M = 45;

const STREET_TREE_STREETS = new Set(["secondary", "tertiary", "unclassified", "residential", "living_street"]);
const STREET_TREE_SPACING_M = 14;

/** Cell flags in the 1 m mask. */
const PAVED = 1, BUILT = 2, WATER = 4, PARK = 8, RESERVED = 16, ROAD = 32;

/** A 1 m raster of what covers the ground, for cheap clearance checks. */
class Mask {
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;
  constructor(readonly rect: { minX: number; maxX: number; minY: number; maxY: number }) {
    this.w = Math.ceil(rect.maxX - rect.minX);
    this.h = Math.ceil(rect.maxY - rect.minY);
    this.cells = new Uint8Array(this.w * this.h);
  }

  /** Fills rings (even-odd, so holes stay empty) by scanline at cell centres. */
  fillRings(rings: XY[][], flag: number) {
    for (let j = 0; j < this.h; j++) {
      const y = this.rect.minY + j + 0.5;
      const xs: number[] = [];
      for (const r of rings)
        for (let k = 0; k < r.length; k++) {
          const a = r[k], b = r[(k + 1) % r.length];
          if (a[1] <= y !== b[1] <= y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil(xs[k] - this.rect.minX - 0.5));
        const i1 = Math.min(this.w - 1, Math.floor(xs[k + 1] - this.rect.minX - 0.5));
        for (let i = i0; i <= i1; i++) this.cells[j * this.w + i] |= flag;
      }
    }
  }

  fillRegion(r: Region, flag: number) {
    this.fillRings(r.map((path) => path.map((p) => [p.x / S, p.y / S] as XY)), flag);
  }

  at(x: number, y: number): number {
    const i = Math.floor(x - this.rect.minX), j = Math.floor(y - this.rect.minY);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return 0xff;
    return this.cells[j * this.w + i];
  }

  /** True if no cell within `r` metres has any of `flags`. */
  clear(x: number, y: number, r: number, flags: number): boolean {
    const n = Math.ceil(r);
    for (let dj = -n; dj <= n; dj++)
      for (let di = -n; di <= n; di++) if (di * di + dj * dj <= r * r + 0.5 && this.at(x + di, y + dj) & flags) return false;
    return true;
  }
}

/** Deterministic 0..1 from two integers and a salt. */
function rand(i: number, j: number, salt: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface Props {
  /** Flat [x, z, scale, variant] per tree, game coordinates (x east, z = -north). */
  trees: number[];
  /** Flat [x, z, heading, arms] per lamp: heading is the three.js rotation.y that turns the arm (+x) over the road; arms 1 or 2. */
  lamps: number[];
  /** Flat [x, z, heading] per utility pole: heading is the rotation.y of its cross-arm (along the street). */
  poles: number[];
  /** Flat [a, b] pole indices joined by overhead wires. */
  wires: number[];
  /** Flat [x, z, heading, kind] per street vendor: heading turns the cart's front (-z) to the road; kind 0 fruit cart, 1 chai and snacks, 2 pani puri, 3 vegetables on a sheet. */
  vendors: number[];
  /**
   * Flat [x, z, heading, kind] per parked vehicle: heading turns the model's front (-z) the way
   * it points; kind 0 car, 1 auto, 2 motorbike, 3 scooter. The player can take any of them.
   */
  parked: number[];
  /** Rooftop water tanks and stair rooms (buildings.ts RoofProps). */
  tanks?: number[];
  stairs?: number[];
  /** Flat [x, z, heading, width] per speed bump — yellow-black hump on the carriageway (plan R5). */
  speedBumps?: number[];
  /** Flat [x, z, heading] per bus stop shelter position (plan R5). */
  busStops?: number[];
}

/** Points every `step` metres along a polyline, with the direction there. */
function along(pts: XY[], step: number, start: number): { p: XY; dir: XY }[] {
  const out: { p: XY; dir: XY }[] = [];
  let next = start;
  let walked = 0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], b = pts[k + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const dir: XY = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    while (next <= walked + len) {
      const t = next - walked;
      out.push({ p: [a[0] + dir[0] * t, a[1] + dir[1] * t], dir });
      next += step;
    }
    walked += len;
  }
  return out;
}

export function placeProps(
  net: RoadNetwork,
  regions: { paved: Region; median: Region; carriageway: Region },
  footprints: Footprint[],
  cover: { park: Region; water: Region },
  rect: { minX: number; maxX: number; minY: number; maxY: number },
  landmarks: Landmark[],
  landcover?: { meta: LandcoverMeta; grid: Uint8Array; proj: Projection },
): Props {
  /** WorldCover class at a local point, or undefined without land cover data. */
  const coverAt = landcover ? landcoverSampler(landcover, landcover.proj) : undefined;
  const mask = new Mask(rect);
  mask.fillRegion(regions.paved, PAVED);
  mask.fillRegion(regions.median, PAVED);
  mask.fillRegion(regions.carriageway, ROAD);
  mask.fillRegion(cover.water, WATER);
  mask.fillRegion(cover.park, PARK);
  mask.fillRings(footprints.flatMap((f) => f.polys.map((p) => p.outer)), BUILT);
  for (const l of landmarks) {
    const ring: XY[] = Array.from({ length: 24 }, (_, k) => [l.x + (l.radiusM + 1) * Math.cos((k / 24) * 2 * Math.PI), l.y + (l.radiusM + 1) * Math.sin((k / 24) * 2 * Math.PI)]);
    mask.fillRings([ring], RESERVED);
  }
  // Exact, for the few hundred lamps and poles: the 1 m mask misses slivers of road.
  const onRoad = (p: XY) => [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([dx, dy]) => pointInRegion([p[0] + dx, p[1] + dy], regions.carriageway));
  const inside = (p: XY) => p[0] >= rect.minX && p[0] < rect.maxX && p[1] >= rect.minY && p[1] < rect.maxY;
  const junctions = PointGrid.of([...net.nodes.values()].filter((n) => new Set(n.edges).size >= 3).map((n) => n.p));
  const nearJunction = (p: XY) => junctions.near(p, LAMP_JUNCTION_CLEAR_M);
  const r2 = (v: number) => Math.round(v * 100) / 100;

  // --- street lights ---
  const lamps: number[] = [];
  const lampAt = new PointGrid();
  const addLamp = (p: XY, heading: number, arms: number) => {
    if (!inside(p) || lampAt.near(p, LAMP_SPACING_M / 3)) return;
    lampAt.push(p);
    // Game coordinates: z = -north.
    lamps.push(r2(p[0]), r2(-p[1]), r2(heading), arms);
  };
  const lampEdges = net.edges.filter((e) => e.p.drivable && LAMP_STREETS.has(e.p.highway) && !isRaised(e));
  for (const e of lampEdges) {
    const oneway = e.p.lanesBwd === 0;
    for (const { p, dir } of along(e.pts, LAMP_SPACING_M, LAMP_SPACING_M / 2)) {
      if (nearJunction(p)) continue;
      const left: XY = [-dir[1], dir[0]];
      // rotation.y turns +x to (cos, 0, -sin): towards local (east, north) = (cos, sin).
      const angle = (v: XY) => Math.atan2(v[1], v[0]);
      if (e.p.median >= LAMP_MEDIAN_MIN_M) {
        addLamp(p, angle(left), 2);
        continue;
      }
      // Kerbside, on the footpath half a metre from the kerb, arm reaching over the road. One-way
      // carriageways (one half of a divided road) light from their left (kerb) side.
      const sides = oneway ? [1] : e.p.highway === "tertiary" ? [1] : [1, -1];
      for (const side of sides) {
        const off = e.p.width / 2 + 0.5;
        const q: XY = [p[0] + left[0] * off * side, p[1] + left[1] * off * side];
        // Another road can start just past this one's kerb (slip roads, parallel service roads).
        if (mask.at(q[0], q[1]) & (BUILT | WATER | RESERVED) || !mask.clear(q[0], q[1], 0.5, ROAD) || onRoad(q)) continue;
        addLamp(q, angle([-left[0] * side, -left[1] * side]), 1);
      }
    }
  }

  // --- utility poles and wires, along one side of each side street ---
  const poles: number[] = [];
  const wires: number[] = [];
  const poleAt = new PointGrid();
  for (const e of net.edges) {
    if (!e.p.drivable || !POLE_STREETS.has(e.p.highway) || isRaised(e)) continue;
    let prev = -1;
    let prevAt: XY | undefined;
    for (const { p, dir } of along(e.pts, POLE_SPACING_M, 8)) {
      const left: XY = [-dir[1], dir[0]];
      // On the outer edge of the footpath, or just off the road where there is none.
      const off = e.p.width / 2 + (e.p.footLeft > 0 ? e.p.footLeft - 0.3 : 0.8);
      const q: XY = [p[0] + left[0] * off, p[1] + left[1] * off];
      const ok =
        inside(q) &&
        !(mask.at(q[0], q[1]) & (BUILT | WATER | RESERVED)) &&
        mask.clear(q[0], q[1], 0.4, ROAD) &&
        !onRoad(q) &&
        !lampAt.near(q, 4) &&
        !poleAt.near(q, 10);
      if (!ok) continue;
      const idx = poleAt.length;
      poleAt.push(q);
      poles.push(r2(q[0]), r2(-q[1]), r2(Math.atan2(dir[1], dir[0])));
      if (prev >= 0 && prevAt && Math.hypot(prevAt[0] - q[0], prevAt[1] - q[1]) <= WIRE_MAX_M) wires.push(prev, idx);
      prev = idx;
      prevAt = q;
    }
  }

  // Join the chains across junctions: a pole with fewer than two wires takes its nearest
  // neighbour within reach, if the span doesn't pass over a building.
  const degree = new Array(poleAt.length).fill(0);
  const linked = new Set<string>();
  for (let k = 0; k < wires.length; k += 2) {
    degree[wires[k]]++;
    degree[wires[k + 1]]++;
    linked.add(`${wires[k]},${wires[k + 1]}`).add(`${wires[k + 1]},${wires[k]}`);
  }
  const overBuilding = (a: XY, b: XY) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
    for (let t = 1; t < n; t++) if (mask.at(a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n) & BUILT) return true;
    return false;
  };
  for (let i = 0; i < poleAt.length; i++) {
    if (degree[i] >= 2) continue;
    const near = poleAt
      .around(poleAt.get(i), JOIN_MAX_M + 1e-6)
      .map((j) => ({ j, d: Math.hypot(poleAt.get(j)[0] - poleAt.get(i)[0], poleAt.get(j)[1] - poleAt.get(i)[1]) }))
      .filter(({ j, d }) => j !== i && d <= JOIN_MAX_M && degree[j] < 3 && !linked.has(`${i},${j}`))
      .sort((a, b) => a.d - b.d);
    for (const { j } of near) {
      if (degree[i] >= 2) break;
      if (overBuilding(poleAt.get(i), poleAt.get(j))) continue;
      wires.push(i, j);
      linked.add(`${i},${j}`).add(`${j},${i}`);
      degree[i]++;
      degree[j]++;
    }
  }

  // --- street vendors, by the footpaths of busy streets ---
  const vendors: number[] = [];
  const vendorAt = new PointGrid();
  const shopCentres = footprints.filter((f) => f.commercial).map((f) => {
    const pts = f.polys.flatMap((p) => p.outer);
    return [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length] as XY;
  });
  const shopGrid = new Map<string, XY[]>();
  for (const c of shopCentres) {
    const k = `${Math.floor(c[0] / 25)},${Math.floor(c[1] / 25)}`;
    shopGrid.set(k, [...(shopGrid.get(k) ?? []), c]);
  }
  const nearShops = (p: XY) => {
    const [i, j] = [Math.floor(p[0] / 25), Math.floor(p[1] / 25)];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const q of shopGrid.get(`${i + di},${j + dj}`) ?? []) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < VENDOR_SHOP_REACH_M) return true;
    return false;
  };
  const crowded = (p: XY) =>
    vendorAt.near(p, VENDOR_SPACING_M) ||
    lampAt.near(p, 2) ||
    poleAt.near(p, 2) ||
    junctions.near(p, VENDOR_JUNCTION_CLEAR_M);
  let vseed = 7;
  for (const e of net.edges) {
    if (!e.p.drivable || !VENDOR_STREETS.has(e.p.highway) || isRaised(e)) continue;
    for (const { p, dir } of along(e.pts, 22, 9)) {
      const left: XY = [-dir[1], dir[0]];
      for (const side of [1, -1]) {
        vseed++;
        const foot = side > 0 ? e.p.footLeft : e.p.footRight;
        if (foot <= 0) continue;
        const kerb: XY = [p[0] + left[0] * side * (e.p.width / 2), p[1] + left[1] * side * (e.p.width / 2)];
        const keep = nearShops(kerb) ? 0.5 : coverAt?.(kerb) === LandCover.built ? 0.22 : 0.06;
        if (rand(vseed, 3, 11) > keep) continue;
        // Just past the footpath on open ground, or else on a wide footpath's outer edge.
        const spots = [e.p.width / 2 + foot + 0.9, ...(foot >= 2 ? [e.p.width / 2 + foot - 0.5] : [])];
        const q = spots
          .map((off): XY => [p[0] + left[0] * off * side, p[1] + left[1] * off * side])
          .find((c, k) => inside(c) && mask.clear(c[0], c[1], 0.9, (k === 0 ? PAVED : ROAD) | WATER | RESERVED | BUILT) && !crowded(c));
        if (!q) continue;
        vendorAt.push(q);
        // Front (-z) towards the road: rotation.y turns -z to (-sin, 0, -cos) in game axes.
        const toRoad: XY = [-left[0] * side, -left[1] * side];
        const r = rand(vseed, 5, 11);
        const kind = r < 0.35 ? 0 : r < 0.65 ? 1 : r < 0.85 ? 2 : 3;
        vendors.push(r2(q[0]), r2(-q[1]), r2(Math.atan2(-toRoad[0], toRoad[1])), kind);
      }
    }
  }

  // --- parked vehicles: cars and autos along the shoulder, rows of two-wheelers outside shops ---
  const parked: number[] = [];
  const parkedAt = new PointGrid();
  /** Whether a vehicle of half-size (hl, hw) centred at c, pointing along dir, is on open ground. */
  const fits = (c: XY, dir: XY, hl: number, hw: number) => {
    for (let a = -hl; a <= hl + 1e-6; a += hl / Math.max(1, Math.round(hl / 0.7)))
      for (const b of [-hw, 0, hw]) {
        const q: XY = [c[0] + dir[0] * a - dir[1] * b, c[1] + dir[1] * a + dir[0] * b];
        if (!inside(q) || !mask.clear(q[0], q[1], 0.3, PAVED | ROAD | WATER | RESERVED | BUILT)) return false;
      }
    return true;
  };
  const taken = (p: XY, r: number) =>
    parkedAt.near(p, r) ||
    vendorAt.near(p, r + 1.5) ||
    lampAt.near(p, 1.5) ||
    poleAt.near(p, 1.5) ||
    junctions.near(p, PARK_JUNCTION_CLEAR_M);
  const addParked = (c: XY, facing: XY, kind: number) => {
    parkedAt.push(c);
    parked.push(r2(c[0]), r2(-c[1]), r2(Math.atan2(-facing[0], facing[1])), kind);
  };
  let pseed = 31;
  for (const e of net.edges) {
    if (!e.p.drivable || !PARK_STREETS.has(e.p.highway) || isRaised(e)) continue;
    for (const { p, dir } of along(e.pts, 11, 7)) {
      const left: XY = [-dir[1], dir[0]];
      for (const side of [1, -1]) {
        pseed++;
        const edge = e.p.width / 2 + (side > 0 ? e.p.footLeft : e.p.footRight);
        const out: XY = [left[0] * side, left[1] * side];
        const kerb: XY = [p[0] + out[0] * (e.p.width / 2), p[1] + out[1] * (e.p.width / 2)];
        const shops = nearShops(kerb);
        const r = rand(pseed, 3, 13);
        if (shops && r < 0.4) {
          // A row of two-wheelers, nose in towards the shop, slightly angled.
          const n = 2 + Math.floor(rand(pseed, 4, 13) * 4);
          const tilt = 0.45;
          const nose: XY = [out[0] * Math.cos(tilt) + dir[0] * Math.sin(tilt), out[1] * Math.cos(tilt) + dir[1] * Math.sin(tilt)];
          for (let k = 0; k < n; k++) {
            const along = (k - (n - 1) / 2) * 0.9;
            const c: XY = [p[0] + out[0] * (edge + 1.1) + dir[0] * along, p[1] + out[1] * (edge + 1.1) + dir[1] * along];
            const kind = rand(pseed, 10 + k, 13) < 0.55 ? 3 : 2;
            const [hl, hw] = PARKED_HALF[kind];
            if (taken(c, 0.8) || !fits(c, nose, hl, hw)) continue;
            addParked(c, nose, kind);
          }
          continue;
        }
        if (r > (shops ? 0.65 : 0.3)) continue;
        // A car or an auto, parallel to the street, facing the way traffic goes on this side (LHT:
        // the left side runs along the edge's direction).
        const kind = rand(pseed, 5, 13) < (shops ? 0.4 : 0.15) ? 1 : 0;
        const [hl, hw] = PARKED_HALF[kind];
        const c: XY = [p[0] + out[0] * (edge + hw + 0.35), p[1] + out[1] * (edge + hw + 0.35)];
        const facing: XY = side > 0 ? dir : [-dir[0], -dir[1]];
        if (taken(c, hl + 2.5) || !fits(c, facing, hl, hw)) continue;
        addParked(c, facing, kind);
      }
    }
  }

  // --- trees ---
  const trees: number[] = [];
  const treeAt: XY[] = [];
  const grid = new Map<string, XY[]>();
  const key = (p: XY) => `${Math.floor(p[0] / 8)},${Math.floor(p[1] / 8)}`;
  const tooClose = (p: XY, d: number) => {
    const [i, j] = [Math.floor(p[0] / 8), Math.floor(p[1] / 8)];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const q of grid.get(`${i + di},${j + dj}`) ?? []) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < d) return true;
    return (
      lampAt.near(p, 3) ||
      poleAt.near(p, 3) ||
      vendorAt.near(p, 3) ||
      parkedAt.near(p, 3)
    );
  };
  const addTree = (p: XY, seed: number) => {
    treeAt.push(p);
    const k = key(p);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(p);
    trees.push(r2(p[0]), r2(-p[1]), r2(0.75 + 0.6 * rand(seed, 1, 9)), Math.floor(rand(seed, 2, 9) * 4));
  };

  // Street trees, just beyond the footpath.
  let seed = 0;
  for (const e of net.edges) {
    if (!e.p.drivable || !STREET_TREE_STREETS.has(e.p.highway) || isRaised(e)) continue;
    for (const { p, dir } of along(e.pts, STREET_TREE_SPACING_M, 5)) {
      const left: XY = [-dir[1], dir[0]];
      for (const side of [1, -1]) {
        seed++;
        const off = e.p.width / 2 + (side > 0 ? e.p.footLeft : e.p.footRight) + 1.3;
        const q: XY = [p[0] + left[0] * off * side, p[1] + left[1] * off * side];
        // Leafy streets (tree cover in WorldCover) get more street trees.
        const keep = coverAt ? (coverAt(q) === LandCover.tree ? 0.7 : 0.25) : 0.45;
        if (rand(seed, 0, 3) > keep) continue;
        if (!inside(q) || !mask.clear(q[0], q[1], 1, PAVED | WATER | RESERVED) || !mask.clear(q[0], q[1], 2, BUILT) || tooClose(q, 6)) continue;
        addTree(q, seed);
      }
    }
  }

  // On a jittered grid: parks and WorldCover tree cover densely, other open ground sparsely.
  const OPEN = new Set<number>([LandCover.shrub, LandCover.grass, LandCover.crop, LandCover.bare]);
  const passes: [cell: number, keep: number, where: (p: XY, here: number) => boolean][] = [[7, 0.75, (_, here) => (here & PARK) !== 0]];
  if (coverAt) {
    passes.push([7.5, 0.7, (p, here) => !(here & PARK) && coverAt(p) === LandCover.tree]);
    passes.push([16, 0.2, (p, here) => !(here & PARK) && OPEN.has(coverAt(p) ?? 0)]);
  } else passes.push([15, 0.3, (_, here) => !(here & PARK)]);
  for (const [n, [cell, keep, where]] of passes.entries()) {
    const salt = 100 + n * 10;
    for (let x = rect.minX; x < rect.maxX; x += cell)
      for (let y = rect.minY; y < rect.maxY; y += cell) {
        const [i, j] = [Math.round(x / cell), Math.round(y / cell)];
        if (rand(i, j, salt) > keep) continue;
        const p: XY = [x + rand(i, j, salt + 1) * cell, y + rand(i, j, salt + 2) * cell];
        if (!inside(p)) continue;
        if (!where(p, mask.at(p[0], p[1]))) continue;
        if (!mask.clear(p[0], p[1], 1.5, PAVED | WATER | RESERVED) || !mask.clear(p[0], p[1], 2.5, BUILT) || tooClose(p, 5)) continue;
        addTree(p, i * 7919 + j * 104729 + salt);
      }
  }
  // --- speed bumps (plan R5): on residential/living_street roads, 1 per 80 m ---
  const speedBumps: number[] = [];
  const bumpAt = new PointGrid();
  const BUMP_STREETS = new Set(["residential", "living_street"]);
  for (const e of net.edges) {
    if (!e.p.drivable || !BUMP_STREETS.has(e.p.highway) || isRaised(e)) continue;
    for (const { p, dir } of along(e.pts, 80, 40)) {
      if (bumpAt.near(p, 30) || nearJunction(p) || !inside(p)) continue;
      bumpAt.push(p);
      const heading = Math.atan2(-dir[0], dir[1]); // perpendicular to road direction
      speedBumps.push(r2(p[0]), r2(-p[1]), r2(heading), r2(e.p.width * 0.8));
    }
  }

  // --- bus stop shelters (plan R5): along main bus routes, every 350 m ---
  const busStops: number[] = [];
  const busStopAt = new PointGrid();
  const BUS_STOP_STREETS = new Set(["trunk", "primary", "secondary"]);
  for (const e of net.edges) {
    if (!e.p.drivable || !BUS_STOP_STREETS.has(e.p.highway) || isRaised(e)) continue;
    for (const { p, dir } of along(e.pts, 350, 175)) {
      if (busStopAt.near(p, 80) || nearJunction(p) || !inside(p)) continue;
      busStopAt.push(p);
      // Place shelter on the left side of the road (footpath side).
      const left: XY = [-dir[1], dir[0]];
      const off = e.p.width / 2 + (e.p.footLeft > 0 ? e.p.footLeft : 1.5) + 0.5;
      const q: XY = [p[0] + left[0] * off, p[1] + left[1] * off];
      if (!inside(q)) continue;
      const heading = Math.atan2(dir[1], dir[0]);
      busStops.push(r2(q[0]), r2(-q[1]), r2(heading));
    }
  }

  return { trees: dropTreesOnPaving(trees, union(regions.paved, regions.median)), lamps, poles, wires, vendors, parked, speedBumps, busStops };
}

/** Half-side of the square around each trunk that must stay off paving (the m1 test checks it). */
const TRUNK_CLEAR_M = 0.5;

/**
 * Exact pass after the 1 m mask: clips every tree's square against the paving in one go and
 * drops the trees under any overlap (thin slivers of paving that the mask rounds away).
 */
function dropTreesOnPaving(trees: number[], paving: Region): number[] {
  const r = TRUNK_CLEAR_M;
  const rings: [number, number][][] = [];
  for (let k = 0; k < trees.length; k += 4) {
    const [x, y] = [trees[k], -trees[k + 1]];
    rings.push([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
  }
  const hits = toPolygons(intersect(union(regionFromRings(rings)), paving)).flatMap((p) => p.outer);
  if (!hits.length) return trees;
  const out: number[] = [];
  for (let k = 0; k < trees.length; k += 4) {
    const [x, y] = [trees[k], -trees[k + 1]];
    if (hits.some(([hx, hy]) => Math.abs(hx - x) <= r + 0.01 && Math.abs(hy - y) <= r + 0.01)) continue;
    out.push(trees[k], trees[k + 1], trees[k + 2], trees[k + 3]);
  }
  return out;
}

