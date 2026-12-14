// Streams a citygen area (apps/game/public/city/<area>/) in and out around the player: tiles
// within the fog's reach (plus a margin, and further ahead when moving fast) are fetched and
// added to the scene with static Rapier colliders built from the same meshes; tiles left far
// behind are dropped. The city is "ready" once the tiles round the spawn point are in.
//
// Nothing here may stall a frame: tiles download a few at a time, one goes into the scene a
// frame, and the costly step (building physics colliders from its meshes) is spread over the
// frames after, a few milliseconds' worth each.

import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { Fog, Group, type Material, type Mesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { SPAWN } from "../config";
import { START_AT } from "../debug";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { cityColliders, citySurface } from "./ground";
import { CITY_MATERIALS, SOLID } from "./materials";
import { cityStream, tileDistance } from "./tiles";

export { cityStream, tileAt, tileDistance } from "./tiles";

export interface CityManifest {
  version: 1;
  area: string;
  tileSize: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  tiles: CityTile[];
  roadgraph: { url: string };
  places?: { name: string; x: number; z: number }[];
  attribution: string[];
}
export interface CityTile {
  id: string;
  i: number;
  j: number;
  url: string;
  bytes: number;
  triangles: number;
}

/** Tiles are fetched within the fog's far end plus this (m), and dropped beyond it plus DROP_M. */
export const LOAD_MARGIN_M = 200;
export const DROP_MARGIN_M = 450;
/** Moving, the ring's centre leads the player by this many seconds of travel (capped). */
const LEAD_S = 5;
const LEAD_MAX_M = 250;
/** At most this many tiles downloading at once. */
const PARALLEL = 4;
/** The game starts once every tile within this of the spawn point is in. */
const START_RADIUS_M = 300;
/** Time (ms) a frame may spend building tile colliders once the game is running. */
const COLLIDER_MS = 4;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function loadManifest(area: string): Promise<CityManifest> {
  const res = await fetch(`/city/${area}/manifest.json`);
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) {
    throw new Error(`City "${area}" not built. Run: pnpm citygen --area ${area}`);
  }
  return res.json();
}

/** The first of `areas` that's been built (has a manifest), or the last one to report it missing. */
export async function pickArea(areas: readonly string[]): Promise<string> {
  for (const a of areas) {
    const res = await fetch(`/city/${a}/manifest.json`).catch(() => undefined);
    if (res?.ok && (res.headers.get("content-type") ?? "").includes("json")) return a;
  }
  return areas[areas.length - 1];
}

/**
 * Which tiles to fetch and which to drop, nearest first. `centre` is where the ring sits (ahead
 * of a moving player); `at` is the player, whose own surroundings always come first.
 */
export function plan(tiles: CityTile[], size: number, at: { x: number; z: number }, centre: { x: number; z: number }, reach: number, have: (id: string) => boolean) {
  const load: { t: CityTile; d: number }[] = [];
  const drop: string[] = [];
  for (const t of tiles) {
    const d = tileDistance(t, size, at.x, at.z);
    const ahead = tileDistance(t, size, centre.x, centre.z);
    if (!have(t.id) && Math.min(d, ahead) < reach + LOAD_MARGIN_M) load.push({ t, d: Math.min(d, ahead + 50) });
    else if (have(t.id) && Math.min(d, ahead) > reach + DROP_MARGIN_M) drop.push(t.id);
  }
  load.sort((a, b) => a.d - b.d);
  return { load: load.map((l) => l.t), drop };
}

interface Loaded {
  t: CityTile;
  group: Group;
  /** Solid meshes still waiting for their colliders. */
  pending: Mesh[];
  colliders: ReturnType<ReturnType<typeof useRapier>["world"]["createCollider"]>[];
}

