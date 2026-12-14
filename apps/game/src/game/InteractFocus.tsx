// Runs the focus system each frame: picks the nearest interactable in reach of the camera
// and publishes it to useFocus (interact.ts) so the HUD can show the verb.

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { Vector3 } from "three";
import { playerPose } from "../player/LocalPlayer";
import { tickFocus } from "./interact";

const EYE_HEIGHT = 1.65; // metres above the physics body's feet

export function InteractFocus() {
  const eyePos = useMemo(() => new Vector3(), []);
  const camDir = useMemo(() => new Vector3(), []);

  useFrame(({ camera }) => {
    if (!playerPose.ready) return;
    eyePos.set(playerPose.x, playerPose.y + EYE_HEIGHT, playerPose.z);
    camera.getWorldDirection(camDir);
    tickFocus(eyePos, camDir);
  });

  return null;
}
