// Draws TrafficSim vehicles as one instanced mesh: 100 cars cost a single draw call.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoxGeometry, Color, type InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import { mulberry32 } from "../game/math";
import { type RoadGraph, TrafficSim } from "./trafficSim";

const BODY_COLOURS = ["#f4f1ea", "#c9ccd1", "#2b2d33", "#b0322c", "#e8c33a", "#2f5c9e", "#3a7d4a"];

export function Traffic({ area, count }: { area: string; count: number }) {
  const [sim, setSim] = useState<TrafficSim>();
  const mesh = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => new BoxGeometry(1.8, 1.5, 4.2).translate(0, 0.75, 0), []);
  const material = useMemo(() => new MeshStandardMaterial({ roughness: 0.6 }), []);
  const dummy = useMemo(() => new Object3D(), []);
  const pose = useMemo(() => ({ x: 0, y: 0, z: 0, heading: 0 }), []);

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

  useEffect(() => {
    if (!sim || !mesh.current) return;
    const rand = mulberry32(7);
    const c = new Color();
    for (let i = 0; i < count; i++) mesh.current.setColorAt(i, c.set(BODY_COLOURS[Math.floor(rand() * BODY_COLOURS.length)]));
    mesh.current.instanceColor!.needsUpdate = true;
  }, [sim, count]);

  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  useFrame((_, dt) => {
    const m = mesh.current;
    if (!sim || !m) return;
    sim.step(Math.min(dt, 0.1));
    for (let i = 0; i < count; i++) {
      sim.pose(i, pose);
      dummy.position.set(pose.x, pose.y, pose.z);
      dummy.rotation.set(0, pose.heading, 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  if (!sim) return null;
  // Vehicles spread over the whole area, so per-instance culling would need bounds; skip it.
  return <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} />;
}
