// Things to do on foot: buy food at a street stall, play gully cricket on a side street, fly a
// kite in a park or by a lake. Activities.tsx finds the nearest one in reach for the E prompt;
// starting one freezes the player (input.frozen) until it ends.
//
// Spots come from the map, not from anyone's knowledge of where people play: cricket on the
// side street nearest each park, kites in each park and on the road by each named lake.

import { create } from "zustand";
import { inside, type CityMap } from "../map/cityMap";
import { input } from "../input";

/** What a food stall sells. TODO-VERIFY: menus and prices from a walk round Sitabuldi; tarri poha
 * (poha with a spicy gravy) is the one Nagpur speciality here. Prices are in game coins. */
export interface Food {
  id: string;
  name: string;
  price: number;
  /** Seconds of extra running speed it gives. */
  energyS: number;
}

export const FOODS: Record<string, Food> = {
  chai: { id: "chai", name: "Cutting chai", price: 5, energyS: 30 },
  samosa: { id: "samosa", name: "Samosa", price: 10, energyS: 45 },
  poha: { id: "poha", name: "Tarri poha", price: 15, energyS: 60 },
  panipuri: { id: "panipuri", name: "Pani puri", price: 15, energyS: 45 },
  santra: { id: "santra", name: "Santra (orange)", price: 10, energyS: 40 },
  banana: { id: "banana", name: "Bananas", price: 5, energyS: 30 },
  // Sit-down food from restaurants and sweet shops (P4). TODO-VERIFY: Saoji and varhadi thali are
  // Nagpur specialities; names/prices are a guess until checked.
  thali: { id: "thali", name: "Saoji thali", price: 40, energyS: 110 },
  sweets: { id: "sweets", name: "Sweets", price: 20, energyS: 35 },
};

/** Stall kinds (vendorModels.ts) and their menus; vegetable sellers (3) don't sell food. */
export const MENUS: Record<number, { name: string; foods: string[] }> = {
  0: { name: "fruit cart", foods: ["santra", "banana"] },
  1: { name: "chai and snacks cart", foods: ["chai", "samosa", "poha"] },
  2: { name: "pani puri stall", foods: ["panipuri"] },
};

export interface Spot {
  id: string;
  kind: "cricket" | "kite";
  x: number;
  z: number;
  /** Along the street (cricket): the pitch runs this way. */
  heading: number;
  name: string;
  /** Kites: the wind directions with open sky (found by ActivitiesView's checks). */
  winds?: number[];
}

export type Running = { kind: "food"; stall: number } | { kind: "cricket" | "kite"; spot: Spot } | { kind: "shop"; shop: import("./shopsData").Shop };

export const useActivity = create<{
  /** The activity in reach, for the prompt ("buy food at the chai cart"). */
  near?: { id: string; label: string; start: () => void };
  running?: Running;
}>(() => ({}));

export function startActivity(r: Running) {
  input.frozen = true;
  useActivity.setState({ running: r, near: undefined });
}

export function endActivity() {
  input.frozen = false;
  useActivity.setState({ running: undefined });
}

/** Energy from food: running is faster until this time (performance.now() ms). */
export const energy = { until: 0 };

const MAX_SPOTS = 24;
/** Spots closer than this (m) to one already chosen are dropped. */
const SPOT_GAP_M = 250;
const MIN_PARK_M2 = 2500;
const METRO_CLEAR_M = 30;

