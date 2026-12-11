// Loads a citygen area (apps/game/public/city/<area>/) and adds its tiles to the scene,
// with static Rapier colliders built from the same meshes.
// M1 loads every tile of the 1 km² area; streaming by distance arrives in M6.

import { useRapier } from "@react-three/rapier";
import { useEffect, useState } from "react";
import { type Group, type Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { useGame } from "../store";
import { cityColliders } from "./ground";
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
            prepareTile(gltf.scene, (vertices, indices) => {
              const c = world.createCollider(rapier.ColliderDesc.trimesh(vertices, indices).setFriction(0));
              colliders.push(c);
              cityColliders.add(c.handle);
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
        world.removeCollider(c, false);
      }
    };
  }, [area, world, rapier]);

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
function prepareTile(scene: Group, addCollider: (vertices: Float32Array, indices: Uint32Array) => void) {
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
    addCollider(vertices, new Uint32Array(index.array));
  });
}
