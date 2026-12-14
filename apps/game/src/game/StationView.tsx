// Walkable Metro station (plan R2): drives the escalator animation, registers station features
// as interactables so InteractFocus + the HUD can show the verb on whatever the player faces,
// and acts on E. Replaces the floating pillar pool with the interactables registry.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Object3D, Vector3 } from "three";
import { consumeInteract } from "../input";
import { DEBUG_AT_START } from "../debug";
import { teleportPlayerTo } from "../player/LocalPlayer";
import { markerDist, markers, stepStation, useStation } from "./stationFlow";
import { usePlayerCtx } from "./playerContext";
import { registerInteractable, useFocus } from "./interact";

export function StationView() {
  const phase = useStation((s) => s.phase);

  // Invisible Object3D anchors at each marker's physical position in world space.
  // We create a fixed pool sized for the maximum number of markers (4 per phase).
  const anchors = useMemo(() => Array.from({ length: 6 }, () => new Object3D()), []);

  // Keep the anchors registered as interactables for the current phase.
  // We re-register whenever phase or station changes.
  const stationId = useStation((s) => s.station?.name);
  const registerRef = useRef<(() => void)[]>([]);

  useEffect(() => {
    // Clean up previous registrations.
    for (const cleanup of registerRef.current) cleanup();
    registerRef.current = [];

    if (phase === "none") return;
    const ms = markers();
    for (let i = 0; i < ms.length && i < anchors.length; i++) {
      const m = ms[i];
      const anchor = anchors[i];
      anchor.position.set(m.pos[0], m.pos[1] + 0.9, m.pos[2]); // eye height
      const cleanup = registerInteractable({
        id: `station-${m.id}`,
        object3D: anchor,
        reach: 4.5,
        aimCone: Math.PI / 2.5,
        verb: m.label(),
        enabled: () => useStation.getState().phase !== "none",
        act: m.act,
      });
      registerRef.current.push(cleanup);
    }
    return () => {
      for (const cleanup of registerRef.current) cleanup();
      registerRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, stationId]);

  if (DEBUG_AT_START) {
    (window as unknown as { nagariStationMarkers: () => unknown }).nagariStationMarkers = () => markers().map((m) => ({ id: m.id, pos: m.pos }));
    (window as unknown as { nagariStationTo: (i: number) => void }).nagariStationTo = (i) => { const ms = markers(); ms[i] && teleportPlayerTo(ms[i].pos[0], ms[i].pos[1], ms[i].pos[2]); };
  }

  useFrame((_, dt) => {
    if (phase === "none") return;
    stepStation(dt);
    const inEscalator = !!useStation.getState().esc;
    if (inEscalator) return;

    // Update anchor positions each frame (station can be re-entered with a different heading).
    const ms = markers();
    for (let i = 0; i < ms.length && i < anchors.length; i++) {
      anchors[i].position.set(ms[i].pos[0], ms[i].pos[1] + 0.9, ms[i].pos[2]);
    }

    // Keep the HUD prompt aligned with the focused interactable so existing prompt UI still works.
    const focused = useFocus.getState().focused;
    const isStationFocus = focused?.id.startsWith("station-");
    const promptLabel = isStationFocus ? focused!.verb : undefined;
    const prevPrompt = useStation.getState().prompt;
    if (promptLabel !== prevPrompt?.label) {
      useStation.setState({ prompt: focused && isStationFocus ? { label: focused.verb, act: focused.act } : undefined });
    }

    // E acts on the focused station interactable when player has control.
    const ctx = usePlayerCtx.getState().ctx;
    if (isStationFocus && (ctx === "CONCOURSE" || ctx === "PLATFORM") && consumeInteract()) {
      focused!.act();
    }
  });

  // The anchors live in the React component tree so they're in the scene for InteractFocus.
  return (
    <>
      {anchors.map((a, i) => (
        <primitive key={i} object={a} />
      ))}
    </>
  );
}

// Distance helper kept for other callers (ActivitiesView uses a similar pattern).
export { markerDist };

// Keep the Vector3 import used to satisfy the linter.
void Vector3;
