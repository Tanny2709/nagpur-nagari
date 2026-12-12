// Renders the smart storyteller NPC and drives his chatter (subtitle + voice) when you're near.

import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { CylinderGeometry, Mesh, MeshBasicMaterial } from "three";
import { groundAt } from "../world/ground";
import { playerPose } from "../player/LocalPlayer";
import { smartLine } from "../world/marathi";
import { speak } from "../world/voices";
import { figure } from "./minigame";
import { SMART_NPC, SMART_RANGE_M, useSmartCaption } from "./smartNpc";

export function SmartNpcView() {
  const ctx = useRapier();
  const group = useMemo(() => {
    const g = figure("#c21807", "#2b2a2c", "#8a5a3b"); // a bright kurta so he stands out
    g.rotation.y = Math.PI; // face the street (toward the player's usual approach)
    // A soft glow pillar so you notice there's someone to talk to.
    const halo = new Mesh(new CylinderGeometry(0.5, 0.5, 2.4, 20, 1, true), new MeshBasicMaterial({ color: "#ffd54f", transparent: true, opacity: 0.18, depthWrite: false }));
    halo.position.y = 1.2;
    g.add(halo);
    g.visible = false;
    return g;
  }, []);
  const placed = useRef(false);
  const state = useRef({ nextAt: 0 });

  useEffect(() => () => void (useSmartCaption.setState({ text: undefined, until: 0 })), []);

  useFrame(() => {
    if (!placed.current) {
      const y = groundAt(ctx, SMART_NPC.x, SMART_NPC.z);
      if (y === undefined) return;
      group.position.set(SMART_NPC.x, y, SMART_NPC.z);
      group.visible = true;
      placed.current = true;
    }
    const d = Math.hypot(playerPose.x - SMART_NPC.x, playerPose.z - SMART_NPC.z);
    const nowS = performance.now() / 1000;
    if (d > SMART_RANGE_M) return;
    if (nowS < state.current.nextAt) return;
    const line = smartLine(Math.random);
    state.current.nextAt = nowS + 4.5 + Math.random() * 2;
    speak(SMART_NPC.x, group.position.y + 1.7, SMART_NPC.z, "man", 4 + Math.floor(Math.random() * 3));
    useSmartCaption.setState({ name: SMART_NPC.name, text: line.text, gloss: line.gloss, until: nowS + 4.8 });
  });

  return <primitive object={group} />;
}
