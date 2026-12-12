// The five challenges, started from the phone. Each is a list of targets on the map (reached in
// order, or in any order for the sightseeing one), maybe a time limit, and a reward in coins.
// Destinations come from the map's places, so the same challenges work in any area; with no
// place at the right distance, a road somewhere does.
//
// Pure (tested): ChallengeView.tsx moves it along, draws the beacons and steers the GPS.

import { create } from "zustand";
import { allLabels, type CityMap, type Label } from "../map/cityMap";
import { FOODS, MENUS } from "./activities";

export type ChallengeId = "trial" | "checkpoints" | "chai" | "sights" | "food";

export const CHALLENGES: { id: ChallengeId; icon: string; title: string; blurb: string }[] = [
  { id: "trial", icon: "⏱️", title: "Time trial", blurb: "Race to a place across town. Take a vehicle: beat the par time for a bonus." },
  { id: "checkpoints", icon: "🏁", title: "Checkpoint run", blurb: "Ride through six checkpoints in order before the clock runs out." },
  { id: "chai", icon: "☕", title: "Chai delivery", blurb: "Pick up an order at a chai cart and get it there while it's hot. Faster means a bigger tip." },
  { id: "sights", icon: "📷", title: "Sightseeing", blurb: "Photograph three sights with the phone's camera: get close, then open Camera." },
  { id: "food", icon: "🍊", title: "Food trail", blurb: "Eat three different things from the street stalls." },
];

export interface Target {
  x: number;
  z: number;
  name: string;
  /** Within this (m) counts as reached. */
  radius: number;
}

export interface Run {
  id: ChallengeId;
  title: string;
  targets: Target[];
  done: boolean[];
  /** Targets must be reached in order (else any order, ticked by photos for sightseeing). */
  ordered: boolean;
  /** Seconds so far, and the limit (from `clockFrom`: the chai is timed from the pickup). */
  t: number;
  limit?: number;
  clockFrom: number;
  /** Seconds that earn the bonus (time trial). */
  par?: number;
  /** Food trail: different foods eaten so far. */
  ate?: string[];
  state: "running" | "won" | "failed";
}

export const useChallenge = create<{ run?: Run }>(() => ({}));

const FOOD_NEEDED = 3;
const SIGHTS = 3;
/** Rough average speeds (m/s) for time limits: riding through town with traffic, a par time. */
const RIDE_MS = 7;
const PAR_MS = 9;

type Router = NonNullable<CityMap["router"]>;

/** A place between min and max metres away by road, preferring lakes and landmarks. */
export function pickPlace(
  map: CityMap,
  x: number,
  z: number,
  min: number,
  max: number,
  rand: () => number,
  kinds: Label["kind"][] = ["landmark", "water", "park", "station", "area"],
): Label | undefined {
  const seen = new Set<string>();
  const pool = allLabels(map)
    .filter((l) => kinds.includes(l.kind) && !seen.has(l.name) && seen.add(l.name))
    .filter((l) => {
      const d = Math.hypot(l.x - x, l.z - z);
      return d >= min && d <= max;
    });
  const rank = (l: Label) => kinds.indexOf(l.kind) + rand() * 2;
  pool.sort((a, b) => rank(a) - rank(b));
  if (pool.length) return pool[0];
  // Nothing named at that distance: somewhere on the roads.
  for (let k = 0; k < 40 && map.router; k++) {
    const p = map.router.somewhere(rand);
    if (p && Math.hypot(p[0] - x, p[1] - z) >= min && Math.hypot(p[0] - x, p[1] - z) <= max) return { name: "the marked spot", kind: "area", x: p[0], z: p[1] };
  }
  return undefined;
}

function routeLength(router: Router | undefined, x: number, z: number, to: { x: number; z: number }) {
  return router?.route([x, z], [to.x, to.z], "drive")?.length ?? Math.hypot(to.x - x, to.z - z) * 1.4;
}

