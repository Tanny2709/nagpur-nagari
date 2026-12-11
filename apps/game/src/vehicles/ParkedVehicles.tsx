// Draws the parked vehicles (parked.ts) as instanced meshes per kind and area, painted per vehicle, each
// with a box collider so you can't walk or drive through them. Rebuilt whenever the player
// takes one or leaves one: that's rare, and a rebuild is a few hundred matrices.

import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useState } from "react";
import { Color, Fog, InstancedMesh, Object3D, Quaternion, Vector3 } from "three";
import { SCOOTER_PARK } from "../config";
import { mulberry32 } from "../game/math";
import { useGame } from "../store";
import { groundAt } from "../world/ground";
import { vehicleMaterial } from "../world/vehicleModels";
import { wholeGeometry } from "./models";
import { type ParkedVehicle, parked } from "./parked";
import { type DriveKind, PARKED_KINDS, SPECS } from "./specs";

const UP = new Vector3(0, 1, 0);
/** Side of a mesh chunk (m), as for the street props. */
const CHUNK_M = 250;

/** The player's scooter is red. */
export const OWN_PAINT = "#d9381e";

export function ParkedVehicles({ area }: { area: string }) {
  const ctx = useRapier();
  const ready = useGame((s) => s.city?.status === "ready");
  const material = useMemo(() => vehicleMaterial(), []);
  const geoms = useMemo(() => Object.fromEntries(PARKED_KINDS.map((k) => [k, wholeGeometry(k)])) as Record<DriveKind, ReturnType<typeof wholeGeometry>>, []);
  useEffect(
    () => () => {
      material.dispose();
      Object.values(geoms).forEach((g) => g.dispose());
    },
    [material, geoms],
  );
  const [meshes, setMeshes] = useState<InstancedMesh[]>([]);
  const [version, setVersion] = useState(-1);

  // Fill the store once the city is down (heights need its colliders).
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    parked.clear();
    const rand = mulberry32(5);
    const place = (kind: DriveKind, x: number, z: number, heading: number, paint: string, own = false) => {
      // The height may not be found yet (new colliders reach the ray queries a frame or two
      // late): those are filled in below.
      parked.add({ kind, x, z, y: groundAt(ctx, x, z) ?? Number.NaN, heading, paint, own });
    };
    place("scooter", SCOOTER_PARK.x, SCOOTER_PARK.z, SCOOTER_PARK.heading, OWN_PAINT, true);
    fetch(`/city/${area}/props.json`)
      .then((r) => (r.ok ? r.json() : undefined))
      .then((d: { parked?: number[] } | undefined) => {
        if (cancelled || !d?.parked) return;
        const p = d.parked;
        for (let k = 0; k < p.length; k += 4) {
          const kind = PARKED_KINDS[p[k + 3]];
          if (!kind) continue;
          const paints = SPECS[kind].paints;
          // props.json headings turn a -z-facing model; ours face +z.
          place(kind, p[k], p[k + 1], p[k + 2] + Math.PI, paints[Math.floor(rand() * paints.length)]);
        }
      })
      .catch((e) => console.warn("parked vehicles: none", e));
    return () => {
      cancelled = true;
      parked.clear();
    };
  }, [ready, area, ctx]);

  // Colliders follow the store: one fixed box per vehicle, by id.
  const colliders = useMemo(() => new Map<number, ReturnType<typeof ctx.world.createCollider>>(), [ctx]);
  useEffect(() => {
    parked.onTake = (id) => {
      const c = colliders.get(id);
      if (c) ctx.world.removeCollider(c, false);
      colliders.delete(id);
    };
    return () => {
      parked.onTake = undefined;
      for (const c of colliders.values()) ctx.world.removeCollider(c, false);
      colliders.clear();
    };
  }, [ctx, colliders]);

  useFrame(({ scene, camera }) => {
    // Chunks wholly beyond the fog aren't drawn.
    const far = scene.fog instanceof Fog ? scene.fog.far : Infinity;
    for (const m of meshes) {
      const b = m.boundingSphere;
      if (b) m.visible = Math.hypot(b.center.x - camera.position.x, b.center.z - camera.position.z) - b.radius < far;
    }
    let found = 0;
    for (const v of parked.list) {
      if (Number.isFinite(v.y) || found > 60) continue;
      const y = groundAt(ctx, v.x, v.z);
      if (y !== undefined) [v.y, found] = [y, found + 1];
    }
    if (found) parked.version++;
    if (parked.version === version) return;
    setVersion(parked.version);
    const { world, rapier } = ctx;
    const ids = new Set(parked.list.map((v) => v.id));
    for (const [id, c] of colliders) {
      if (ids.has(id)) continue;
      world.removeCollider(c, false);
      colliders.delete(id);
    }
    const q = new Quaternion();
    for (const v of parked.list) {
      if (colliders.has(v.id) || !Number.isFinite(v.y)) continue;
      const b = SPECS[v.kind].body;
      q.setFromAxisAngle(UP, v.heading);
      const desc = rapier.ColliderDesc.cuboid(b.hx, b.hy, b.hz)
        .setTranslation(v.x, v.y + b.clearance + b.hy, v.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
      colliders.set(v.id, world.createCollider(desc));
    }
    // Meshes: one per kind per CHUNK_M square, so the camera skips those out of view.
    const o = new Object3D();
    const c = new Color();
    const groups = new Map<string, ParkedVehicle[]>();
    for (const v of parked.list) {
      if (!Number.isFinite(v.y)) continue;
      const key = `${v.kind}:${Math.floor(v.x / CHUNK_M)},${Math.floor(v.z / CHUNK_M)}`;
      groups.set(key, [...(groups.get(key) ?? []), v]);
    }
    const next = [...groups.values()].map((list) => {
      const kind = list[0].kind;
      const mesh = new InstancedMesh(geoms[kind], material, list.length);
      list.forEach((v, i) => {
        o.position.set(v.x, v.y, v.z);
        o.rotation.set(0, v.heading, 0);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        mesh.setColorAt(i, c.set(v.paint));
      });
      mesh.computeBoundingSphere();
      mesh.name = `parked-${kind}`;
      return mesh;
    });
    setMeshes((old) => {
      old.forEach((m) => m.dispose());
      return next;
    });
  });

  return (
    <>
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </>
  );
}
