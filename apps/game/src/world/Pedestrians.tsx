// Pedestrians (walkSim.ts) drawn as one instanced mesh per body model: two draw calls however
// many people. Each frame: step the walkers, pose them, and tell the traffic who is crossing.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { Color, InstancedBufferAttribute, InstancedMesh, Object3D, Vector3 } from "three";
import { mulberry32 } from "../game/math";
import { playerPose } from "../player/LocalPlayer";
import { usePlayerCtx } from "../game/playerContext";
import { LOWERS, PEOPLE_MODELS, peopleMaterial, TOPS, strayDog, cow, pigeon, part, FIXED } from "./peopleModels";
import { weather } from "./weather";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { preloadCharacters } from "./modelLoader";
import { BUSY_M, street } from "./streetState";
import { MeshStandardMaterial } from "three";
import { cityFile } from "./cityData";
import { Bubbles, CHATTER_RANGE_M } from "./chatter";
import { dayClock } from "./sky";
import { DEBUG_AT_START } from "../debug";
import { type WalkObserver, WalkSim, PEOPLE_DRAW_M, PEOPLE_FADE_M } from "./walkSim";

export function Pedestrians({ area, count }: { area: string; count: number }) {
  const [sim, setSim] = useState<WalkSim>();
  const material = useMemo(() => peopleMaterial(), []);
  // Smooth GLB geometries replace the box bodies when available (plan §"modelgen tool").
  const [glbGeos, setGlbGeos] = useState<(import("three").BufferGeometry | null)[]>([]);
  useEffect(() => {
    preloadCharacters().then(setGlbGeos).catch(() => {/* keep box fallback */});
  }, []);
  const dummy = useMemo(() => new Object3D(), []);
  const pose = useMemo(() => ({ x: 0, y: 0, z: 0, heading: 0 }), []);
  const obs = useMemo<WalkObserver>(() => ({ x: 0, z: 0, fx: 0, fz: -1 }), []);
  const forward = useMemo(() => new Vector3(), []);
  // Street chatter (P5): a few speech bubbles that hop between nearby people.
  const bubbles = useMemo(() => new Bubbles(), []);
  const bubblePose = useMemo(() => ({ x: 0, y: 0, z: 0, heading: 0 }), []);
  const chatterable = useMemo<number[]>(() => [], []);
  useEffect(() => () => bubbles.dispose(), [bubbles]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([cityFile(area, "walkgraph.json"), cityFile(area, "roadgraph.json").catch(() => undefined)])
      .then(([walk, road]) => !cancelled && walk && setSim(new WalkSim(walk, road, count)))
      .catch((e) => console.warn("pedestrians: no walk graph", e));
    return () => {
      cancelled = true;
    };
  }, [area, count]);

  // One mesh per body model, a fixed slot per walker (a slot keeps its model and clothes).
  // Time-of-day mix (plan R3): schoolchildren in morning/afternoon, office crowd midday,
  // leisure and families in the evening. The look weights shift every game hour via dayClock.
  // Smooth GLB geometry is used when available; falls back to box geometry.
  const crowd = useMemo(() => {
    if (!sim) return undefined;
    // Assign body type (look 0-5) to each walker slot with realistic distribution.
    const h = dayClock.hour;
    const isSchool = (h >= 7 && h < 9) || (h >= 15 && h < 17);
    const isOffice = h >= 9 && h < 18;
    // Weights: [man, woman, olderMan, olderWoman, teen, child]
    const weights = isSchool
      ? [0.22, 0.2, 0.08, 0.07, 0.25, 0.18]
      : isOffice
        ? [0.3, 0.3, 0.08, 0.07, 0.15, 0.1]
        : [0.28, 0.28, 0.1, 0.09, 0.14, 0.11]; // evening
    const rand = mulberry32(11);
    const slot: { mesh: number; index: number }[] = [];
    const counts = PEOPLE_MODELS.map(() => 0);
    for (let i = 0; i < sim.walkers.length; i++) {
      let look = sim.walkers[i].look % PEOPLE_MODELS.length;
      // Re-weight so distribution reflects the time of day.
      const r = rand();
      let acc = 0;
      for (let k = 0; k < weights.length; k++) {
        acc += weights[k];
        if (r < acc) { look = k; break; }
      }
      slot.push({ mesh: look, index: counts[look]++ });
    }
    const c = new Color();
    const meshes = PEOPLE_MODELS.map((model, look) => {
      const n = counts[look];
      // GLB smooth-geometry model if loaded, otherwise fall back to box geometry.
      const geometry = glbGeos[look]?.clone() ?? model();
      const walk = new InstancedBufferAttribute(new Float32Array(Math.max(n, 1) * 2), 2);
      const skin = new Float32Array(Math.max(n, 1));
      const lower = new Float32Array(Math.max(n, 1) * 3);
      const mesh = new InstancedMesh(geometry, material, Math.max(n, 1));
      mesh.count = n;
      const tops = TOPS[look] ?? TOPS[0];
      const lowers = LOWERS[look] ?? LOWERS[0];
      for (let i = 0; i < n; i++) {
        mesh.setColorAt(i, c.set(tops[Math.floor(rand() * tops.length)]));
        c.set(lowers[Math.floor(rand() * lowers.length)]);
        lower.set([c.r, c.g, c.b], i * 3);
        skin[i] = rand();
      }
      geometry.setAttribute("aWalk", walk);
      geometry.setAttribute("aSkin", new InstancedBufferAttribute(skin, 1));
      geometry.setAttribute("aLower", new InstancedBufferAttribute(lower, 3));
      mesh.frustumCulled = false;
      mesh.name = `people-${look}`;
      return mesh;
    });
    const scale = sim.walkers.map((_, i) => {
      // Children shorter, teens taller, everyone else with slight variation.
      const look = slot[i].mesh;
      const baseScale = look === 5 ? 0.78 : look === 4 ? 1.03 : 0.95;
      return baseScale + (rand() - 0.5) * 0.08;
    });

    // Animal meshes — a handful of dogs, a few cows, some pigeons.
    // Umbrella accessory (plan R3 §"Weather: umbrellas out in rain").
    // A disc on a pole, instance colour = canopy colour, rendered only when raining.
    const umbrellaGeom = mergeGeometries([
      part(0.04, 1.4, 0.04, 0, 0, 0, "#888888", FIXED),   // pole
      part(1.1, 0.06, 1.1, 0, 1.4, 0, "#ffffff", FIXED),  // canopy (instance colour via vertex reuse)
    ])!;
    const umbrellaMat = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 });
    // One umbrella slot per 3rd person (some walkers carry them when it rains).
    const umbrellaCount = Math.ceil(sim.walkers.length / 3);
    const umbrellaMesh = new InstancedMesh(umbrellaGeom, umbrellaMat, umbrellaCount);
    umbrellaMesh.count = 0; // shown only when raining
    umbrellaMesh.frustumCulled = false;
    umbrellaMesh.name = "umbrellas";
    const UMBRELLA_COLOURS = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#9c27b0", "#00838f", "#000000", "#ffffff"];

    const animalMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const dogN = Math.min(8, Math.ceil(sim.walkers.length / 12));
    const cowN = Math.min(4, Math.ceil(sim.walkers.length / 25));
    const pigeonN = Math.min(16, Math.ceil(sim.walkers.length / 6));

    const dogMesh = new InstancedMesh(strayDog(), animalMat, dogN);
    dogMesh.count = dogN; dogMesh.frustumCulled = false; dogMesh.name = "dogs";
    const cowMesh = new InstancedMesh(cow(), animalMat, cowN);
    cowMesh.count = cowN; cowMesh.frustumCulled = false; cowMesh.name = "cows";
    const pigeonMesh = new InstancedMesh(pigeon(), animalMat, pigeonN);
    pigeonMesh.count = pigeonN; pigeonMesh.frustumCulled = false; pigeonMesh.name = "pigeons";

    // Dogs wander on the walk graph like pedestrians (look = 0 slot reused, track separately).
    // For this sprint they just follow a subset of walkers offset by a fixed delta.
    const dogSlotOffset = Math.floor(sim.walkers.length * 0.6);
    const cowSlotOffset = Math.floor(sim.walkers.length * 0.8);

    return { slot, meshes, scale, animalMat, dogMesh, cowMesh, pigeonMesh, dogSlotOffset, cowSlotOffset, dogN, cowN, pigeonN, umbrellaMesh, umbrellaCount, umbrellaMat, umbrellaGeom, UMBRELLA_COLOURS };
  }, [sim, material, glbGeos]);

  useEffect(
    () => () => {
      if (!crowd) return;
      for (const m of crowd.meshes) { m.geometry.dispose(); m.dispose(); }
      crowd.dogMesh.geometry.dispose(); crowd.dogMesh.dispose();
      crowd.cowMesh.geometry.dispose(); crowd.cowMesh.dispose();
      crowd.pigeonMesh.geometry.dispose(); crowd.pigeonMesh.dispose();
      crowd.animalMat.dispose();
      crowd.umbrellaMesh.geometry.dispose(); crowd.umbrellaMesh.dispose();
      crowd.umbrellaMat.dispose();
      crowd.umbrellaGeom.dispose();
    },
    [crowd],
  );
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => void (street.blockers.length = 0), []);
  useEffect(() => {
    street.walkers = sim;
    return () => {
      if (street.walkers === sim) street.walkers = undefined;
    };
  }, [sim]);

  useFrame(({ camera }, dt) => {
    if (!sim || !crowd) return;
    camera.getWorldDirection(forward);
    const flat = Math.hypot(forward.x, forward.z) || 1;
    obs.x = camera.position.x;
    obs.z = camera.position.z;
    obs.fx = forward.x / flat;
    obs.fz = forward.z / flat;
    obs.player = playerPose.ready ? playerPose : undefined;
    sim.step(Math.min(dt, 0.1), obs, street.traffic);
    sim.crossingNow(street.blockers);
    let busy = 0;
    chatterable.length = 0;
    for (let i = 0; i < sim.walkers.length; i++) {
      const w = sim.walkers[i];
      sim.pose(i, pose);
      // Fade out (shrink) towards the draw distance, so no one pops in or out.
      const d = Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z);
      if (d < CHATTER_RANGE_M && w.moving && chatterable.length < 24) chatterable.push(i);
      busy += Math.max(0, 1 - d / BUSY_M);
      const s = crowd.scale[i] * Math.max(1e-4, Math.min(1, (PEOPLE_DRAW_M - d) / PEOPLE_FADE_M));
      // Shoved over (P6): lie on the ground, then get up.
      const down = w.down > 0;
      dummy.position.set(pose.x, down ? pose.y + 0.35 : pose.y, pose.z);
      dummy.rotation.set(down ? -Math.PI / 2 : 0, pose.heading, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      const { mesh, index } = crowd.slot[i];
      const m = crowd.meshes[mesh];
      m.setMatrixAt(index, dummy.matrix);
      const walk = m.geometry.getAttribute("aWalk") as InstancedBufferAttribute;
      // LOD tiers (plan R3): reduce limb animation for distant walkers to cut shader cost.
      // Tier A <30 m: full swing; Tier B 30–70 m: half swing; Tier C >70 m: no swing.
      const swing = d < 30 ? 1 : d < 70 ? 0.4 : 0;
      walk.setXY(index, w.phase, w.moving ? swing : 0);
    }
    street.busy.people = busy;
    if (DEBUG_AT_START) (window as unknown as { nagariWalkers: () => { n: number; near: number; bubbles: number } }).nagariWalkers = () => ({ n: sim.walkers.length, near: chatterable.length, bubbles: bubbles.group.children.filter((c) => c.visible).length });
    // No street chatter while in a station or riding the Metro — gate on the central state machine.
    if (usePlayerCtx.getState().ctx === "STREET")
      bubbles.update(performance.now() / 1000, dayClock.hour, chatterable, (wi) => {
      if (wi >= sim.walkers.length) return undefined;
      sim.pose(wi, bubblePose);
      return { x: bubblePose.x, y: bubblePose.y, z: bubblePose.z, look: sim.walkers[wi].look };
    });
    for (const m of crowd.meshes) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.getAttribute("aWalk").needsUpdate = true;
    }

    // Umbrellas (plan R3 §"Weather: umbrellas out in rain").
    const raining = weather.rain > 0.25;
    crowd.umbrellaMesh.count = raining ? Math.ceil(crowd.umbrellaCount * Math.min(1, weather.rain * 1.4)) : 0;
    if (raining) {
      let ui = 0;
      for (let i = 0; i < sim.walkers.length && ui < crowd.umbrellaMesh.count; i += 3) {
        sim.pose(i, pose);
        const c = new Color(crowd.UMBRELLA_COLOURS[ui % crowd.UMBRELLA_COLOURS.length]);
        crowd.umbrellaMesh.setColorAt(ui, c);
        const us = crowd.scale[i] * 0.9;
        dummy.position.set(pose.x, pose.y + 0.3, pose.z);
        dummy.rotation.set(0, pose.heading, 0);
        dummy.scale.set(us, us, us);
        dummy.updateMatrix();
        crowd.umbrellaMesh.setMatrixAt(ui, dummy.matrix);
        ui++;
      }
      if (crowd.umbrellaMesh.instanceColor) crowd.umbrellaMesh.instanceColor.needsUpdate = true;
      crowd.umbrellaMesh.instanceMatrix.needsUpdate = true;
    }

    // Walker groups: every 8th walker pauses and turns toward the previous one to simulate
    // conversation clusters (plan R3 §"Groups").
    for (let i = 7; i < sim.walkers.length; i += 8) {
      const leader = sim.walkers[i - 1];
      const follower = sim.walkers[i];
      if (leader.moving && !follower.moving) {
        // Turn follower toward the leader
        sim.pose(i - 1, bubblePose);
        sim.pose(i, pose);
        const facing = Math.atan2(bubblePose.x - pose.x, bubblePose.z - pose.z);
        pose.heading = facing;
      }
    }

    // Animals: dogs follow a subset of walkers at ~0.9× scale; cows are static on medians;
    // pigeons cluster near busy streets, rising a little at night.
    const t = performance.now() / 1000;
    for (let d = 0; d < crowd.dogN; d++) {
      const wi = (crowd.dogSlotOffset + d * 3) % sim.walkers.length;
      sim.pose(wi, pose);
      const ds = 0.9 * crowd.scale[wi];
      dummy.position.set(pose.x + 0.4, pose.y, pose.z - 0.6);
      dummy.rotation.set(0, pose.heading + Math.PI, 0);
      dummy.scale.set(ds, ds, ds);
      dummy.updateMatrix();
      crowd.dogMesh.setMatrixAt(d, dummy.matrix);
    }
    crowd.dogMesh.instanceMatrix.needsUpdate = true;

    for (let cv = 0; cv < crowd.cowN; cv++) {
      const wi = (crowd.cowSlotOffset + cv * 5) % sim.walkers.length;
      sim.pose(wi, pose);
      // Cows sit still — just follow the walker's spawn position, no rotation change.
      dummy.position.set(pose.x, pose.y, pose.z);
      dummy.rotation.set(0, Math.PI * 0.5 * cv, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crowd.cowMesh.setMatrixAt(cv, dummy.matrix);
    }
    crowd.cowMesh.instanceMatrix.needsUpdate = true;

    // Pigeons on the ground, with a slow bobbing walk.
    for (let p = 0; p < crowd.pigeonN; p++) {
      const wi = (p * 7) % sim.walkers.length;
      sim.pose(wi, pose);
      const pScale = 0.38;
      const bob = Math.sin(t * 3 + p * 1.4) * 0.03;
      dummy.position.set(pose.x + Math.sin(p) * 1.5, pose.y + bob, pose.z + Math.cos(p) * 1.5);
      dummy.rotation.set(0, t * 0.5 + p, 0);
      dummy.scale.set(pScale, pScale, pScale);
      dummy.updateMatrix();
      crowd.pigeonMesh.setMatrixAt(p, dummy.matrix);
    }
    crowd.pigeonMesh.instanceMatrix.needsUpdate = true;
  });

  if (!crowd) return null;
  return (
    <>
      {crowd.meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      <primitive object={bubbles.group} />
      <primitive object={crowd.dogMesh} />
      <primitive object={crowd.cowMesh} />
      <primitive object={crowd.pigeonMesh} />
      <primitive object={crowd.umbrellaMesh} />
    </>
  );
}
