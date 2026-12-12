// The player's Metro journey (Phase 2 P3): the station in reach, the ticket menu, and a ride in
// progress. ui/MetroView draws the menu and the ride overlay; MetroRide (in the Canvas) flies the
// camera along the track. Fares are paid from coins (game/progress).

import { create } from "zustand";
import { cityFile } from "../world/cityData";
import { input } from "../input";
import { teleportPlayer } from "../player/LocalPlayer";
import { spend, toast } from "./progress";
import { fareFor, pathLength, ridePath, type Station, stationsOf } from "./metroTransport";
import { LINE_SPEED } from "../world/metro/track";

export interface Ride {
  from: Station;
  to: Station;
  path: [number, number, number][];
  /** Seconds the glide takes (capped) and how far along it is. */
  duration: number;
  t: number;
}

export const useMetro = create<{
  /** A station within reach, for the E prompt. */
  near?: Station;
  /** The ticket menu is open at this station. */
  menuAt?: Station;
  ride?: Ride;
}>(() => ({}));

let stationsByArea = new Map<string, Promise<Station[]>>();

export function loadStations(area: string): Promise<Station[]> {
  let p = stationsByArea.get(area);
  if (!p) {
    p = cityFile(area, "metro.json")
      .then((m) => stationsOf(m))
      .catch(() => []);
    stationsByArea.set(area, p);
  }
  return p;
}

export const openMetro = (station: Station) => useMetro.setState({ menuAt: station, near: undefined });
export const closeMetro = () => useMetro.setState({ menuAt: undefined });

/** The fastest the ride glide runs through, so a long trip doesn't take minutes. */
const MAX_RIDE_S = 16;
const MIN_RIDE_S = 4;

/** Buy a ticket from `from` to `to` and travel. mode "fast" teleports; "ride" glides the camera. */
export function travel(area: string, metroFile: Parameters<typeof ridePath>[0], from: Station, to: Station, mode: "ride" | "fast") {
  if (from.name === to.name) return;
  const fare = fareFor(from, to);
  if (!spend(fare)) {
    toast("Not enough coins for the ticket");
    return;
  }
  useMetro.setState({ menuAt: undefined });
  if (mode === "fast") {
    arrive(to, fare);
    return;
  }
  const path = ridePath(metroFile, from, to);
  const realLen = pathLength(path);
  const duration = Math.max(MIN_RIDE_S, Math.min(MAX_RIDE_S, realLen / LINE_SPEED));
  input.frozen = true;
  useMetro.setState({ ride: { from, to, path, duration, t: 0 } });
}

/** End a ride (finished or skipped): drop the player at the destination and refund nothing. */
export function arrive(to: Station, fare?: number) {
  input.frozen = false;
  useMetro.setState({ ride: undefined, menuAt: undefined });
  teleportPlayer(to.x, to.z);
  toast(`Arrived at ${to.name}${fare ? ` (ticket ${fare} coins)` : ""}`);
}
