// The player's Metro journey (Phase 2 P3): the station in reach, the ticket menu, and a ride in
// progress. ui/MetroView draws the menu and the ride overlay; MetroRide (in the Canvas) flies the
// camera along the track. Fares are paid from coins (game/progress).

import { create } from "zustand";
import { cityFile } from "../world/cityData";
import { input } from "../input";
import { playerPose, teleportPlayer } from "../player/LocalPlayer";
import { spend, toast } from "./progress";
import { fareFor, pathCum, ridePath, rideStops, type Station, stationsOf } from "./metroTransport";
import { Radio, STATIONS } from "../world/radio";

export interface Ride {
  from: Station;
  to: Station;
  path: [number, number, number][];
  cum: number[];
  total: number;
  /** Station stops along the path (along-distance, name), in order, ending at the destination. */
  stops: { along: number; name: string }[];
  /** How far along the path the train is (m), and the next stop not yet reached. */
  along: number;
  nextStop: number;
  /** While > now (s), the train is dwelling at a station. */
  dwellUntil: number;
  /** The station currently at (for the overlay), updated as it dwells. */
  atStation?: string;
}

export const useMetro = create<{
  /** A station within reach, for the E prompt. */
  near?: Station;
  /** The ticket menu is open at this station. */
  menuAt?: Station;
  ride?: Ride;
}>(() => ({}));

/** The on-train announcement showing now (metro2 MT3): the Marathi line and an English sub. */
export const useAnnounce = create<{ text?: string; sub?: string; until: number }>(() => ({ until: 0 }));

let stationsByArea = new Map<string, Promise<Station[]>>();
/** The stations and the raw metro file, kept so a ride can work out its stops. */
const metroByArea = new Map<string, Promise<{ stations: Station[]; file: Parameters<typeof ridePath>[0] }>>();

export function loadStations(area: string): Promise<Station[]> {
  let p = stationsByArea.get(area);
  if (!p) {
    p = loadMetro(area).then((m) => m.stations);
    stationsByArea.set(area, p);
  }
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

// Filmi background music for the ride (metro2): the game's own synthesised station — not real
// recordings (copyright). Ducked under station announcements.
let metroMusic: Radio | undefined;
export function startMetroMusic() {
  metroMusic ??= new Radio();
  metroMusic.play(STATIONS[0]); // Nagari FM, filmi
}
export function stopMetroMusic() {
  metroMusic?.stop(0.6);
}
export function duckMetroMusic(on: boolean) {
  metroMusic?.duck(on);
}

/** How fast the train runs between stops (m/s): quick, but slow enough to watch the city go by. */
export const RIDE_SPEED = 34;
/** Seconds the train dwells at each station it stops at. */
export const DWELL_S = 1.6;

/** Buy a ticket from `from` to `to` and travel. mode "fast" teleports; "ride" runs the train. */
export function travel(area: string, from: Station, to: Station, mode: "ride" | "fast") {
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
  void loadMetro(area).then(({ stations, file }) => {
    const path = ridePath(file, from, to);
    const cum = pathCum(path);
    const stops = rideStops(stations, from, to, path);
    input.frozen = true;
    startMetroMusic();
    useMetro.setState({ ride: { from, to, path, cum, total: cum[cum.length - 1], stops, along: 0, nextStop: 0, dwellUntil: 0 } });
  });
}

/** Buy a ticket at the counter (walkable station flow): pay the fare, no travel yet. */
export function buyTicket(from: Station, to: Station): boolean {
  if (from.name === to.name) return false;
  if (!spend(fareFor(from, to))) {
    toast("Not enough coins for the ticket");
    return false;
  }
  return true;
}

/** Start a ride you've already paid for (boarding from the platform). */
export function startRide(area: string, from: Station, to: Station) {
  useMetro.setState({ menuAt: undefined });
  void loadMetro(area).then(({ stations, file }) => {
    const path = ridePath(file, from, to);
    const cum = pathCum(path);
    const stops = rideStops(stations, from, to, path);
    input.frozen = true;
    startMetroMusic();
    useMetro.setState({ ride: { from, to, path, cum, total: cum[cum.length - 1], stops, along: 0, nextStop: 0, dwellUntil: 0 } });
  });
}

/** End a ride (finished or skipped): drop the player at the destination. */
export function arrive(to: Station, fare?: number) {
  input.frozen = false;
  playerPose.externalCamera = false;
  stopMetroMusic();
  useMetro.setState({ ride: undefined, menuAt: undefined });
  teleportPlayer(to.x, to.z);
  toast(`Arrived at ${to.name}${fare ? ` (ticket ${fare} coins)` : ""}`);
}
