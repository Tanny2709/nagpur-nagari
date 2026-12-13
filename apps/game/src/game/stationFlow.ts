// The walkable Metro station (metro2 MT1/MT2): you enter off the street, ride an escalator up into
// the concourse (ticket counter + a kiosk), walk to another escalator up to the platform, buy a
// ticket and board; at the far end you ride the escalators back down to the street. StationView.tsx
// renders the dressing and drives the animation; this holds the state and the actions.

import { create } from "zustand";
import { energy } from "./activities";
import { input } from "../input";
import { playerPose, teleportPlayerTo } from "../player/LocalPlayer";
import { spend, toast } from "./progress";
import { CONCOURSE_Y, PLATFORM_Y, stationAt } from "../world/metro/Metro";
import { openMetro, startRide, stopMetroMusic, useMetro } from "./metroTrip";
import type { Station } from "./metroTransport";
import { useGame } from "../store";

export type Phase = "none" | "concourse" | "platform";

/** An escalator ride in progress: a straight glide from one point to another over `dur` s. */
interface Escalator {
  from: [number, number, number];
  to: [number, number, number];
  t: number;
  dur: number;
  then: Phase;
}

export const useStation = create<{
  phase: Phase;
  station?: Station;
  /** Paid destination (bought at the counter); boarding rides to it. */
  dest?: Station;
  esc?: Escalator;
  /** The marker in reach, for the prompt. */
  prompt?: { label: string; act: () => void };
}>(() => ({ phase: "none" }));

/** A marker you can walk up to inside the station. */
export interface Marker {
  id: string;
  /** World position. */
  pos: [number, number, number];
  label: () => string;
  act: () => void;
  /** An icon/colour for the little pillar drawn over it. */
  colour: string;
}

const esc = (from: [number, number, number], to: [number, number, number], dur: number, then: Phase): Escalator => ({ from, to, t: 0, dur, then });

/** Walk into the station off the street: ride the escalator up to the concourse. The foot of the
 * escalator is a fixed point at the entrance (not wherever the player stands), so entering is robust
 * from anywhere — you snap onto the escalator and ride up. */
export function enterStation(s: Station) {
  input.inStation = true;
  useStation.setState({ station: s, dest: undefined, phase: "concourse", esc: esc(stationAt(s, 0, CONCOURSE_Y - 1.8, 21), stationAt(s, 0, CONCOURSE_Y, 15), 2.6, "concourse") });
}

/** Up to the platform. */
export function escalatorUp() {
  const s = useStation.getState().station!;
  useStation.setState({ esc: { ...esc(stationAt(s, 0, CONCOURSE_Y, -17), stationAt(s, 0, PLATFORM_Y, -26), 4, "platform") } });
}

/** Down to the concourse. */
export function escalatorDown() {
  const s = useStation.getState().station!;
  useStation.setState({ esc: { ...esc(stationAt(s, 0, PLATFORM_Y, -26), stationAt(s, 0, CONCOURSE_Y, -17), 4, "concourse") } });
}

/** Buy a quick chai at the concourse kiosk. */
function kiosk() {
  if (!spend(5)) {
    toast("Not enough coins");
    return;
  }
  energy.until = Math.max(energy.until, performance.now()) + 30000;
  toast("Cutting chai: you can run faster for 30 s");
}

/** Board the waiting train (ride to the ticketed destination). */
function board() {
  const { station, dest } = useStation.getState();
  const area = useGame.getState().area;
  if (!dest) {
    toast("Buy a ticket at the counter first");
    return;
  }
  if (!area || !station) return;
  leaveStation();
  startRide(area, station, dest);
}

/** Walk back out to the street (ride the short escalator down, then step out). */
export function exitStation() {
  const s = useStation.getState().station;
  leaveStation();
  if (s) teleportPlayerTo(...stationAt(s, 0, CONCOURSE_Y - 1.8, 24));
}

function leaveStation() {
  input.inStation = false;
  input.frozen = false;
  useStation.setState({ phase: "none", esc: undefined, prompt: undefined });
}

/** On arriving at the destination (after a ride), step out onto its platform to walk down and out. */
export function arriveAtPlatform(s: Station) {
  useMetro.setState({ ride: undefined, menuAt: undefined });
  stopMetroMusic();
  playerPose.externalCamera = false;
  input.frozen = false;
  input.inStation = true;
  useStation.setState({ station: s, dest: undefined, phase: "platform", esc: undefined, prompt: undefined });
  teleportPlayerTo(...stationAt(s, 0, PLATFORM_Y, -26));
  toast(`${s.name} — this is your stop`);
}

/** The markers in the current level (empty while riding an escalator or out of a station). */
export function markers(): Marker[] {
  const { phase, station: s, dest } = useStation.getState();
  if (!s || phase === "none") return [];
  if (phase === "concourse")
    return [
      { id: "ticket", pos: stationAt(s, -7, CONCOURSE_Y, 0), label: () => (dest ? `ticket to ${dest.name} ✓` : "buy a Metro ticket"), act: () => openMetro(s), colour: "#4caf50" },
      { id: "kiosk", pos: stationAt(s, 7, CONCOURSE_Y, -6), label: () => "buy a chai at the kiosk", act: kiosk, colour: "#ff8c1a" },
      { id: "up", pos: stationAt(s, 0, CONCOURSE_Y, -17), label: () => "go up to the platform", act: escalatorUp, colour: "#f07f1b" },
      { id: "exit", pos: stationAt(s, 0, CONCOURSE_Y, 17), label: () => "exit to the street", act: exitStation, colour: "#9e9e9e" },
    ];
  // platform
  return [
    { id: "board", pos: stationAt(s, 5, PLATFORM_Y, 0), label: () => (dest ? `board the train to ${dest.name}` : "board (buy a ticket first)"), act: board, colour: "#f07f1b" },
    { id: "down", pos: stationAt(s, 0, PLATFORM_Y, -26), label: () => "go down to the concourse", act: escalatorDown, colour: "#9e9e9e" },
  ];
}

/** Advance the escalator ride each frame; when it lands, place the player and set the level. */
export function stepStation(dt: number) {
  const { esc, phase } = useStation.getState();
  if (!esc) {
    if (phase !== "none") input.frozen = false;
    return;
  }
  input.frozen = true;
  esc.t += Math.min(dt, 0.12);
  const f = Math.min(1, esc.t / esc.dur);
  const e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2; // ease in/out
  const x = esc.from[0] + (esc.to[0] - esc.from[0]) * e;
  const y = esc.from[1] + (esc.to[1] - esc.from[1]) * e;
  const z = esc.from[2] + (esc.to[2] - esc.from[2]) * e;
  teleportPlayerTo(x, y, z);
  if (f >= 1) {
    input.frozen = false;
    teleportPlayerTo(esc.to[0], esc.to[1], esc.to[2]);
    useStation.setState({ esc: undefined, phase: esc.then });
  }
}

/** Distance from the player to a marker (3D). */
export const markerDist = (m: Marker) => Math.hypot(m.pos[0] - playerPose.x, m.pos[2] - playerPose.z);

export { useMetro };
