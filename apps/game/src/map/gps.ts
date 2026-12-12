// The waypoint and the route to it. Set from the pause map or the phone; followed four times a
// second (ui/Minimap.tsx): progress along the route, a new route if the player strays from it,
// and "arrived" at the end.

import { create } from "zustand";
import { useGame } from "../store";
import { DEBUG_AT_START } from "../debug";
import { progress, type Route } from "./route";
import type { CityMap } from "./cityMap";

/** Stray this far (m) from the route and it's planned again (at most every REROUTE_S). */
const OFF_ROUTE_M = 30;
const REROUTE_S = 2;
/** Within this (m) of the waypoint, you've arrived. */
export const ARRIVED_M = 25;

export interface GpsState {
  target?: { x: number; z: number; name: string };
  route?: Route;
  /** Distance left (m) and the next turn, while following a route. */
  remaining?: number;
  next?: { dir: "left" | "right" | "uturn"; in: number };
  along: number;
  arrived: boolean;
  /** The waypoint is off the roads, or can't be reached by road. */
  noRoute: boolean;
}

export const useGps = create<GpsState>(() => ({ along: 0, arrived: false, noRoute: false }));
if (typeof window !== "undefined" && DEBUG_AT_START) (window as unknown as { nagariGps: typeof useGps }).nagariGps = useGps;

let lastPlan = 0;
let seg = 0;

export function setWaypoint(target: { x: number; z: number; name: string }) {
  useGps.setState({ target, route: undefined, remaining: undefined, next: undefined, along: 0, arrived: false, noRoute: false });
  lastPlan = 0;
}

export function clearWaypoint() {
  useGps.setState({ target: undefined, route: undefined, remaining: undefined, next: undefined, along: 0, arrived: false, noRoute: false });
}

/** Call a few times a second with the player's position. */
export function followRoute(map: CityMap, x: number, z: number, now = performance.now() / 1000) {
  const s = useGps.getState();
  if (!s.target || s.arrived) return;
  if (Math.hypot(s.target.x - x, s.target.z - z) < ARRIVED_M) {
    useGps.setState({ arrived: true, remaining: 0, next: undefined });
    return;
  }
  const mode = useGame.getState().mode === "drive" ? "drive" : "walk";
  let route = s.route;
  let p = route && progress(route, x, z, seg);
  if ((!route || !p || p.off > OFF_ROUTE_M) && now - lastPlan > REROUTE_S && map.router) {
    lastPlan = now;
    route = map.router.route([x, z], [s.target.x, s.target.z], mode);
    seg = 0;
    p = route && progress(route, x, z, 0);
    useGps.setState({ route, noRoute: !route });
  }
  if (!route || !p) return;
  seg = p.seg;
  useGps.setState({ remaining: p.remaining, next: p.next, along: p.along });
}

/** "350 m", "1.2 km". */
export function formatDistance(m: number) {
  return m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`;
}