export function World({ area }: { area: string }) {
  const { world, rapier } = useRapier();
  const root = useMemo(() => new Group(), []);
  const s = useRef({
    manifest: undefined as CityManifest | undefined,
    loaded: new Map<string, Loaded>(),
    loading: new Set<string>(),
    /** Downloaded and decoded, waiting their turn to go into the scene. */
    arrived: [] as { t: CityTile; scene: Group }[],
    /** Tiles the game waits for before it starts. */
    startSet: new Set<string>(),
    started: false,
    last: { x: 0, z: 0, t: 0 },
    lead: { x: 0, z: 0 },
    nextPlan: 0,
    generation: 0,
  });

  useEffect(() => {
    const st = s.current;
    const generation = ++st.generation;
    (async () => {
      try {
        const manifest = await loadManifest(area);
        if (generation !== st.generation) return;
        st.manifest = manifest;
        cityStream.tileSize = manifest.tileSize;
        cityStream.places = manifest.places ?? [];
        cityStream.bounds = manifest.bounds;
        const spawn = START_AT ?? SPAWN;
        for (const t of manifest.tiles) if (tileDistance(t, manifest.tileSize, spawn.x, spawn.z) < START_RADIUS_M) st.startSet.add(t.id);
        cityStream.total = manifest.tiles.length;
        useGame.setState({ city: { status: "loading", loaded: 0, total: st.startSet.size } });
      } catch (e) {
        if (generation === st.generation) useGame.setState({ city: { status: "error", loaded: 0, total: 0, error: (e as Error).message } });
      }
    })();
    return () => {
      st.generation++;
      for (const l of st.loaded.values()) unload(l);
      st.loaded.clear();
      cityStream.tiles.clear();
      cityStream.version++;
      st.loading.clear();
      st.arrived.length = 0;
      st.startSet.clear();
      st.started = false;
      st.manifest = undefined;
      root.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, world, rapier]);

  function unload(l: Loaded) {
    for (const c of l.colliders) {
      cityColliders.delete(c.handle);
      citySurface.delete(c.handle);
      world.removeCollider(c, false);
    }
    root.remove(l.group);
    l.group.traverse((o) => (o as Mesh).isMesh && (o as Mesh).geometry.dispose()); // materials are shared
  }

  useFrame(({ camera, scene }) => {
    const st = s.current;
    const m = st.manifest;
    if (!m) return;
    const far = scene.fog instanceof Fog ? scene.fog.far : 750;
    const spawn = START_AT ?? SPAWN;
    const at = playerPose.ready ? { x: playerPose.x, z: playerPose.z } : { x: spawn.x, z: spawn.z };

    // Lead the ring in the direction of travel, so tiles arrive before they're needed.
    const now = performance.now() / 1000; // not the R3F clock: it restarts after the pause map
    const dt = now - st.last.t;
    if (dt > 0.2) {
      const k = Math.min(LEAD_S / dt, 1e3);
      let lx = (at.x - st.last.x) * k,
        lz = (at.z - st.last.z) * k;
      const len = Math.hypot(lx, lz);
      if (len > LEAD_MAX_M) [lx, lz] = [(lx / len) * LEAD_MAX_M, (lz / len) * LEAD_MAX_M];
      st.lead = len > 2000 ? { x: 0, z: 0 } : { x: lx, z: lz }; // a teleport isn't travel
      st.last = { x: at.x, z: at.z, t: now };
    }

    // Plan a few times a second.
    if (now >= st.nextPlan) {
      st.nextPlan = now + 0.25;
      const { load, drop } = plan(m.tiles, m.tileSize, at, { x: at.x + st.lead.x, z: at.z + st.lead.z }, far, (id) => st.loaded.has(id) || st.loading.has(id));
      for (const id of drop) {
        const l = st.loaded.get(id);
        if (l) unload(l);
        st.loaded.delete(id);
        cityStream.tiles.delete(id);
        cityStream.version++;
      }
      const generation = st.generation;
      for (const t of load) {
        if (st.loading.size >= PARALLEL) break;
        st.loading.add(t.id);
        loader
          .loadAsync(`/city/${area}/${t.url}`)
          .then((gltf) => {
            if (generation !== st.generation) return;
            st.arrived.push({ t, scene: gltf.scene });
          })
          .catch((e) => {
            console.warn(`tile ${t.id}:`, e);
            if (generation === st.generation) st.loading.delete(t.id); // tried again on a later plan
          });
      }
    }

    // One arrived tile a frame into the scene (nearest first). Its colliders follow over the
    // next frames, a few milliseconds' worth a frame (more while the loading screen is up); things
    // placed on the ground wait for a tile until they're all in.
    if (st.arrived.length) {
      st.arrived.sort((a, b) => tileDistance(a.t, m.tileSize, at.x, at.z) - tileDistance(b.t, m.tileSize, at.x, at.z));
      const { t, scene: tile } = st.arrived.shift()!;
      st.loading.delete(t.id);
      const pending = prepareTile(tile);
      root.add(tile);
      st.loaded.set(t.id, { t, group: tile, colliders: [], pending });
      cityStream.bytes += t.bytes;
    }
    const t0 = performance.now();
    const budget = st.started ? COLLIDER_MS : 40;
    const waiting = [...st.loaded.values()].filter((l) => l.pending.length).sort((a, b) => tileDistance(a.t, m.tileSize, at.x, at.z) - tileDistance(b.t, m.tileSize, at.x, at.z));
    for (const l of waiting) {
      while (l.pending.length && performance.now() - t0 < budget) {
        const mesh = l.pending.shift()!;
        const { vertices, indices } = worldGeometry(mesh);
        const c = world.createCollider(rapier.ColliderDesc.trimesh(vertices, indices).setFriction(0));
        l.colliders.push(c);
        cityColliders.add(c.handle);
        citySurface.set(c.handle, (mesh.material as Material).name);
      }
      if (l.pending.length) break;
      cityStream.tiles.add(l.t.id);
      cityStream.version++;
    }
    cityStream.lastAddMs = performance.now() - t0;
    if (!st.started && waiting.length) {
      const have = [...st.startSet].filter((id) => cityStream.tiles.has(id)).length;
      if (have === st.startSet.size) {
        st.started = true;
        useGame.setState((g) => ({ city: { ...g.city!, loaded: have, status: "ready" } }));
      } else useGame.setState((g) => ({ city: { ...g.city!, loaded: have } }));
    }
    cityStream.loaded = st.loaded.size;
    cityStream.loading = st.loading.size;

    // Hide tiles wholly beyond the fog.
    const { x, z } = camera.position;
    for (const [id, l] of st.loaded) {
      const [i, j] = id.split("_").map(Number);
      l.group.visible = tileDistance({ i, j }, m.tileSize, x, z) < far;
    }
  });

  return <primitive object={root} />;
}

// Surfaces that receive sun shadows (plan R1).
const SHADOW_RECEIVE = new Set(["terrain", "asphalt", "footpath", "median", "deck", "concrete", "park"]);
// Structures that cast shadows onto the ground.
const SHADOW_CAST = new Set(["building", "concrete", "deck"]);

/** Swaps in real materials, and returns the solid meshes (the ones that need colliders). */
function prepareTile(scene: Group): Mesh[] {
  scene.updateMatrixWorld(true);
  const solid: Mesh[] = [];
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const name = Array.isArray(mesh.material) ? "" : mesh.material.name;
    const mat = CITY_MATERIALS[name];
    if (mat) mesh.material = mat;
    mesh.matrixAutoUpdate = false; // static city
    mesh.castShadow = SHADOW_CAST.has(name);
    mesh.receiveShadow = SHADOW_RECEIVE.has(name);
    if (SOLID.has(name) && mesh.geometry.getIndex()) solid.push(mesh);
  });
  return solid;
}

/** A mesh's triangles in world space, for a trimesh collider. */
function worldGeometry(mesh: Mesh) {
  // Positions are quantized (KHR_mesh_quantization): read them through the mesh's world matrix.
  const pos = mesh.geometry.getAttribute("position");
  const vertices = new Float32Array(pos.count * 3);
  const e = mesh.matrixWorld.elements;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    vertices[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
    vertices[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    vertices[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return { vertices, indices: new Uint32Array(mesh.geometry.getIndex()!.array) };
}
