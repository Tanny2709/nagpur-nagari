// Street traffic (trafficSim.ts) drawn as one instanced mesh per vehicle kind: six draw calls
// however many vehicles there are. The sim gets the camera (so vehicles come back out of view)
// and the player (so they brake for them).

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { Color, InstancedMesh, Object3D, Vector3 } from "three";
import { mulberry32 } from "../game/math";
import { playerPose } from "../player/LocalPlayer";
import { KIND_ORDER, type Observer, type RoadGraph, TrafficSim, type VehicleKind } from "./trafficSim";
import { HORN_RANGE_M, Horns } from "./horns";
import { useGame } from "../store";
import { street } from "./streetState";
import { PAINTS, vehicleGeometry, vehicleMaterial } from "./vehicleModels";

export function Traffic({ area, count }: { area: string; count: number }) {
  const [sim, setSim] = useState<TrafficSim>();
  const material = useMemo(() => vehicleMaterial(), []);
  const dummy = useMemo(() => new Object3D(), []);
  const pose = useMemo(() => ({ x: 0, y: 0, z: 0, heading: 0 }), []);
  const obs = useMemo<Observer>(() => ({ x: 0, z: 0, fx: 0, fz: -1, obstacle: { radius: 0.6 } }), []);
  const forward = useMemo(() => new Vector3(), []);
  const horns = useMemo(() => new Horns(), []);
  const sound = useGame((s) => s.settings.sound);
  useEffect(() => void (horns.enabled = sound), [horns, sound]);
  useEffect(() => () => horns.dispose(), [horns]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/city/${area}/roadgraph.json`)
      .then((r) => r.json() as Promise<RoadGraph>)
      .then((g) => !cancelled && setSim(new TrafficSim(g, count)))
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
      const mesh = new InstancedMesh(vehicleGeometry(kind), material, Math.max(n, 1));
      mesh.count = n;
      for (let i = 0; i < n; i++) mesh.setColorAt(i, c.set(PAINTS[kind][Math.floor(rand() * PAINTS[kind].length)]));
      // Vehicles spread over the whole area, so per-instance bounds would be needed to cull.
      mesh.frustumCulled = false;
      mesh.name = `traffic-${kind}`;
      return mesh;
    });
    return { slot, meshes };
  }, [sim, material]);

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
    obs.obstacle = playerPose.ready ? obs.obstacle ?? { radius: 0.6 } : undefined;
    obs.blockers = street.blockers;
    street.traffic = sim;
    sim.step(Math.min(dt, 0.1), obs);
    horns.listen(camera.position.x, camera.position.y, camera.position.z, forward.x, forward.y, forward.z);
    for (const h of sim.honks) {
      sim.pose(h.vehicle, pose);
      if (Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) >= HORN_RANGE_M) continue;
      horns.play(h.kind, h.beeps, h.long, pose.x, pose.y, pose.z);
      street.lastHonk = { x: pose.x, y: pose.y + 1, z: pose.z, at: performance.now() };
    }
    for (let i = 0; i < sim.vehicles.length; i++) {
      sim.pose(i, pose);
      dummy.position.set(pose.x, pose.y, pose.z);
      dummy.rotation.set(0, pose.heading, 0);
      dummy.updateMatrix();
      const { mesh, index } = fleet.slot[i];
      fleet.meshes[mesh].setMatrixAt(index, dummy.matrix);
    }
    for (const m of fleet.meshes) m.instanceMatrix.needsUpdate = true;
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
