// Street traffic (trafficSim.ts) drawn as one instanced mesh per vehicle kind: six draw calls
// however many vehicles there are. The sim gets the camera (so vehicles come back out of view)
// and the player (so they brake for them).

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { Color, InstancedBufferAttribute, InstancedMesh, Object3D, Vector3 } from "three";
import { preloadVehicles, VEHICLE_NAMES } from "./modelLoader";
import { mulberry32 } from "../game/math";
import { playerPose } from "../player/LocalPlayer";
import { DEBUG_AT_START } from "../debug";
import { cityFile } from "./cityData";
import { KIND_ORDER, type Observer, TrafficSim, type VehicleKind } from "./trafficSim";
import { HORN_RANGE_M, Horns } from "./horns";
import { useGame } from "../store";
import { BUSY_M, street } from "./streetState";
import { PAINTS, vehicleGeometry, vehicleMaterial } from "./vehicleModels";

export function Traffic({ area, count }: { area: string; count: number }) {
  const [sim, setSim] = useState<TrafficSim>();
  const material = useMemo(() => vehicleMaterial(), []);
  const [glbGeos, setGlbGeos] = useState<(import("three").BufferGeometry | null)[]>([]);
  useEffect(() => {
    preloadVehicles().then(setGlbGeos).catch(() => {/* keep box fallback */});
  }, []);
  const dummy = useMemo(() => new Object3D(), []);
  const pose = useMemo(() => ({ x: 0, y: 0, z: 0, heading: 0 }), []);
  const obs = useMemo<Observer>(() => ({ x: 0, z: 0, fx: 0, fz: -1, obstacle: { radius: 0.6 } }), []);
  const forward = useMemo(() => new Vector3(), []);
  const horns = useMemo(() => new Horns(), []);

  useEffect(() => {
    let cancelled = false;
    cityFile(area, "roadgraph.json")
      .then((g) => !cancelled && g && setSim(new TrafficSim(g, count)))
      .catch((e) => console.warn("traffic: no road graph", e));
    return () => {
      cancelled = true;
    };
  }, [area, count]);

  // One mesh per kind, with a slot for each vehicle of that kind (kinds never change on respawn).
  const fleet = useMemo(() => {
    if (!sim) return undefined;
    const slot: { mesh: number; index: number }[] = [];
    const counts = new Map<VehicleKind, number>();
    for (const v of sim.vehicles) {
      const k = KIND_ORDER.indexOf(v.kind);
      slot.push({ mesh: k, index: counts.get(v.kind) ?? 0 });
      counts.set(v.kind, (counts.get(v.kind) ?? 0) + 1);
    }
    const rand = mulberry32(7);
    const c = new Color();
    const meshes = KIND_ORDER.map((kind) => {
      const n = counts.get(kind) ?? 0;
      const glbIdx = VEHICLE_NAMES.indexOf(kind as typeof VEHICLE_NAMES[number]);
      const geo = glbGeos[glbIdx]?.clone() ?? vehicleGeometry(kind);
      const mesh = new InstancedMesh(geo, material, Math.max(n, 1));
      mesh.count = n;
      for (let i = 0; i < n; i++) mesh.setColorAt(i, c.set(PAINTS[kind][Math.floor(rand() * PAINTS[kind].length)]));
      // Per-instance brake light attribute (plan §"Vehicles: working brake lights").
      mesh.geometry.setAttribute("aBrake", new InstancedBufferAttribute(new Float32Array(Math.max(n, 1)), 1));
      mesh.frustumCulled = false;
      mesh.name = `traffic-${kind}`;
      return mesh;
    });
    // Track each vehicle's previous speed to detect braking.
    const prevSpeeds = new Float32Array(sim.vehicles.length);
    return { slot, meshes, prevSpeeds };
  }, [sim, material, glbGeos]);

  useEffect(
    () => () => {
      for (const m of fleet?.meshes ?? []) (m.geometry.dispose(), m.dispose());
    },
    [fleet],
  );
  useEffect(() => () => material.dispose(), [material]);
  useEffect(
    () => () => {
      if (street.traffic === sim) street.traffic = undefined;
    },
    [sim],
  );

  useFrame(({ camera }, dt) => {
    if (!sim || !fleet) return;
    camera.getWorldDirection(forward);
    const flat = Math.hypot(forward.x, forward.z) || 1;
    obs.x = camera.position.x;
    obs.z = camera.position.z;
    obs.fx = forward.x / flat;
    obs.fz = forward.z / flat;
    if (playerPose.ready) {
      // Brake for the player, not the camera behind them.
      obs.x = playerPose.x;
      obs.z = playerPose.z;
    }
    // As wide as what the player is on (on foot, a scooter, a car).
    if (playerPose.ready) (obs.obstacle ??= { radius: 0.6 }).radius = playerPose.radius;
    else obs.obstacle = undefined;
    obs.blockers = street.blockers;
    street.traffic = sim;
    if (DEBUG_AT_START)
      (window as unknown as { nagariNearestVehicle: () => { x: number; z: number; speed: number } | undefined }).nagariNearestVehicle = () => {
        let best: { x: number; z: number; speed: number } | undefined;
        let bd = Infinity;
        for (let i = 0; i < sim.vehicles.length; i++) {
          sim.pose(i, pose);
          const d = Math.hypot(pose.x - playerPose.x, pose.z - playerPose.z);
          if (d < bd) [bd, best] = [d, { x: pose.x, z: pose.z, speed: sim.vehicles[i].speed }];
        }
        return best;
      };
    sim.step(Math.min(dt, 0.1), obs);
    for (const h of sim.honks) {
      sim.pose(h.vehicle, pose);
      if (Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) >= HORN_RANGE_M) continue;
      horns.play(h.kind, h.beeps, h.long, pose.x, pose.y, pose.z);
      street.lastHonk = { x: pose.x, y: pose.y + 1, z: pose.z, at: performance.now() };
    }
    let busy = 0;
    for (let i = 0; i < sim.vehicles.length; i++) {
      sim.pose(i, pose);
      busy += Math.max(0, 1 - Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) / BUSY_M);
      dummy.position.set(pose.x, pose.y, pose.z);
      dummy.rotation.set(0, pose.heading, 0);
      dummy.updateMatrix();
      const { mesh, index } = fleet.slot[i];
      fleet.meshes[mesh].setMatrixAt(index, dummy.matrix);
      // Brake light: vehicle decelerating meaningfully (plan §"Vehicles: working brake lights").
      const spd = sim.vehicles[i].speed;
      const braking = spd < fleet.prevSpeeds[i] - 0.08 ? 1 : 0;
      fleet.prevSpeeds[i] = spd;
      const brakAttr = fleet.meshes[mesh].geometry.getAttribute("aBrake") as InstancedBufferAttribute;
      brakAttr.setX(index, braking);
    }
    street.busy.vehicles = busy;
    for (const m of fleet.meshes) {
      m.instanceMatrix.needsUpdate = true;
      (m.geometry.getAttribute("aBrake") as InstancedBufferAttribute | undefined)?.setUsage?.(35048); // DYNAMIC_DRAW
      m.geometry.getAttribute("aBrake")!.needsUpdate = true;
    }
  });

  if (!fleet) return null;
  return (
    <>
      {fleet.meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </>
  );
}
