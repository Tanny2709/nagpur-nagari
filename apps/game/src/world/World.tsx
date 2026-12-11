// Loads a citygen area (apps/game/public/city/<area>/) and adds its tiles to the scene,
// with static Rapier colliders built from the same meshes.
// It loads every tile of the area, but draws only tiles that reach inside the fog (anything
// past the fog's far end would be invisible anyway). Streaming by distance arrives in M6.

import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useState } from "react";
import { Box3, Fog, type Group, type Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { useGame } from "../store";
import { cityColliders, citySurface } from "./ground";
import { CITY_MATERIALS, SOLID } from "./materials";

export interface CityManifest {
  version: 1;
  area: string;
  tileSize: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  tiles: { id: string; url: string; bytes: number; triangles: number }[];
  roadgraph: { url: string };
  attribution: string[];
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function loadManifest(area: string): Promise<CityManifest> {
  const res = await fetch(`/city/${area}/manifest.json`);
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) {
    throw new Error(`City "${area}" not built. Run: pnpm citygen --area ${area}`);
  }
  return res.json();
}

export function World({ area }: { area: string }) {
  const { world, rapier } = useRapier();
  const [tiles, setTiles] = useState<Group[]>([]);

  useEffect(() => {
    let cancelled = false;
    const colliders: ReturnType<typeof world.createCollider>[] = [];

    (async () => {
      try {
        const manifest = await loadManifest(area);
        useGame.setState({ city: { status: "loading", loaded: 0, total: manifest.tiles.length } });
        const groups = await Promise.all(
          manifest.tiles.map(async (t) => {
            const gltf = await loader.loadAsync(`/city/${area}/${t.url}`);
            if (cancelled) return gltf.scene;
            prepareTile(gltf.scene, (vertices, indices, material) => {
              const c = world.createCollider(rapier.ColliderDesc.trimesh(vertices, indices).setFriction(0));
              colliders.push(c);
              cityColliders.add(c.handle);
              citySurface.set(c.handle, material);
            });
            useGame.setState((s) => ({ city: { ...s.city!, loaded: (s.city?.loaded ?? 0) + 1 } }));
            return gltf.scene;
          }),
        );
        if (cancelled) return;
        setTiles(groups);
        useGame.setState((s) => ({ city: { ...s.city!, status: "ready" } }));
      } catch (e) {
        if (!cancelled) useGame.setState({ city: { status: "error", loaded: 0, total: 0, error: (e as Error).message } });
      }
    })();

    return () => {
      cancelled = true;
      for (const c of colliders) {
        cityColliders.delete(c.handle);
        citySurface.delete(c.handle);
        world.removeCollider(c, false);
      }
    };
  }, [area, world, rapier]);

  // Footprint of each tile on the ground, for hiding tiles wholly beyond the fog.
  const boxes = useMemo(() => tiles.map((g) => new Box3().setFromObject(g)), [tiles]);
  useFrame(({ camera, scene }) => {
    const far = scene.fog instanceof Fog ? scene.fog.far : Infinity;
    const { x, z } = camera.position;
    tiles.forEach((g, i) => {
      const b = boxes[i];
      const dx = Math.max(b.min.x - x, 0, x - b.max.x);
      const dz = Math.max(b.min.z - z, 0, z - b.max.z);
      g.visible = Math.hypot(dx, dz) < far;
    });
  });

  return (
    <>
      {tiles.map((g) => (
        <primitive key={g.uuid} object={g} />
      ))}
    </>
  );
}

const v = new Vector3();

/** Swaps in real materials and hands world-space geometry of solid meshes to `addCollider`. */
function prepareTile(scene: Group, addCollider: (vertices: Float32Array, indices: Uint32Array, material: string) => void) {
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const name = Array.isArray(mesh.material) ? "" : mesh.material.name;
    const mat = CITY_MATERIALS[name];
    if (mat) mesh.material = mat;
    mesh.matrixAutoUpdate = false; // static city
    if (!SOLID.has(name)) return;
    // Positions are quantized (KHR_mesh_quantization): read them through the mesh's world matrix.
    const pos = mesh.geometry.getAttribute("position");
    const vertices = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      vertices.set([v.x, v.y, v.z], i * 3);
    }
    const index = mesh.geometry.getIndex();
    if (!index) return;
    addCollider(vertices, new Uint32Array(index.array), name);
  });
}
