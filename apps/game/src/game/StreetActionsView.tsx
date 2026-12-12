// Street interactions in the Canvas (Phase 2 P6): F shoves the person ahead of you, G snatches a
// nearby vehicle off the road. A light police "heat" builds up and busts you (coins) if it maxes
// out. Non-lethal, no weapons, and off near a place of worship (streetActions.ts).

import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";
import { input } from "../input";
import { playerPose } from "../player/LocalPlayer";
import { requestEnter } from "../player/LocalPlayer";
import { parked } from "../vehicles/parked";
import { OWN_PAINT } from "../vehicles/ParkedVehicles";
import { SPECS } from "../vehicles/specs";
import { street } from "../world/streetState";
import { cityFile } from "../world/cityData";
import { useGame } from "../store";
import { spend, toast } from "./progress";
import { jackHeat, knockHeat, setWorshipZones, stepHeat, violenceAllowed } from "./streetActions";

const KNOCK_RANGE_M = 2.4;
const JACK_RANGE_M = 9;

export function StreetActionsView() {
  const area = useGame((s) => s.area);
  useEffect(() => {
    if (!area) return;
    void cityFile(area, "map.json").then((m) => setWorshipZones(m?.worship));
  }, [area]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || input.frozen) return;
      const mode = useGame.getState().mode;
      if (e.code === "KeyF" && mode === "walk") punch();
      else if (e.code === "KeyG" && mode === "walk") carjack();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  useFrame((_, dt) => {
    const coins = useGame.getState().game?.coins ?? 0;
    stepHeat(Math.min(dt, 0.1), coins, (n) => spend(n));
    // Gamepad X (button 2) shoves, button 3 (Y is get-on) left for vehicles; use button 2 only.
    if (input.pad.connected && input.pad.punch && useGame.getState().mode === "walk") punch();
  });
  return null;
}

let punchCooldown = 0;
function punch() {
  const now = performance.now();
  if (now < punchCooldown) return;
  punchCooldown = now + 450;
  const { x, z, heading } = playerPose;
  const allowed = violenceAllowed(x, z);
  if (!allowed.ok) {
    toast(allowed.why!);
    return;
  }
  // Facing vector (heading 0 faces +z): (sin h, cos h).
  const hit = street.walkers?.knockNear(x, z, Math.sin(heading), Math.cos(heading), KNOCK_RANGE_M);
  if (hit) knockHeat();
}

function carjack() {
  const { x, z } = playerPose;
  const allowed = violenceAllowed(x, z);
  if (!allowed.ok) {
    toast(allowed.why!);
    return;
  }
  const got = street.traffic?.carjackNear(x, z, JACK_RANGE_M);
  if (!got) {
    toast("No vehicle close enough to take");
    return;
  }
  const paint = SPECS[got.kind].paints?.[0] ?? OWN_PAINT;
  const v = parked.add({ kind: got.kind, x: got.x, z: got.z, y: got.y, heading: got.heading, paint });
  jackHeat();
  toast("Snatched it! Drive off.");
  requestEnter(v);
}
