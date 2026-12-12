// Runs the challenge in progress (rules in challenges.ts): beacons over its targets, the GPS
// pointed at the next one, photos and food counted, coins at the end.

import { DEBUG_AT_START } from "../debug";
import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo } from "react";
import { CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial } from "three";
import { loadCityMap } from "../map/cityMap";
import { clearWaypoint, setWaypoint, useGps } from "../map/gps";
import { playerPose } from "../player/LocalPlayer";
import { photoListeners } from "../ui/Phone";
import { useGame } from "../store";
import { groundAt } from "../world/ground";
import { ateListeners, nearestStall } from "./activities";
import { CHALLENGES, type ChallengeId, formatTime, type Event, foodEaten, photoTaken, reward, type Run, setupChallenge, stepChallenge, untried, useChallenge } from "./challenges";
import { mulberry32 } from "./math";
import { shout } from "./minigame";
import { completeChallenge, earn, record, toast, unlock } from "./progress";

const MAX_BEACONS = 3;
if (typeof window !== "undefined" && DEBUG_AT_START) (window as unknown as { nagariChallenge: typeof useChallenge }).nagariChallenge = useChallenge;

export async function startChallenge(id: ChallengeId): Promise<string | undefined> {
  const area = useGame.getState().area;
  if (!area) return "The city isn't loaded yet.";
  const map = await loadCityMap(area);
  const { x, z } = playerPose;
  const stall = id === "chai" ? nearestStall(x, z, (k) => k === 1) : undefined;
  const run = setupChallenge(id, map, x, z, mulberry32((Date.now() & 0xffffff) + 3), stall);
  if (typeof run === "string") return run;
  useChallenge.setState({ run });
  shout(run.title, 1.6);
  return undefined;
}

export function stopChallenge() {
  if (!useChallenge.getState().run) return;
  useChallenge.setState({ run: undefined });
  clearWaypoint();
}

function handle(run: Run, events: Event[]) {
  for (const e of events) {
    if (e.kind === "reached") {
      if (run.id === "chai" && e.index === 0) shout("Order up: go!", 1.4);
      else if (run.id === "sights") shout(`📷 ${run.targets[e.index].name}`, 1.6);
      else if (run.id !== "food" && run.id !== "trial") shout(`✓ ${e.index + 1}`, 0.9);
    } else if (e.kind === "won") {
      const r = reward(run);
      shout(`${run.title}: done!`, 2.2);
      earn(r.coins, r.why);
      if (run.id === "trial") {
        if (record(`trial:${run.targets[0].name}`, Math.round(run.t), "lower")) toast(`Best time to ${run.targets[0].name}: ${formatTime(run.t)}`);
        if (run.par !== undefined && run.t <= run.par) unlock("trial-par", "Racing gold paint (beat par)");
      }
      completeChallenge(run.id);
      const done = useGame.getState().game?.completedChallenges ?? [];
      if (CHALLENGES.every((c) => done.includes(c.id))) unlock("all-challenges", "Explorer's khaki (all five challenges)");
      setTimeout(stopChallenge, 50);
    } else {
      shout(e.why, 2);
      toast(`${run.title}: ${e.why.toLowerCase()}. Try again from the phone.`);
      setTimeout(stopChallenge, 50);
    }
  }
}

export function ChallengeView() {
  const run = useChallenge((s) => s.run);
  const ctx = useRapier();
  const beacons = useMemo(() => {
    const g = new Group();
    const geo = new CylinderGeometry(1, 1, 1, 28, 1, true);
    const list = Array.from({ length: MAX_BEACONS }, () => {
      const m = new Mesh(geo, new MeshBasicMaterial({ color: "#ff5a1f", transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false, fog: false }));
      m.visible = false;
      m.frustumCulled = false;
      g.add(m);
      return m;
    });
    return { g, list };
  }, []);

  // Photos and food, while a run wants them.
  useEffect(() => {
    if (!run) return;
    const photo = () => handle(run, photoTaken(run, playerPose.x, playerPose.z));
    const ate = (f: string) => handle(run, foodEaten(run, f));
    photoListeners.add(photo);
    ateListeners.add(ate);
    return () => {
      photoListeners.delete(photo);
      ateListeners.delete(ate);
    };
  }, [run]);

  useFrame((_, dt) => {
    const list = beacons.list;
    if (!run || run.state !== "running") {
      for (const b of list) b.visible = false;
      return;
    }
    handle(run, stepChallenge(run, playerPose.x, playerPose.z, Math.min(dt, 0.1)));
    if (run.state !== "running") return;
    // Where to: the next target; every sight left; the nearest stall with something new.
    let shown: { x: number; z: number; name: string; radius: number }[];
    if (run.id === "food") {
      const s = nearestStall(playerPose.x, playerPose.z, untried(run));
      shown = s ? [{ x: s.x, z: s.z, name: "a food stall", radius: 3 }] : [];
    } else if (run.ordered) {
      const t = run.targets[run.done.indexOf(false)];
      shown = t ? [t] : [];
    } else shown = run.targets.filter((_, i) => !run.done[i]);
    list.forEach((b, i) => {
      const t = shown[i];
      b.visible = !!t;
      if (!t) return;
      const r = Math.min(8, Math.max(2, t.radius * 0.4));
      // Far targets have no ground loaded yet: Zero Mile's level (0) will do for a 70 m beacon.
      const y = groundAt(ctx, t.x, t.z) ?? 0;
      b.scale.set(r, 70, r);
      b.position.set(t.x, y + 35, t.z);
      (b.material as MeshBasicMaterial).opacity = 0.45 + 0.12 * Math.sin(performance.now() / 300);
    });
    // The GPS to the nearest of them.
    const next = shown.slice().sort((a, b) => Math.hypot(a.x - playerPose.x, a.z - playerPose.z) - Math.hypot(b.x - playerPose.x, b.z - playerPose.z))[0];
    const gps = useGps.getState().target;
    if (next && (!gps || Math.hypot(gps.x - next.x, gps.z - next.z) > 1)) setWaypoint({ x: next.x, z: next.z, name: next.name });
  });

  return <primitive object={beacons.g} />;
}
