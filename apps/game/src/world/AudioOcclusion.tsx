// Automatic acoustic zone detection (plan §"Space-aware reverb: occlusion").
//
// Casts a ray straight up from the player every 0.5 s. If it hits a solid surface within
// 12 m (under a flyover or inside a Metro station concourse), switches to the "flyover"
// acoustic zone so the reverb bus gains weight. When in the open, it stays at "street".
//
// Full per-source ray-casting (checking every ambient source individually) is planned for
// a later pass once the audio system exposes source positions; this gives the most audible
// improvement with one cheap ray per half-second.

import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useRef } from "react";
import { playerPose } from "../player/LocalPlayer";
import { setAcousticZone } from "./audio";
import { usePlayerCtx } from "../game/playerContext";

/** How high the ceiling must be before we stop treating a space as enclosed (m). */
const OPEN_SKY_M = 14;
/** Seconds between checks (cheap — one ray). */
const CHECK_INTERVAL_S = 0.5;

export function AudioOcclusion() {
  const { world, rapier } = useRapier();
  const nextCheck = useRef(0);

  useFrame(({ clock }) => {
    if (clock.elapsedTime < nextCheck.current) return;
    nextCheck.current = clock.elapsedTime + CHECK_INTERVAL_S;

    const ctx = usePlayerCtx.getState().ctx;
    // Inside the Metro system the player context already handles the zone.
    if (ctx !== "STREET") return;
    if (!playerPose.ready) return;

    const origin = { x: playerPose.x, y: playerPose.y + 1.6, z: playerPose.z };
    const up = { x: 0, y: 1, z: 0 };
    const hit = world.castRay(
      new rapier.Ray(origin, up),
      OPEN_SKY_M,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (c) => {
        const p = c.parent();
        return !p || p.isFixed();
      },
    );

    setAcousticZone(hit ? "flyover" : "street");
  });

  return null;
}
