// Pedestrians (walkSim.ts) drawn as one instanced mesh per body model: two draw calls however
// many people. Each frame: step the walkers, pose them, and tell the traffic who is crossing.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { Color, InstancedBufferAttribute, InstancedMesh, Object3D, Vector3 } from "three";
import { mulberry32 } from "../game/math";
import { playerPose } from "../player/LocalPlayer";
import { input } from "../input";
import { LOWERS, PEOPLE_MODELS, peopleMaterial, TOPS } from "./peopleModels";
import { BUSY_M, street } from "./streetState";
import { cityFile } from "./cityData";
import { Bubbles, CHATTER_RANGE_M } from "./chatter";
import { dayClock } from "./sky";
import { DEBUG_AT_START } from "../debug";
import { type WalkObserver, WalkSim, PEOPLE_DRAW_M, PEOPLE_FADE_M } from "./walkSim";

export function Pedestrians({ area, count }: { area: string; count: number }) {
  const [sim, setSim] = useState<WalkSim>();
  const material = useMemo(() => peopleMaterial(), []);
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
  const crowd = useMemo(() => {
    if (!sim) return undefined;
    const slot: { mesh: number; index: number }[] = [];
    const counts = PEOPLE_MODELS.map(() => 0);
    for (const w of sim.walkers) slot.push({ mesh: w.look, index: counts[w.look]++ });
    const rand = mulberry32(11);
    const c = new Color();
    const meshes = PEOPLE_MODELS.map((model, look) => {
      const n = counts[look];
      const geometry = model();
      const walk = new InstancedBufferAttribute(new Float32Array(Math.max(n, 1) * 2), 2);
      const skin = new Float32Array(Math.max(n, 1));
      const lower = new Float32Array(Math.max(n, 1) * 3);
      const mesh = new InstancedMesh(geometry, material, Math.max(n, 1));
      mesh.count = n;
      for (let i = 0; i < n; i++) {
        mesh.setColorAt(i, c.set(TOPS[look][Math.floor(rand() * TOPS[look].length)]));
        c.set(LOWERS[look][Math.floor(rand() * LOWERS[look].length)]);
        lower.set([c.r, c.g, c.b], i * 3);
        skin[i] = rand();
      }
      geometry.setAttribute("aWalk", walk);
      geometry.setAttribute("aSkin", new InstancedBufferAttribute(skin, 1));
      geometry.setAttribute("aLower", new InstancedBufferAttribute(lower, 3));
      mesh.frustumCulled = false; // spread over the streets round the player
      mesh.name = `people-${look}`;
      return mesh;
    });
    const scale = sim.walkers.map(() => 0.92 + 0.13 * rand());
    return { slot, meshes, scale };
  }, [sim, material]);

  useEffect(
    () => () => {
      for (const m of crowd?.meshes ?? []) (m.geometry.dispose(), m.dispose());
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
      walk.setXY(index, w.phase, w.moving ? 1 : 0);
    }
    street.busy.people = busy;
    if (DEBUG_AT_START) (window as unknown as { nagariWalkers: () => { n: number; near: number; bubbles: number } }).nagariWalkers = () => ({ n: sim.walkers.length, near: chatterable.length, bubbles: bubbles.group.children.filter((c) => c.visible).length });
    // No street chatter while travelling the Metro or in a station (otherwise people "call out" as
    // you're carried past them).
    if (!input.frozen && !input.inStation)
      bubbles.update(performance.now() / 1000, dayClock.hour, chatterable, (wi) => {
      if (wi >= sim.walkers.length) return undefined;
      sim.pose(wi, bubblePose);
      return { x: bubblePose.x, y: bubblePose.y, z: bubblePose.z, look: sim.walkers[wi].look };
    });
    for (const m of crowd.meshes) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.getAttribute("aWalk").needsUpdate = true;
    }
  });

  if (!crowd) return null;
  return (
    <>
      {crowd.meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      <primitive object={bubbles.group} />
    </>
  );
}
