// Street lights and trees from props.json (tools/citygen/src/props.ts), as instanced meshes: four
// draw calls however many there are. Each is dropped onto the city with a raycast, and gets a
// thin collider so the scooter can't ride through poles and trunks.

import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useState } from "react";
import { BoxGeometry, Color, CylinderGeometry, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { QUALITY } from "../quality";
import type { Quality } from "../save";
import { useGame } from "../store";
import { groundAt } from "./ground";

export interface PropsFile {
  trees: number[];
  lamps: number[];
}

const POLE_H = 9;
const TRUNK_H = 2.4;
/** Canopy colours: neem and peepal greens, and a dusty dry-season green. */
const LEAF = ["#4f7a35", "#3f6b2f", "#62843f", "#557a3a"].map((c) => new Color(c));

/** Tree shapes by variant: wide neem-like crowns, and (variant 3) a tall narrow ashoka. */
const CROWN: [number, number, number][] = [
  [2.4, 1.7, 2.4],
  [2.0, 1.6, 2.0],
  [2.8, 1.8, 2.6],
  [0.9, 3.2, 0.9],
];

export function Props({ area, quality }: { area: string; quality: Quality }) {
  const ctx = useRapier();
  const ready = useGame((s) => s.city?.status === "ready");
  const [data, setData] = useState<PropsFile>();
  const [meshes, setMeshes] = useState<InstancedMesh[]>([]);

  const parts = useMemo(() => {
    const metal = new MeshStandardMaterial({ color: "#8d8f8c", roughness: 0.5, metalness: 0.3 });
    const bark = new MeshStandardMaterial({ color: "#5b4632", roughness: 1 });
    const leaves = new MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true });
    const pole = new CylinderGeometry(0.07, 0.11, POLE_H, 6).translate(0, POLE_H / 2, 0);
    const arm = mergeGeometries([new BoxGeometry(1.8, 0.08, 0.08).translate(0.9, POLE_H - 0.1, 0), new BoxGeometry(0.6, 0.14, 0.28).translate(1.7, POLE_H - 0.18, 0)]);
    const trunk = new CylinderGeometry(0.13, 0.2, TRUNK_H, 5, 1, true).translate(0, TRUNK_H / 2, 0);
    const crown = new IcosahedronGeometry(1, 0);
    return { metal, bark, leaves, pole, arm, trunk, crown };
  }, []);
  useEffect(() => () => Object.values(parts).forEach((p) => p.dispose()), [parts]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/city/${area}/props.json`)
      .then((r) => (r.ok ? (r.json() as Promise<PropsFile>) : undefined))
      .then((d) => !cancelled && d && setData(d))
      .catch((e) => console.warn("props: none", e));
    return () => {
      cancelled = true;
    };
  }, [area]);

  useEffect(() => {
    if (!ready || !data) return;
    const { world, rapier } = ctx;
    const colliders: ReturnType<typeof world.createCollider>[] = [];
    let built: InstancedMesh[] = [];
    let frame = 0;
    // City colliders reach the query pipeline a frame or two after "ready": wait until a ray hits.
    const probe = () => {
      const [x, z] = data.trees.length ? data.trees : data.lamps;
      if (x !== undefined && groundAt(ctx, x, z) === undefined) {
        frame = requestAnimationFrame(probe);
        return;
      }
      built = build(data);
      setMeshes(built);
    };
    frame = requestAnimationFrame(probe);
    return () => {
      cancelAnimationFrame(frame);
      for (const c of colliders) world.removeCollider(c, false);
      for (const mesh of built) mesh.dispose();
      setMeshes([]);
    };

    function build(data: PropsFile): InstancedMesh[] {
      const o = new Object3D();
      const m = new Matrix4();
      const treeStep = 4 * QUALITY[quality].treeStride;

      const lamps: [number, number, number, number, number][] = [];
      for (let k = 0; k < data.lamps.length; k += 4) {
        const [x, z, heading, arms] = data.lamps.slice(k, k + 4);
        const y = groundAt(ctx, x, z);
        if (y !== undefined) lamps.push([x, y, z, heading, arms]);
      }
      const trees: [number, number, number, number, number][] = [];
      for (let k = 0; k < data.trees.length; k += treeStep) {
        const [x, z, scale, variant] = data.trees.slice(k, k + 4);
        const y = groundAt(ctx, x, z);
        if (y !== undefined) trees.push([x, y, z, scale, variant]);
      }

      const poles = new InstancedMesh(parts.pole, parts.metal, lamps.length);
      const armCount = lamps.reduce((n, l) => n + l[4], 0);
      const armMesh = new InstancedMesh(parts.arm, parts.metal, armCount);
      let a = 0;
      lamps.forEach(([x, y, z, heading, arms], i) => {
        poles.setMatrixAt(i, m.makeTranslation(x, y, z));
        for (let s = 0; s < arms; s++) {
          o.position.set(x, y, z);
          o.rotation.set(0, heading + s * Math.PI, 0);
          o.updateMatrix();
          armMesh.setMatrixAt(a++, o.matrix);
        }
        colliders.push(world.createCollider(rapier.ColliderDesc.cylinder(POLE_H / 2, 0.12).setTranslation(x, y + POLE_H / 2, z)));
      });

      const trunks = new InstancedMesh(parts.trunk, parts.bark, trees.length);
      const crowns = new InstancedMesh(parts.crown, parts.leaves, trees.length);
      trees.forEach(([x, y, z, scale, variant], i) => {
        o.position.set(x, y, z);
        o.rotation.set(0, (x * 12.9898 + z * 78.233) % (2 * Math.PI), 0);
        o.scale.setScalar(scale);
        o.updateMatrix();
        trunks.setMatrixAt(i, o.matrix);
        const [sx, sy, sz] = CROWN[variant] ?? CROWN[0];
        o.position.y = y + (TRUNK_H + sy * 0.7) * scale;
        o.scale.set(sx * scale, sy * scale, sz * scale);
        o.updateMatrix();
        crowns.setMatrixAt(i, o.matrix);
        crowns.setColorAt(i, LEAF[(i * 7 + variant) % LEAF.length]);
        colliders.push(world.createCollider(rapier.ColliderDesc.cylinder((TRUNK_H * scale) / 2, 0.22 * scale).setTranslation(x, y + (TRUNK_H * scale) / 2, z)));
      });

      const all = [poles, armMesh, trunks, crowns];
      for (const mesh of all) {
        mesh.matrixAutoUpdate = false;
        mesh.computeBoundingSphere();
      }
      return all;
    }
  }, [ready, data, ctx, parts, quality]);

  return (
    <>
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </>
  );
}
