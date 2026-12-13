// Phase 3.0: Central player context state machine.
// Every system that cares about whether the player is on the street, in a station, or riding
// subscribes here. This replaces the scattered input.frozen / input.inStation mutations that
// caused half-state bugs when transitions overlapped.
//
// Valid transitions:
//   STREET → ENTERING_STATION → CONCOURSE → PLATFORM → BOARDING → RIDING
//   RIDING → ALIGHTING → PLATFORM → CONCOURSE → EXITING → STREET

import { create } from "zustand";
import { input } from "../input";
import { playerPose } from "../player/LocalPlayer";
import { setStreetMuted } from "../world/audio";

export type PlayerCtx =
  | "STREET"
  | "ENTERING_STATION" // on the entry escalator
  | "CONCOURSE"        // concourse level (ticket counter, kiosk)
  | "PLATFORM"         // platform level (board / alight)
  | "BOARDING"         // brief freeze while ride initialises
  | "RIDING"           // on the train
  | "ALIGHTING"        // brief freeze on arrival (train doors open)
  | "EXITING";         // exit escalator back to street

export const usePlayerCtx = create<{ ctx: PlayerCtx }>(() => ({ ctx: "STREET" }));

/** Convenience: is the player anywhere inside the Metro system (not on the street)? */
export const inMetroSystem = () => usePlayerCtx.getState().ctx !== "STREET";

export function setPlayerCtx(next: PlayerCtx) {
  const prev = usePlayerCtx.getState().ctx;
  if (prev === next) return;
  _onExit(prev);
  usePlayerCtx.setState({ ctx: next });
  _onEnter(next);
}

function _onExit(ctx: PlayerCtx) {
  switch (ctx) {
    case "RIDING":
      playerPose.externalCamera = false;
      break;
  }
}

function _onEnter(ctx: PlayerCtx) {
  switch (ctx) {
    case "STREET":
      input.frozen = false;
      input.inStation = false;
      setStreetMuted(false);
      break;

    case "ENTERING_STATION":
      input.inStation = true;
      input.frozen = true; // escalator ride
      setStreetMuted(true);
      break;

    case "CONCOURSE":
      input.inStation = true;
      input.frozen = false;
      setStreetMuted(true);
      break;

    case "PLATFORM":
      input.inStation = true;
      input.frozen = false;
      setStreetMuted(true);
      break;

    case "BOARDING":
      input.inStation = true;
      input.frozen = true;
      setStreetMuted(true);
      break;

    case "RIDING":
      input.frozen = true;
      input.inStation = false;
      playerPose.externalCamera = true;
      setStreetMuted(true);
      break;

    case "ALIGHTING":
      input.frozen = true;
      input.inStation = true;
      playerPose.externalCamera = false;
      setStreetMuted(true);
      // Auto-advance to PLATFORM after a brief beat so the arrival toast reads.
      setTimeout(() => {
        if (usePlayerCtx.getState().ctx === "ALIGHTING") setPlayerCtx("PLATFORM");
      }, 900);
      break;

    case "EXITING":
      input.inStation = true;
      input.frozen = true; // exit escalator
      setStreetMuted(true);
      break;
  }
}
