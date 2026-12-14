// The walkable Metro station (metro2 MT1/MT2): you enter off the street, ride an escalator up into
// the concourse (ticket counter + a kiosk), walk to another escalator up to the platform, buy a
// ticket and board; at the far end you ride the escalators back down to the street.
//
// Phase 3.0: all input.frozen / input.inStation mutations now go through setPlayerCtx so there is
// exactly one place that owns the player movement/audio state.

import { create } from "zustand";
import { energy } from "./activities";
import { playerPose, teleportPlayerTo } from "../player/LocalPlayer";
import { spend, toast } from "./progress";
import { CONCOURSE_Y, PLATFORM_Y, stationAt } from "../world/metro/Metro";
import { openMetro, startRide, stopMetroMusic, useMetro } from "./metroTrip";
import { setPlayerCtx } from "./playerContext";
import type { Station } from "./metroTransport";
import { useGame } from "../store";
import { type MetroTicket, makeTicket } from "./ticket";

export type Phase = "none" | "concourse" | "platform";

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
  dest?: Station;
  esc?: Escalator;
  prompt?: { label: string; act: () => void };
  ticket?: MetroTicket;
}>(() => ({ phase: "none" }));

export interface Marker {
  id: string;
  pos: [number, number, number];
  label: () => string;
  act: () => void;
  colour: string;
}

const mkEsc = (from: [number, number, number], to: [number, number, number], dur: number, then: Phase): Escalator => ({ from, to, t: 0, dur, then });

export function enterStation(s: Station) {
  setPlayerCtx("ENTERING_STATION");
  useStation.setState({ station: s, dest: undefined, phase: "concourse", esc: mkEsc(stationAt(s, 0, CONCOURSE_Y - 1.8, 21), stationAt(s, 0, CONCOURSE_Y, 15), 2.6, "concourse") });
}

/** Gate between concourse and platform — requires a valid ticket (dest selected). */
export function tapGate() {
  const { dest, station: s, ticket } = useStation.getState();
  if (!dest) { toast("Buy a ticket at the counter first"); return; }
  if (!s) return;
  // Mark tap-in on the ticket if not yet done.
  if (!ticket?.usedIn) {
    const t = ticket ?? makeTicket("qr", s, dest);
    useStation.setState({ ticket: { ...t, usedIn: s.name } });
    toast("Tapped in ✓ — head up to the platform");
  }
  escalatorUp();
}

export function escalatorUp() {
  const s = useStation.getState().station!;
  setPlayerCtx("ENTERING_STATION");
  useStation.setState({ esc: mkEsc(stationAt(s, 0, CONCOURSE_Y, -17), stationAt(s, 0, PLATFORM_Y, -26), 4, "platform") });
}

export function escalatorDown() {
  const s = useStation.getState().station!;
  setPlayerCtx("ENTERING_STATION");
  useStation.setState({ esc: mkEsc(stationAt(s, 0, PLATFORM_Y, -26), stationAt(s, 0, CONCOURSE_Y, -17), 4, "concourse") });
}

function kiosk() {
  if (!spend(5)) { toast("Not enough coins"); return; }
  energy.until = Math.max(energy.until, performance.now()) + 30000;
  toast("Cutting chai: you can run faster for 30 s");
}

function board() {
  const { station, dest } = useStation.getState();
  const area = useGame.getState().area;
  if (!dest) { toast("Buy a ticket at the counter first"); return; }
  if (!area || !station) return;
  _leaveStation();
  startRide(area, station, dest);
}

export function exitStation() {
  const { station: s, ticket } = useStation.getState();
  // Collect exit fare when tapping out at the destination.
  if (ticket?.usedIn && !ticket.usedOut && s) {
    const fare = ticket.fare;
    if (spend(fare)) toast(`Fare paid: ${fare} coins`);
    else toast(`No coins for fare (${fare} coins) — tap out anyway`);
    useStation.setState({ ticket: { ...ticket, usedOut: s.name } });
  }
  _leaveStation();
  if (s) teleportPlayerTo(...stationAt(s, 0, CONCOURSE_Y - 1.8, 24));
}

function _leaveStation() {
  setPlayerCtx("STREET");
  useStation.setState({ phase: "none", esc: undefined, prompt: undefined, ticket: undefined });
}

/** Called by MetroRide after ALIGHTING is set. Places the player at the platform. */
export function arriveAtPlatform(s: Station) {
  useMetro.setState({ ride: undefined, menuAt: undefined });
  stopMetroMusic();
  // setPlayerCtx('ALIGHTING') was already called by MetroRide; it auto-advances to PLATFORM after
  // 900 ms. We position the player now so they're ready when control returns.
  useStation.setState({ station: s, dest: undefined, phase: "platform", esc: undefined, prompt: undefined });
  teleportPlayerTo(...stationAt(s, 0, PLATFORM_Y, -26));
  toast(`${s.name} — this is your stop`);
}

export function markers(): Marker[] {
  const { phase, station: s, dest, ticket } = useStation.getState();
  if (!s || phase === "none") return [];
  if (phase === "concourse")
    return [
      { id: "ticket", pos: stationAt(s, -7, CONCOURSE_Y, 0), label: () => (dest ? `ticket to ${dest.name} ✓` : "buy a Metro ticket"), act: () => openMetro(s), colour: "#4caf50" },
      { id: "kiosk", pos: stationAt(s, 7, CONCOURSE_Y, -6), label: () => "buy a chai at the kiosk", act: kiosk, colour: "#ff8c1a" },
      { id: "gate", pos: stationAt(s, 0, CONCOURSE_Y, -11), label: () => ticket?.usedIn ? "gate ✓" : (dest ? "tap in at gate" : "gate — buy a ticket first"), act: tapGate, colour: dest ? "#f07f1b" : "#9e9e9e" },
      { id: "exit", pos: stationAt(s, 0, CONCOURSE_Y, 17), label: () => "exit to the street", act: exitStation, colour: "#9e9e9e" },
    ];
  return [
    { id: "board", pos: stationAt(s, 5, PLATFORM_Y, 0), label: () => (dest ? `board the train to ${dest.name}` : "board (buy a ticket first)"), act: board, colour: "#f07f1b" },
    { id: "down", pos: stationAt(s, 0, PLATFORM_Y, -26), label: () => "go down to the concourse", act: escalatorDown, colour: "#9e9e9e" },
  ];
}

export function stepStation(dt: number) {
  const { esc } = useStation.getState();
  if (!esc) return;
  esc.t += Math.min(dt, 0.12);
  const f = Math.min(1, esc.t / esc.dur);
  const e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
  teleportPlayerTo(
    esc.from[0] + (esc.to[0] - esc.from[0]) * e,
    esc.from[1] + (esc.to[1] - esc.from[1]) * e,
    esc.from[2] + (esc.to[2] - esc.from[2]) * e,
  );
  if (f >= 1) {
    teleportPlayerTo(esc.to[0], esc.to[1], esc.to[2]);
    useStation.setState({ esc: undefined, phase: esc.then });
    if (esc.then === "concourse") setPlayerCtx("CONCOURSE");
    else if (esc.then === "platform") setPlayerCtx("PLATFORM");
    else setPlayerCtx("STREET");
  }
}

export const markerDist = (m: Marker) => Math.hypot(m.pos[0] - playerPose.x, m.pos[2] - playerPose.z);

export { useMetro };
