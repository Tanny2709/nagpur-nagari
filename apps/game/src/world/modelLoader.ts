// Loads the procedurally-generated GLB models from public/models/ at runtime.
// Falls back to the existing box geometry if loading fails (e.g. the tool hasn't been run).
//
// GLTF attribute name mapping (GLTFLoader remaps GLTF semantics → THREE.js names):
//   POSITION → position  ✓
//   NORMAL   → normal    ✓
//   COLOR_0  → color     ✓  (THREE.js does this automatically)
//   _LIMB    → _LIMB     — needs renaming to "limb" for the people shader

import { type BufferGeometry } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Cache — holds the geometry for each model after first load. */
const cache = new Map<string, BufferGeometry>();

/** Extract the first mesh geometry from a loaded GLTF scene and remap attribute names. */
function extract(gltf: Awaited<ReturnType<GLTFLoader["loadAsync"]>>): BufferGeometry | null {
  let geo: BufferGeometry | null = null;
  gltf.scene.traverse((o) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!geo && (o as any).isMesh) geo = (o as any).geometry as BufferGeometry;
  });
  if (!geo) return null;
  // Rename _LIMB → limb so the existing peopleMaterial() shader finds it.
  const g = geo as BufferGeometry;
  if (g.attributes["_LIMB"] && !g.attributes["limb"]) {
    g.setAttribute("limb", g.attributes["_LIMB"]);
    g.deleteAttribute("_LIMB");
  }
  return g;
}

/** Load a single model by name and category; cache on first use. */
export async function loadModel(
  name: string,
  category: "characters" | "vehicles",
): Promise<BufferGeometry | null> {
  const key = `${category}/${name}`;
  if (cache.has(key)) return cache.get(key)!;
  try {
    const gltf = await loader.loadAsync(`/models/${category}/${name}.glb`);
    const geo = extract(gltf);
    if (geo) {
      cache.set(key, geo);
      return geo;
    }
  } catch {
    /* GLB not found (tool not run yet) — caller falls back to box geometry */
  }
  return null;
}

export const CHARACTER_NAMES = ["man", "woman", "olderMan", "olderWoman", "teen", "child"] as const;
export const VEHICLE_NAMES   = ["bike", "cycle", "auto", "car", "bus", "tempo"] as const;

/** Load all 6 character models; returns null slots for any that fail. */
export async function preloadCharacters(): Promise<(BufferGeometry | null)[]> {
  return Promise.all(CHARACTER_NAMES.map((n) => loadModel(n, "characters")));
}

/** Load all 6 vehicle models; returns null slots for any that fail. */
export async function preloadVehicles(): Promise<(BufferGeometry | null)[]> {
  return Promise.all(VEHICLE_NAMES.map((n) => loadModel(n, "vehicles")));
}
