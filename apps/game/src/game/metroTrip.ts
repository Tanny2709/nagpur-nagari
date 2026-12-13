// The player's Metro journey (Phase 2 P3 / Phase 3.0): the station in reach, the ticket menu,
// and a ride in progress. ui/MetroView draws the menu and the ride overlay; MetroRide (in the
// Canvas) flies the camera along the track. Fares are paid from coins (game/progress).
//
// Phase 3.0: input.frozen mutations replaced with setPlayerCtx for atomic state transitions.

import { create } from "zustand";
import { cityFile } from "../world/cityData";
import { playerPose, teleportPlayer } from "../player/LocalPlayer";
import { spend, toast } from "./progress";
import { fareFor, pathCum, ridePath, rideStops, type Station, stationsOf } from "./metroTransport";
import { Radio, STATIONS } from "../world/radio";
import { setPlayerCtx } from "./playerContext";

export interface Ride {
  from: Station;
  to: Station;
  path: [number, number, number][];
  cum: number[];
  total: number;
  stops: { along: number; name: string }[];
  along: number;
  nextStop: number;
  dwellUntil: number;
  atStation?: string;
}

export const useMetro = create<{
  near?: Station;
  menuAt?: Station;
  ride?: Ride;
}>(() => ({}));

export const useAnnounce = create<{ text?: string; sub?: string; until: number }>(() => ({ until: 0 }));

let stationsByArea = new Map<string, Promise<Station[]>>();
const metroByArea = new Map<string, Promise<{ stations: Station[]; file: Parameters<typeof ridePath>[0] }>>();

export function loadStations(area: string): Promise<Station[]> {
  let p = stationsByArea.get(area);
  if (!p) { p = loadMetro(area).then((m) => m.stations); stationsByArea.set(area, p); }
  return p;
}

function loadMetro(area: string) {
  let p = metroByArea.get(area);
  if (!p) {
    p = cityFile(area, "metro.json")
      .then((m) => ({ stations: stationsOf(m), file: m }))
      .catch(() => ({ stations: [] as Station[], file: undefined }));
    metroByArea.set(area, p);
  }
  return p;
}

export const openMetro = (station: Station) => useMetro.setState({ menuAt: station, near: undefined });
export const closeMetro = () => useMetro.setState({ menuAt: undefined });

let metroMusic: Radio | undefined;
export function startMetroMusic() { metroMusic ??= new Radio(); metroMusic.play(STATIONS[0]); }
export function stopMetroMusic() { metroMusic?.stop(0.6); }
export function duckMetroMusic(on: boolean) { metroMusic?.duck(on); }

export const RIDE_SPEED = 34;
export const DWELL_S = 1.6;

/** Buy a ticket and travel (fast-travel or ride). Used by the quick-travel menu path. */
export function travel(area: string, from: Station, to: Station, mode: "ride" | "fast") {
  if (from.name === to.name) return;
  const fare = fareFor(from, to);
  if (!spend(fare)) { toast("Not enough coins for the ticket"); return; }
  useMetro.setState({ menuAt: undefined });
  if (mode === "fast") { arrive(to, fare); return; }
  void loadMetro(area).then(({ stations, file }) => {
    const path = ridePath(file, from, to);
    const cum = pathCum(path);
    const stops = rideStops(stations, from, to, path);
    setPlayerCtx("RIDING");
    startMetroMusic();
    useMetro.setState({ ride: { from, to, path, cum, total: cum[cum.length - 1], stops, along: 0, nextStop: 0, dwellUntil: 0 } });
  });
}

/** Buy a ticket at the counter (walkable station flow): pay the fare, no travel yet. */
export function buyTicket(from: Station, to: Station): boolean {
  if (from.name === to.name) return false;
  if (!spend(fareFor(from, to))) { toast("Not enough coins for the ticket"); return false; }
  return true;
}

/** Start a ride you've already paid for (boarding from the platform). */
export function startRide(area: string, from: Station, to: Station) {
  useMetro.setState({ menuAt: undefined });
  void loadMetro(area).then(({ stations, file }) => {
    const path = ridePath(file, from, to);
    const cum = pathCum(path);
    const stops = rideStops(stations, from, to, path);
    setPlayerCtx("RIDING");
    startMetroMusic();
    useMetro.setState({ ride: { from, to, path, cum, total: cum[cum.length - 1], stops, along: 0, nextStop: 0, dwellUntil: 0 } });
  });
}

/** End a ride (skipped / quick-travel): drop the player at the destination. */
export function arrive(to: Station, fare?: number) {
  setPlayerCtx("STREET");
  stopMetroMusic();
  useMetro.setState({ ride: undefined, menuAt: undefined });
  teleportPlayer(to.x, to.z);
  toast(`Arrived at ${to.name}${fare ? ` (ticket ${fare} coins)` : ""}`);
}

// Keep playerPose available for other modules that import it via this file.
export { playerPose };