/** Sets up a challenge from where the player is: a Run, or why it can't start here. */
export function setupChallenge(id: ChallengeId, map: CityMap, x: number, z: number, rand: () => number, stall?: { x: number; z: number }): Run | string {
  const title = CHALLENGES.find((c) => c.id === id)!.title;
  const base = { id, title, t: 0, clockFrom: 0, state: "running" as const };
  switch (id) {
    case "trial": {
      const to = pickPlace(map, x, z, 1200, 3500, rand, ["water", "landmark", "park", "station", "area"]);
      if (!to) return "There's nowhere far enough away to race to from here.";
      const len = routeLength(map.router, x, z, to);
      const par = Math.round(len / PAR_MS);
      return { ...base, targets: [{ x: to.x, z: to.z, name: to.name, radius: 25 }], done: [false], ordered: true, par, limit: Math.round(par * 2.2) };
    }
    case "checkpoints": {
      const to = pickPlace(map, x, z, 900, 2200, rand);
      const route = to && map.router?.route([x, z], [to.x, to.z], "drive");
      if (!to || !route || route.length < 600) return "No good road for a checkpoint run from here.";
      const targets: Target[] = [];
      for (let k = 1; k <= 6; k++) {
        const s = (route.length * k) / 6;
        let i = 1;
        while (i < route.along.length - 1 && route.along[i] < s) i++;
        const [px, pz] = route.points[i];
        targets.push({ x: px, z: pz, name: k === 6 ? to.name : `checkpoint ${k}`, radius: 14 });
      }
      return { ...base, targets, done: targets.map(() => false), ordered: true, limit: Math.round(route.length / RIDE_MS + 30) };
    }
    case "chai": {
      if (!stall) return "No chai cart nearby to take an order from.";
      const to = pickPlace(map, stall.x, stall.z, 500, 1600, rand, ["area", "park", "landmark", "station", "water"]);
      if (!to) return "Nowhere to deliver to from here.";
      const len = routeLength(map.router, stall.x, stall.z, to);
      return {
        ...base,
        targets: [
          { x: stall.x, z: stall.z, name: "the chai cart", radius: 5 },
          { x: to.x, z: to.z, name: to.name, radius: 25 },
        ],
        done: [false, false],
        ordered: true,
        limit: Math.round(len / RIDE_MS + 45),
        clockFrom: 1,
      };
    }
    case "sights": {
      const seen = new Set<string>();
      const sights = map.labels
        .filter((l) => l.kind !== "area" && !seen.has(l.name) && seen.add(l.name))
        .map((l) => ({ l, d: Math.hypot(l.x - x, l.z - z) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, SIGHTS);
      if (sights.length < SIGHTS) return "Not enough sights round here.";
      const targets = sights.map(({ l }) => ({ x: l.x, z: l.z, name: l.name, radius: l.kind === "water" || l.kind === "park" ? 150 : 70 }));
      return { ...base, targets, done: targets.map(() => false), ordered: false };
    }
    case "food":
      return { ...base, targets: [], done: [], ordered: false, ate: [] };
  }
}

export type Event = { kind: "reached"; index: number } | { kind: "won" } | { kind: "failed"; why: string };

/** Moves a run on by dt seconds with the player at (x, z). */
export function stepChallenge(run: Run, x: number, z: number, dt: number): Event[] {
  if (run.state !== "running") return [];
  const out: Event[] = [];
  const clocked = run.clockFrom === 0 || run.done[run.clockFrom - 1];
  if (clocked) run.t += dt;
  if (run.ordered) {
    const i = run.done.indexOf(false);
    const t = run.targets[i];
    if (t && Math.hypot(t.x - x, t.z - z) <= t.radius) {
      run.done[i] = true;
      out.push({ kind: "reached", index: i });
      if (!run.done.includes(false)) {
        run.state = "won";
        out.push({ kind: "won" });
        return out;
      }
    }
  }
  if (run.limit !== undefined && clocked && run.t > run.limit) {
    run.state = "failed";
    out.push({ kind: "failed", why: "Out of time" });
  }
  return out;
}

/** A photo taken at (x, z): ticks the sights in range. */
export function photoTaken(run: Run, x: number, z: number): Event[] {
  if (run.id !== "sights" || run.state !== "running") return [];
  const out: Event[] = [];
  run.targets.forEach((t, i) => {
    if (!run.done[i] && Math.hypot(t.x - x, t.z - z) <= t.radius) {
      run.done[i] = true;
      out.push({ kind: "reached", index: i });
    }
  });
  if (out.length && !run.done.includes(false)) {
    run.state = "won";
    out.push({ kind: "won" });
  }
  return out;
}

export function foodEaten(run: Run, food: string): Event[] {
  if (run.id !== "food" || run.state !== "running" || !run.ate || run.ate.includes(food)) return [];
  run.ate.push(food);
  if (run.ate.length < FOOD_NEEDED) return [{ kind: "reached", index: run.ate.length - 1 }];
  run.state = "won";
  return [{ kind: "won" }];
}

/** Stall kinds selling something the food trail hasn't had yet. */
export const untried = (run: Run) => (kind: number) => !!MENUS[kind]?.foods.some((f) => !run.ate?.includes(f));

/** Coins for a won run, and the line that goes with them. */
export function reward(run: Run): { coins: number; why: string } {
  const left = run.limit !== undefined ? Math.max(0, run.limit - run.t) : 0;
  switch (run.id) {
    case "trial":
      return run.par !== undefined && run.t <= run.par ? { coins: 60, why: `under par at ${formatTime(run.t)}` } : { coins: 30, why: `there in ${formatTime(run.t)}` };
    case "checkpoints":
      return { coins: 40 + Math.min(40, Math.round(left * 2)), why: `${formatTime(left)} to spare` };
    case "chai":
      return { coins: 30 + Math.min(30, Math.round(left / 2)), why: left > 30 ? "still hot, a good tip" : "delivered" };
    case "sights":
      return { coins: 60, why: "three sights photographed" };
    case "food":
      return { coins: 30, why: `${run.ate?.map((f) => FOODS[f].name).join(", ")}` };
  }
}

/** What to do next, for the HUD. */
export function goal(run: Run): string {
  if (run.id === "food") return `Eat ${FOOD_NEEDED - (run.ate?.length ?? 0)} more different things from street stalls`;
  if (run.id === "sights") {
    const left = run.targets.filter((_, i) => !run.done[i]).map((t) => t.name);
    return `Photograph: ${left.join(", ")} (get close, then Phone › Camera)`;
  }
  const i = run.done.indexOf(false);
  const t = run.targets[i];
  if (!t) return "";
  if (run.id === "chai") return i === 0 ? "Pick up the order at the chai cart" : `Deliver the chai to ${t.name}`;
  if (run.id === "checkpoints") return `Checkpoint ${i + 1} of ${run.targets.length}`;
  return `Get to ${t.name}`;
}

export const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