/** Cricket and kite spots for a city (pure: tested). */
export function makeSpots(map: CityMap): Spot[] {
  const spots: Spot[] = [];
  const add = (s: Spot, gap = SPOT_GAP_M) => {
    if (spots.filter((o) => o.kind === s.kind).length >= MAX_SPOTS) return;
    if (spots.some((o) => o.kind === s.kind && Math.hypot(o.x - s.x, o.z - s.z) < gap)) return;
    // Not under the Metro's viaduct (its deck has no collider for the checks in ActivitiesView).
    if (metroDistance(map, s.x, s.z) < METRO_CLEAR_M) return;
    spots.push(s);
  };
  const minor = (h: string | undefined) => h === "residential" || h === "service" || h === "living_street" || h === "unclassified";

  // Always something near the start (Zero Mile): side streets round it, a few to choose from
  // (ActivitiesView drops any with something in the way).
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const home = map.router?.nearest(140 * Math.sin(a), 140 * Math.cos(a), 150, minor);
    if (!home) continue;
    const h = map.router!.headingAt(home.edge, home.s);
    const [x, z] = home.point;
    add({ id: `cricket:home${k}`, kind: "cricket", x, z, heading: h, name: "near Zero Mile" }, 60);
    add({ id: `kite:home${k}`, kind: "kite", x: x + 10 * Math.cos(h), z: z - 10 * Math.sin(h), heading: 0, name: "near Zero Mile" }, 60);
  }
  // Parks, biggest first: a kite in the middle (if it's inside the park), cricket on the
  // nearest side street.
  const parks = map.park
    .map((r) => ({ r, ...centroid(r) }))
    .filter((p) => p.area >= MIN_PARK_M2)
    .sort((a, b) => b.area - a.area);
  for (const p of parks) {
    const label = map.labels.find((l) => l.kind === "park" && Math.hypot(l.x - p.x, l.z - p.z) < 200);
    const name = label?.name ?? "the park";
    if (inside(map.park, p.x, p.z)) add({ id: `kite:${Math.round(p.x)},${Math.round(p.z)}`, kind: "kite", x: p.x, z: p.z, heading: 0, name });
    const road = map.router?.nearest(p.x, p.z, 250, minor);
    if (road)
      add({
        id: `cricket:${Math.round(road.point[0])},${Math.round(road.point[1])}`,
        kind: "cricket",
        x: road.point[0],
        z: road.point[1],
        heading: map.router!.headingAt(road.edge, road.s),
        name: `near ${name}`,
      });
  }
  // Named lakes: kites from the road beside them.
  for (const l of map.labels.filter((l) => l.kind === "water")) {
    const road = map.router?.nearest(l.x, l.z, 400);
    if (road) add({ id: `kite:${Math.round(road.point[0])},${Math.round(road.point[1])}`, kind: "kite", x: road.point[0], z: road.point[1], heading: 0, name: `by ${l.name}` });
  }
  return spots;
}

/** Metres from the nearest Metro track (Infinity without one). */
function metroDistance(map: CityMap, x: number, z: number) {
  let best = Infinity;
  for (const t of map.metro)
    for (let i = 2; i < t.pts.length; i += 2) {
      const ax = t.pts[i - 2],
        az = t.pts[i - 1],
        bx = t.pts[i],
        bz = t.pts[i + 1];
      const dx = bx - ax,
        dz = bz - az;
      const L = dx * dx + dz * dz;
      const u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
      best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u));
    }
  return best;
}

function centroid(r: number[]) {
  let a = 0,
    cx = 0,
    cz = 0;
  const n = r.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const f = r[2 * j] * r[2 * i + 1] - r[2 * i] * r[2 * j + 1];
    a += f;
    cx += (r[2 * j] + r[2 * i]) * f;
    cz += (r[2 * j + 1] + r[2 * i + 1]) * f;
  }
  return a ? { x: cx / (3 * a), z: cz / (3 * a), area: Math.abs(a / 2) } : { x: r[0], z: r[1], area: 0 };
}

/** Food stalls, flat [x, z, heading, kind] (ActivitiesView fills it from props.json). */
export const foodStalls: { list: number[] } = { list: [] };

/** The nearest food stall to (x, z), optionally skipping those that sell only `skip` foods. */
export function nearestStall(x: number, z: number, accept: (kind: number) => boolean = () => true) {
  const l = foodStalls.list;
  let best: { x: number; z: number; kind: number; d: number } | undefined;
  for (let k = 0; k < l.length; k += 4) {
    if (!accept(l[k + 3])) continue;
    const d = Math.hypot(l[k] - x, l[k + 1] - z);
    if (!best || d < best.d) best = { x: l[k], z: l[k + 1], kind: l[k + 3], d };
  }
  return best;
}

/** Told of everything eaten (challenges.ts's food trail listens). */
export const ateListeners = new Set<(food: string) => void>();
