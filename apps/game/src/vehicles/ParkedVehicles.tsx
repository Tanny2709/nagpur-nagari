// Draws the parked vehicles (parked.ts) on the tiles streamed in: an instanced mesh per kind per
// tile, painted per vehicle, each vehicle with a box collider so you can't walk or drive through
// it. A tile's are rebuilt when the player takes one or leaves one there.

import { equipped } from "../game/progress";
import { cityFile } from "../world/cityData";
import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo } from "react";
import { Color, Fog, Group, InstancedMesh, Object3D, Quaternion, Vector3 } from "three";
import { SCOOTER_PARK } from "../config";
import { mulberry32 } from "../game/math";
import { useGame } from "../store";
import { groundAt } from "../world/ground";
import { type ColliderDesc, NearColliders } from "../world/nearColliders";
import { cityStream } from "../world/tiles";
import { playerPose } from "../player/LocalPlayer";
import { vehicleMaterial } from "../world/vehicleModels";
import { wholeGeometry } from "./models";
import { type ParkedVehicle, parked } from "./parked";
import { type DriveKind, PARKED_KINDS, SPECS } from "./specs";

const UP = new Vector3(0, 1, 0);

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
    place("scooter", SCOOTER_PARK.x, SCOOTER_PARK.z, SCOOTER_PARK.heading, equipped("paint") ?? OWN_PAINT, true);
    cityFile(area, "props.json")
      .then((d) => {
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

  // Per tile: built when the tile streams in (once its ground answers ray queries), again when a
  // vehicle on it is taken or left there, and dropped when the tile goes.
  const root = useMemo(() => new Group(), []);
  const built = useMemo(() => new Map<string, { meshes: InstancedMesh[]; colliders: NearColliders }>(), [ctx]);
  const drop = (id: string) => {
    const b = built.get(id);
    if (!b) return;
    b.colliders.clear(ctx.world);
    for (const m of b.meshes) {
      root.remove(m);
      m.dispose();
    }
    built.delete(id);
  };
  useEffect(() => {
    // A taken vehicle's collider goes at once, before the player moves into its place.
    parked.onTake = (id) => {
      for (const b of built.values()) b.colliders.delete(ctx.world, id);
    };
    return () => {
      parked.onTake = undefined;
      for (const id of [...built.keys()]) drop(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, built]);

  useFrame(({ scene, camera }) => {
    // Tiles that went, or whose vehicles changed.
    for (const id of [...built.keys()]) if (!cityStream.tiles.has(id) || parked.dirty.has(id)) drop(id);
    // Build at most two tiles a frame.
    let budget = 2;
    for (const id of cityStream.tiles) {
      if (budget <= 0) break;
      if (built.has(id)) continue;
      const list = parked.byTile.get(id) ?? [];
      // Heights first; if the ground isn't answering yet, try this tile again next frame.
      let waiting = false;
      for (const v of list) {
        if (Number.isFinite(v.y)) continue;
        const y = groundAt(ctx, v.x, v.z);
        if (y === undefined) waiting = true;
        else v.y = y;
      }
      if (waiting) continue;
      parked.dirty.delete(id);
      const [i, j] = id.split("_").map(Number);
      built.set(id, buildTile(list, { i, j }));
      budget--;
    }
    for (const b of built.values()) b.colliders.update(ctx.world, playerPose.x, playerPose.z, cityStream.tileSize);
    // Tiles wholly beyond the fog aren't drawn.
    const far = scene.fog instanceof Fog ? scene.fog.far : Infinity;
    for (const b of built.values())
      for (const m of b.meshes) {
        const s = m.boundingSphere;
        if (s) m.visible = Math.hypot(s.center.x - camera.position.x, s.center.z - camera.position.z) - s.radius < far;
      }
  });

  /** One instanced mesh per kind, painted per vehicle, and a fixed box collider for each. */
  function buildTile(list: ParkedVehicle[], tile: { i: number; j: number }) {
    const { rapier } = ctx;
    const descs = new Map<number, ColliderDesc>();
    const q = new Quaternion();
    for (const v of list) {
      const b = SPECS[v.kind].body;
      q.setFromAxisAngle(UP, v.heading);
      const desc = rapier.ColliderDesc.cuboid(b.hx, b.hy, b.hz)
        .setTranslation(v.x, v.y + b.clearance + b.hy, v.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
      descs.set(v.id, desc);
    }
    const o = new Object3D();
    const c = new Color();
    const meshes = PARKED_KINDS.flatMap((kind) => {
      const of = list.filter((v) => v.kind === kind);
      if (!of.length) return [];
      const mesh = new InstancedMesh(geoms[kind], material, of.length);
      of.forEach((v, i) => {
        o.position.set(v.x, v.y, v.z);
        o.rotation.set(0, v.heading, 0);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        mesh.setColorAt(i, c.set(v.paint));
      });
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.name = `parked-${kind}`;
      root.add(mesh);
      return [mesh];
    });
    return { meshes, colliders: new NearColliders(tile, descs) };
  }

  return <primitive object={root} />;
}
