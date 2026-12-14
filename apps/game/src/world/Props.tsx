// Street lights and trees from props.json (tools/citygen/src/props.ts), as instanced meshes: a
// few draw calls however many there are. Each is dropped onto the city with a raycast, and gets a
// thin collider so the scooter can't ride through poles and trunks. After dusk the lamp heads
// glow and each throws a pool of light on the road: additive discs, not real lights, so 200
// street lights cost one draw call instead of 200 lights in every shader.
//
// The numerous props (trees, water tanks, stair rooms) are split into 250 m chunks, so the
// camera's frustum skips chunks off screen and chunks wholly beyond the fog are hidden.


import { useRapier } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  Group,
  BufferGeometry,
  LineBasicMaterial,
  LineSegments,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Fog,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { QUALITY } from "../quality";
import type { Quality } from "../save";
import { useGame } from "../store";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { groundAt } from "./ground";
import { cityFile } from "./cityData";
import { type ColliderDesc, NearColliders } from "./nearColliders";
import { cityStream, tileAt } from "./tiles";
import { playerPose } from "../player/LocalPlayer";
import { peopleMaterial } from "./peopleModels";
import { CANOPIES, VENDOR_KINDS, VENDOR_SHIRTS, vendorGeometry } from "./vendorModels";
import { nightUniform } from "./sky";
import { weather } from "./weather";

/** Increases each frame; the crown vertex shader reads it for wind sway (plan R4). */
export const windTimeUniform = { value: 0 };

/** Lamp posts, utility poles, wires and stalls are drawn within this (m); they're thin. */
const SLIM_PROPS_M = 300;

export interface PropsFile {
  trees: number[];
  lamps: number[];
  /** [x, z, heading] per utility pole, and [a, b] pole pairs joined by wires (absent before M2). */
  poles?: number[];
  wires?: number[];
  /** Rooftop water tanks [x, y, z, scale] and stair rooms [x, y, z, w, d, h, rotY], y included. */
  tanks?: number[];
  stairs?: number[];
  /** [x, z, heading, kind] per street vendor (absent before M3). */
  vendors?: number[];
  /** [x, z, heading, width] per speed bump (yellow-black hump). Added by citygen plan R5. */
  speedBumps?: number[];
  /** [x, z, heading] per bus stop shelter. Added by citygen plan R5. */
  busStops?: number[];
  /**
   * Near-geometry building kit [x, y, z, kind, rotY, scale].
   * kind 0 = AC unit, 1 = balcony slab, 2 = dish antenna. Added by citygen plan R4.
   */
  kits?: number[];
}

const UTILITY_POLE_H = 8;
/** Side of a prop chunk, in metres (the tile size). */
const CHUNK_M = 250;

/** One instanced mesh per CHUNK_M square that has any instances. */
function chunked(geometry: BufferGeometry, material: Material, items: { matrix: Matrix4; color?: Color }[]): InstancedMesh[] {
  const groups = new Map<string, typeof items>();
  const p = new Vector3();
  for (const it of items) {
    p.setFromMatrixPosition(it.matrix);
    const key = `${Math.floor(p.x / CHUNK_M)},${Math.floor(p.z / CHUNK_M)}`;
    const g = groups.get(key);
    if (g) g.push(it);
    else groups.set(key, [it]);
  }
  return [...groups.values()].map((g) => {
    const mesh = new InstancedMesh(geometry, material, g.length);
    g.forEach((it, i) => {
      mesh.setMatrixAt(i, it.matrix);
      if (it.color) mesh.setColorAt(i, it.color);
    });
    mesh.userData.chunk = true;
    return mesh;
  });
}
/**
 * Vendor stalls, one instanced mesh per kind per CHUNK_M square. Each chunk gets its own copy
 * of the geometry for the per-stall attributes peopleMaterial reads (vendor's shirt and skin).
 */
function vendorChunks(geoms: BufferGeometry[], material: Material, items: { matrix: Matrix4; kind: number; seed: number }[]): InstancedMesh[] {
  const groups = new Map<string, typeof items>();
  const p = new Vector3();
  for (const it of items) {
    p.setFromMatrixPosition(it.matrix);
    const key = `${it.kind}:${Math.floor(p.x / CHUNK_M)},${Math.floor(p.z / CHUNK_M)}`;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  const c = new Color();
  return [...groups.values()].map((g) => {
    const geometry = geoms[g[0].kind].clone();
    const shirt = new Float32Array(g.length * 3);
    const skin = new Float32Array(g.length);
    const mesh = new InstancedMesh(geometry, material, g.length);
    g.forEach((it, i) => {
      mesh.setMatrixAt(i, it.matrix);
      mesh.setColorAt(i, c.set(CANOPIES[(it.seed * 5 + 3) % CANOPIES.length]));
      c.set(VENDOR_SHIRTS[(it.seed * 3 + 1) % VENDOR_SHIRTS.length]);
      shirt.set([c.r, c.g, c.b], i * 3);
      skin[i] = ((it.seed * 37) % 100) / 100;
    });
    geometry.setAttribute("aWalk", new InstancedBufferAttribute(new Float32Array(g.length * 2), 2));
    geometry.setAttribute("aSkin", new InstancedBufferAttribute(skin, 1));
    geometry.setAttribute("aLower", new InstancedBufferAttribute(shirt, 3));
    mesh.userData.chunk = true;
    mesh.userData.ownsGeometry = true;
    mesh.name = "vendors";
    return mesh;
  });
}

/** Wire attachment points across the cross-arm, metres from the pole. */
const WIRE_OFFSETS = [-0.65, 0, 0.65];
const WIRE_SEGMENTS = 8;

const POLE_H = 9;
const ARM_REACH = 1.7;
const POOL_RADIUS = 7;
/** Warm white: between old sodium lamps and the newer LED ones. */
const LAMP_LIGHT = new Color("#ffd49a");
const TRUNK_H = 2.4;
/** Tree leaf colours — includes gulmohar orange-red, monsoon bright, and dusty dry-season. */
const LEAF = [
  "#4f7a35", "#3f6b2f", "#62843f", "#557a3a",   // neem/peepal greens
  "#6b8c35", "#3a6b28",                           // darker rain-season
  "#c8742a", "#d4582a",                           // gulmohar orange-red blooms
  "#8fa84a", "#7a9840",                           // banyan/rain tree pale green
].map((c) => new Color(c));

/**
 * Tree crown shapes [sx, sy, sz]: mapped to IcosahedronGeometry scale.
 * 0-2: neem/peepal (wide flat), 3: ashoka (tall narrow), 4-5: gulmohar (medium),
 * 6: banyan (very wide low), 7: coconut (narrow feathery top).
 */
const CROWN: [number, number, number][] = [
  [2.4, 1.7, 2.4],   // 0 neem wide
  [2.0, 1.6, 2.0],   // 1 peepal round
  [2.8, 1.8, 2.6],   // 2 rain tree extra wide
  [0.9, 3.2, 0.9],   // 3 ashoka tall narrow
  [2.1, 2.0, 2.3],   // 4 gulmohar medium
  [1.8, 1.9, 2.0],   // 5 smaller tree
  [3.2, 1.2, 3.2],   // 6 banyan very wide flat
  [0.7, 2.6, 0.7],   // 7 coconut feathery top (small icosahedron at great height)
];

interface Built {
  meshes: (InstancedMesh | LineSegments)[];
  /** In the physics world only while the player is near the tile. */
  colliders?: NearColliders;
}

/**
 * Splits props.json by tile, so each tile's props are built when it streams in. A wire goes with
 * the tile of its first pole, its pole numbers renumbered within the tile (the far pole is
 * copied in when it's on another tile). `probe` is a spot to test for ground before building.
 */
export function splitByTile(d: PropsFile, size = CHUNK_M) {
  const cells = new Map<string, { data: Required<PropsFile>; probe: [number, number] }>();
  const cell = (x: number, z: number) => {
    const id = tileAt(x, z, size);
    let c = cells.get(id);
    if (!c) cells.set(id, (c = { data: { trees: [], lamps: [], poles: [], wires: [], tanks: [], stairs: [], vendors: [], speedBumps: [], busStops: [], kits: [] }, probe: [x, z] }));
    return c.data;
  };
  const each = (list: number[] | undefined, stride: number, xAt: number, zAt: number, key: keyof PropsFile) => {
    if (!list) return;
    for (let k = 0; k < list.length; k += stride) cell(list[k + xAt], list[k + zAt])[key]!.push(...list.slice(k, k + stride));
  };
  each(d.trees, 4, 0, 1, "trees");
  each(d.lamps, 4, 0, 1, "lamps");
  each(d.tanks, 4, 0, 2, "tanks");
  each(d.stairs, 7, 0, 2, "stairs");
  each(d.vendors, 4, 0, 1, "vendors");
  each(d.speedBumps, 4, 0, 1, "speedBumps");
  each(d.busStops, 3, 0, 1, "busStops");
  // kits use world-space y (not projected), so split by x/z index 0 and 2.
  if (d.kits) for (let k = 0; k < d.kits.length; k += 6) cell(d.kits[k], d.kits[k + 2]).kits!.push(...d.kits.slice(k, k + 6));
  // Poles, and the wires between them.
  const poles = d.poles ?? [];
  const index = new Map<string, Map<number, number>>(); // tile -> global pole -> local pole
  const local = (id: string, g: number) => {
    let m = index.get(id);
    if (!m) index.set(id, (m = new Map()));
    let l = m.get(g);
    if (l === undefined) {
      const data = cell(poles[g * 3], poles[g * 3 + 1]) && cells.get(id)!.data;
      l = data.poles.length / 3;
      data.poles.push(...poles.slice(g * 3, g * 3 + 3));
      m.set(g, l);
    }
    return l;
  };
  // Each pole on its own tile first, so a tile's own poles keep their places.
  for (let g = 0; g < poles.length / 3; g++) {
    const id = tileAt(poles[g * 3], poles[g * 3 + 1], size);
    cell(poles[g * 3], poles[g * 3 + 1]);
    local(id, g);
  }
  const wires = d.wires ?? [];
  for (let k = 0; k < wires.length; k += 2) {
    const [a, b] = [wires[k], wires[k + 1]];
    if (a * 3 >= poles.length || b * 3 >= poles.length) continue;
    const id = tileAt(poles[a * 3], poles[a * 3 + 1], size);
    cells.get(id)!.data.wires.push(local(id, a), local(id, b));
  }
  return cells;
}

export function Props({ area, quality }: { area: string; quality: Quality }) {
  const ctx = useRapier();
  const ready = useGame((s) => s.city?.status === "ready");
  const [data, setData] = useState<PropsFile>();
  const root = useMemo(() => new Group(), []);
  /** What's built, by tile id: the tile's props, made when its ground arrives, dropped with it. */
  const built = useRef(new Map<string, Built>());

  const parts = useMemo(() => {
    const metal = new MeshStandardMaterial({ color: "#8d8f8c", roughness: 0.5, metalness: 0.3 });
    const bark = new MeshStandardMaterial({ color: "#5b4632", roughness: 1 });
    // Crown material with wind-sway vertex shader (plan R4 §"Trees and green").
    const leaves = new MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true });
    leaves.onBeforeCompile = (s) => {
      s.uniforms.uWindTime = windTimeUniform;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uWindTime;")
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 wPos = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
            float wPhase = uWindTime * 1.1 + wPos.x * 0.08 + wPos.z * 0.06;
            float swayW = 0.13 * max(0.0, (position.y + 1.0) * 0.5);
            transformed.x += sin(wPhase) * swayW;
            transformed.z += sin(wPhase * 0.7 + 1.2) * swayW * 0.55;
          #endif`,
        );
    };
    leaves.customProgramCacheKey = () => "city-trees-sway";
    const pole = new CylinderGeometry(0.07, 0.11, POLE_H, 6).translate(0, POLE_H / 2, 0);
    const lampHead = new MeshStandardMaterial({ color: "#d9d6cc", roughness: 0.4, emissive: LAMP_LIGHT, emissiveIntensity: 0 });
    const poolMat = new MeshBasicMaterial({
      color: LAMP_LIGHT,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const arm = new BoxGeometry(1.8, 0.08, 0.08).translate(0.9, POLE_H - 0.1, 0);
    const head = new BoxGeometry(0.6, 0.14, 0.28).translate(ARM_REACH, POLE_H - 0.18, 0);
    // Brightest under the lamp, fading to nothing at the edge.
    const pool = new CircleGeometry(POOL_RADIUS, 24).rotateX(-Math.PI / 2);
    const fade = new Float32Array(pool.attributes.position.count * 3);
    for (let i = 0; i < pool.attributes.position.count; i++) {
      const r = Math.hypot(pool.attributes.position.getX(i), pool.attributes.position.getZ(i)) / POOL_RADIUS;
      fade.fill(Math.max(0, 1 - r) ** 1.5, i * 3, i * 3 + 3); // rim vertices land a hair past r = 1
    }
    pool.setAttribute("color", new Float32BufferAttribute(fade, 3));
    poolMat.vertexColors = true;
    const concrete = new MeshStandardMaterial({ color: "#a39e94", roughness: 0.9 });
    const wireMat = new LineBasicMaterial({ color: "#222222" });
    const utilityPole = mergeGeometries([
      new CylinderGeometry(0.08, 0.13, UTILITY_POLE_H, 4, 1, true).rotateY(Math.PI / 4).translate(0, UTILITY_POLE_H / 2, 0),
      new BoxGeometry(0.1, 0.1, 1.7).translate(0, UTILITY_POLE_H - 0.4, 0),
    ]);
    const trunk = new CylinderGeometry(0.13, 0.2, TRUNK_H, 5, 1, true).translate(0, TRUNK_H / 2, 0);
    const crown = new IcosahedronGeometry(1, 0);
    const tankMat = new MeshStandardMaterial({ color: "#1a1a1a", roughness: 0.4, metalness: 0.1 });
    const plaster = new MeshStandardMaterial({ color: "#c9c0ae", roughness: 0.95 });
    // Water tank: rectangular black plastic, typical Nagpur flat-roof look (plan R4).
    const tank = mergeGeometries([
      new BoxGeometry(1.1, 1.0, 0.8).translate(0, 0.5, 0),
      new BoxGeometry(1.14, 0.08, 0.84).translate(0, 1.04, 0),  // lid
      new CylinderGeometry(0.05, 0.05, 0.3, 8).translate(0.3, 1.19, 0.2), // inlet pipe
    ])!;
    const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    // Speed bump: low yellow hump with black stripes (plan R5).
    const bumpMat = new MeshStandardMaterial({ color: "#f9c01e", roughness: 0.9 });
    const bumpBlackMat = new MeshStandardMaterial({ color: "#1a1a1a", roughness: 0.9 });
    // A speed bump is 3 m wide × 0.1 m tall; black stripes are separate meshes placed by instance.
    const bumpGeom = mergeGeometries([
      new BoxGeometry(0.95, 0.1, 3.0).rotateX(0).translate(0, 0.05, 0),
    ])!;
    const bumpStripeGeom = mergeGeometries([
      new BoxGeometry(0.3, 0.102, 3.0).translate(-0.32, 0.051, 0),
      new BoxGeometry(0.3, 0.102, 3.0).translate(0.32, 0.051, 0),
    ])!;
    // Bus stop shelter: a bench, back wall, roof (plan R5).
    const busMat = new MeshStandardMaterial({ color: "#3a7a3a", roughness: 0.6 }); // green metal frame
    const busGlass = new MeshStandardMaterial({ color: "#4a6a7a", roughness: 0.2, transparent: true, opacity: 0.5 });
    const busStopGeom = mergeGeometries([
      new BoxGeometry(3.5, 0.08, 1.4).translate(0, 2.2, 0),  // roof
      new BoxGeometry(0.08, 2.2, 1.4).translate(-1.7, 1.1, 0),  // left post
      new BoxGeometry(0.08, 2.2, 1.4).translate(1.7, 1.1, 0),   // right post
      new BoxGeometry(3.5, 1.4, 0.06).translate(0, 1.0, -0.67), // back wall (glass)
      new BoxGeometry(3.3, 0.08, 1.2).translate(0, 0.44, 0.1),  // bench seat
      new BoxGeometry(3.3, 0.5, 0.06).translate(0, 0.6, -0.5),  // bench back
    ])!;
    const vendorMat = peopleMaterial();
    const vendorGeoms = Array.from({ length: VENDOR_KINDS }, (_, k) => vendorGeometry(k));

    // Building kit geometries (plan R4 §"Building near-geometry kit").
    const acMat = new MeshStandardMaterial({ color: "#e8e4de", roughness: 0.4 });
    const balconyMat = new MeshStandardMaterial({ color: "#c9c0ae", roughness: 0.9 });
    const dishMat = new MeshStandardMaterial({ color: "#c8c8c0", roughness: 0.4, metalness: 0.3 });
    // AC unit: white outdoor unit box with condenser grille lines on the face.
    const acGeom = mergeGeometries([
      new BoxGeometry(0.7, 0.4, 0.26).translate(0, 0, 0),         // body
      new BoxGeometry(0.65, 0.35, 0.03).translate(0, 0, -0.14),   // grille face (darker)
    ])!;
    // Balcony: thin slab with railing posts.
    const balconyGeom = mergeGeometries([
      new BoxGeometry(2.4, 0.1, 1.0).translate(0, 0, -0.5),
      ...[-1, 1].map((x) => new BoxGeometry(0.08, 0.9, 0.08).translate(x * 1.1, 0.5, -0.96)),
      new BoxGeometry(2.4, 0.06, 0.06).translate(0, 1.0, -0.96), // top rail
    ])!;
    // Dish antenna: a small shallow cylinder (the bowl).
    const dishGeom = new CylinderGeometry(0.22, 0.22, 0.04, 16).rotateX(Math.PI / 4);

    return { metal, bark, leaves, lampHead, poolMat, concrete, wireMat, tankMat, plaster, vendorMat, pole, arm, head, pool, utilityPole, tank, box, trunk, crown, vendorGeoms, bumpMat, bumpBlackMat, bumpGeom, bumpStripeGeom, busMat, busGlass, busStopGeom, acMat, balconyMat, dishMat, acGeom, balconyGeom, dishGeom };
  }, []);
  useEffect(() => () => Object.values(parts).forEach((p) => (Array.isArray(p) ? p.forEach((g) => g.dispose()) : p.dispose())), [parts]);

  useEffect(() => {
    let cancelled = false;
    cityFile(area, "props.json")
      .then((d) => !cancelled && d && setData(d))
      .catch((e) => console.warn("props: none", e));
    return () => {
      cancelled = true;
    };
  }, [area]);

  const cells = useMemo(() => (data ? splitByTile(data) : undefined), [data]);
  const drop = (id: string) => {
    const c = built.current.get(id);
    if (!c) return;
    c.colliders?.clear(ctx.world);
    for (const mesh of c.meshes) {
      root.remove(mesh);
      if (mesh instanceof LineSegments) mesh.geometry.dispose();
      else {
        if (mesh.userData.ownsGeometry) mesh.geometry.dispose();
        mesh.dispose();
      }
    }
    built.current.delete(id);
  };
  // Start again from nothing when the props, the quality or the physics world change.
  useEffect(
    () => () => {
      for (const id of [...built.current.keys()]) drop(id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cells, quality, ctx],
  );

  // Follow the streamed tiles: drop the props of tiles that went, and build one arrived tile's a
  // frame, once its colliders answer ray queries (a frame or two after they're added).
  useFrame(() => {
    if (!ready || !cells) return;
    for (const id of [...built.current.keys()]) if (!cityStream.tiles.has(id)) drop(id);
    for (const b of built.current.values()) b.colliders?.update(ctx.world, playerPose.x, playerPose.z, cityStream.tileSize);
    for (const id of cityStream.tiles) {
      if (built.current.has(id)) continue;
      const cell = cells.get(id);
      if (!cell) {
        built.current.set(id, { meshes: [] });
        continue;
      }
      if (groundAt(ctx, cell.probe[0], cell.probe[1]) === undefined) continue;
      const [i, j] = id.split("_").map(Number);
      const b = build(cell.data, { i, j });
      built.current.set(id, b);
      for (const mesh of b.meshes) root.add(mesh);
      break;
    }
  });

  function build(data: PropsFile, tile: { i: number; j: number }): Built {
    const { rapier } = ctx;
    const descs: ColliderDesc[] = [];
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
    const heads = new InstancedMesh(parts.head, parts.lampHead, armCount);
    const pools = new InstancedMesh(parts.pool, parts.poolMat, armCount);
    pools.name = "lamp-pools";
    let a = 0;
    lamps.forEach(([x, y, z, heading, arms], i) => {
      poles.setMatrixAt(i, m.makeTranslation(x, y, z));
      for (let s = 0; s < arms; s++) {
        o.position.set(x, y, z);
        o.rotation.set(0, heading + s * Math.PI, 0);
        o.updateMatrix();
        armMesh.setMatrixAt(a, o.matrix);
        heads.setMatrixAt(a, o.matrix);
        // rotation.y turns +x to (cos, 0, -sin): the pool sits under the head.
        const px = x + Math.cos(heading + s * Math.PI) * ARM_REACH,
          pz = z - Math.sin(heading + s * Math.PI) * ARM_REACH;
        // At the highest surface under it, so a raised footpath or median doesn't cut it off.
        let top = groundAt(ctx, px, pz) ?? y;
        for (let k = 0; k < 6; k++) {
          const g = groundAt(ctx, px + Math.cos(k) * 4, pz + Math.sin(k) * 4);
          if (g !== undefined && g < top + 0.5) top = Math.max(top, g);
        }
        pools.setMatrixAt(a++, m.makeTranslation(px, top + 0.03, pz));
      }
      descs.push(rapier.ColliderDesc.cylinder(POLE_H / 2, 0.12).setTranslation(x, y + POLE_H / 2, z));
    });

    const trunkItems: { matrix: Matrix4 }[] = [];
    const crownItems: { matrix: Matrix4; color: Color }[] = [];
    trees.forEach(([x, y, z, scale, variant], i) => {
      o.position.set(x, y, z);
      o.rotation.set(0, (x * 12.9898 + z * 78.233) % (2 * Math.PI), 0);
      o.scale.setScalar(scale);
      o.updateMatrix();
      trunkItems.push({ matrix: o.matrix.clone() });
      const [sx, sy, sz] = CROWN[variant] ?? CROWN[0];
      o.position.y = y + (TRUNK_H + sy * 0.7) * scale;
      o.scale.set(sx * scale, sy * scale, sz * scale);
      o.updateMatrix();
      crownItems.push({ matrix: o.matrix.clone(), color: LEAF[(i * 7 + variant) % LEAF.length] });
      descs.push(rapier.ColliderDesc.cylinder((TRUNK_H * scale) / 2, 0.22 * scale).setTranslation(x, y + (TRUNK_H * scale) / 2, z));
    });

    // Utility poles, and three sagging wires per span as one line mesh.
    const poleData = data.poles ?? [];
    const utility: { x: number; y: number; z: number; across: [number, number] }[] = [];
    for (let k = 0; k < poleData.length; k += 3) {
      const [x, z, heading] = poleData.slice(k, k + 3);
      const y = groundAt(ctx, x, z) ?? Number.NaN;
      // rotation.y turns +z to (sin, 0, cos): the cross-arm's direction.
      utility.push({ x, y, z, across: [Math.sin(heading), Math.cos(heading)] });
    }
    const placed = utility.filter((u) => Number.isFinite(u.y));
    const utilityMesh = new InstancedMesh(parts.utilityPole, parts.concrete, placed.length);
    placed.forEach((u, i) => {
      o.position.set(u.x, u.y, u.z);
      o.rotation.set(0, Math.atan2(u.across[0], u.across[1]), 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      utilityMesh.setMatrixAt(i, o.matrix);
      descs.push(rapier.ColliderDesc.cylinder(UTILITY_POLE_H / 2, 0.14).setTranslation(u.x, u.y + UTILITY_POLE_H / 2, u.z));
    });
    const wirePts: number[] = [];
    const wireData = data.wires ?? [];
    for (let k = 0; k < wireData.length; k += 2) {
      const a = utility[wireData[k]],
        b = utility[wireData[k + 1]];
      if (!a || !b || !Number.isFinite(a.y) || !Number.isFinite(b.y)) continue;
      // Keep wires from crossing when the two arms point opposite ways.
      const flip = a.across[0] * b.across[0] + a.across[1] * b.across[1] < 0 ? -1 : 1;
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      const sag = 0.012 * span;
      for (const off of WIRE_OFFSETS) {
        const ax = a.x + a.across[0] * off,
          az = a.z + a.across[1] * off,
          ay = a.y + UTILITY_POLE_H - 0.35;
        const bx = b.x + b.across[0] * off * flip,
          bz = b.z + b.across[1] * off * flip,
          by = b.y + UTILITY_POLE_H - 0.35;
        for (let t = 0; t < WIRE_SEGMENTS; t++) {
          for (const f of [t / WIRE_SEGMENTS, (t + 1) / WIRE_SEGMENTS]) wirePts.push(ax + (bx - ax) * f, ay + (by - ay) * f - sag * 4 * f * (1 - f), az + (bz - az) * f);
        }
      }
    }
    const wireGeom = new BufferGeometry();
    wireGeom.setAttribute("position", new Float32BufferAttribute(wirePts, 3));
    wireGeom.computeBoundingSphere();
    const wiresMesh = new LineSegments(wireGeom, parts.wireMat);
    wiresMesh.matrixAutoUpdate = false;

    pools.renderOrder = 1;
    pools.visible = false;
    // Roofs: heights come from citygen, so no raycasts.
    const tankData = data.tanks ?? [];
    const tankItems: { matrix: Matrix4 }[] = [];
    for (let k = 0; k < tankData.length; k += 4) {
      o.position.set(tankData[k], tankData[k + 1], tankData[k + 2]);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(tankData[k + 3]);
      o.updateMatrix();
      tankItems.push({ matrix: o.matrix.clone() });
    }
    const stairData = data.stairs ?? [];
    const stairItems: { matrix: Matrix4 }[] = [];
    for (let k = 0; k < stairData.length; k += 7) {
      const [x, y, z, w, d, h, rot] = stairData.slice(k, k + 7);
      o.position.set(x, y, z);
      o.rotation.set(0, rot, 0);
      o.scale.set(w, h, d);
      o.updateMatrix();
      stairItems.push({ matrix: o.matrix.clone() });
    }

    // Street vendors: dropped onto the ground, a collider round each stall.
    const vendorItems: { matrix: Matrix4; kind: number; seed: number }[] = [];
    const vd = data.vendors ?? [];
    const q = new Quaternion();
    for (let k = 0; k < vd.length; k += 4) {
      const [x, z, heading, kind] = vd.slice(k, k + 4);
      const y = groundAt(ctx, x, z);
      if (y === undefined) continue;
      o.position.set(x, y, z);
      o.rotation.set(0, heading, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      vendorItems.push({ matrix: o.matrix.clone(), kind, seed: k / 4 });
      q.setFromEuler(o.rotation);
      descs.push(
        rapier.ColliderDesc.cuboid(0.85, 0.6, 0.55)
          .setTranslation(x, y + 0.6, z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
      );
    }
    const vendorMeshes = vendorChunks(parts.vendorGeoms, parts.vendorMat, vendorItems);

    // Speed bumps (plan R5) — yellow with black stripes, low Rapier cuboid.
    const bumpData = data.speedBumps ?? [];
    const bumpItems: { matrix: Matrix4 }[] = [];
    const bumpStripeItems: { matrix: Matrix4 }[] = [];
    for (let k = 0; k < bumpData.length; k += 4) {
      const [x, z, heading] = bumpData.slice(k, k + 3);
      const y = groundAt(ctx, x, z);
      if (y === undefined) continue;
      o.position.set(x, y, z);
      o.rotation.set(0, heading, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      bumpItems.push({ matrix: o.matrix.clone() });
      bumpStripeItems.push({ matrix: o.matrix.clone() });
      descs.push(rapier.ColliderDesc.cuboid(0.48, 0.05, 1.5).setTranslation(x, y + 0.05, z));
    }
    // Bus stops (plan R5) — a shelter with a bench.
    const busData = data.busStops ?? [];
    const busItems: { matrix: Matrix4 }[] = [];
    for (let k = 0; k < busData.length; k += 3) {
      const [x, z, heading] = busData.slice(k, k + 3);
      const y = groundAt(ctx, x, z);
      if (y === undefined) continue;
      o.position.set(x, y, z);
      o.rotation.set(0, heading, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      busItems.push({ matrix: o.matrix.clone() });
      descs.push(rapier.ColliderDesc.cuboid(1.75, 1.1, 0.7).setTranslation(x, y + 1.1, z));
    }

    // Building kit items (plan R4 §"Building near-geometry kit"): AC units, balconies, dishes.
    // y is already in world space from citygen (no ground raycast needed).
    const kitData = data.kits ?? [];
    const acItems: { matrix: Matrix4 }[] = [];
    const balItems: { matrix: Matrix4 }[] = [];
    const dishItems: { matrix: Matrix4 }[] = [];
    for (let k = 0; k < kitData.length; k += 6) {
      const [x, y, z, kind, rotY, scale] = kitData.slice(k, k + 6);
      o.position.set(x, y, z);
      o.rotation.set(0, rotY, 0);
      o.scale.setScalar(scale);
      o.updateMatrix();
      if (kind === 0) acItems.push({ matrix: o.matrix.clone() });
      else if (kind === 1) balItems.push({ matrix: o.matrix.clone() });
      else dishItems.push({ matrix: o.matrix.clone() });
    }

    const all = [
      ...vendorMeshes,
      ...chunked(parts.acGeom, parts.acMat, acItems),
      ...chunked(parts.balconyGeom, parts.balconyMat, balItems),
      ...chunked(parts.dishGeom, parts.dishMat, dishItems),
      poles,
      armMesh,
      heads,
      pools,
      utilityMesh,
      ...chunked(parts.tank, parts.tankMat, tankItems),
      ...chunked(parts.box, parts.plaster, stairItems),
      ...chunked(parts.trunk, parts.bark, trunkItems),
      ...chunked(parts.crown, parts.leaves, crownItems),
      ...chunked(parts.bumpGeom, parts.bumpMat, bumpItems),
      ...chunked(parts.bumpStripeGeom, parts.bumpBlackMat, bumpStripeItems),
      ...chunked(parts.busStopGeom, parts.busMat, busItems),
    ];
    // A mesh with nothing in it still costs a draw call, and most tiles lack one kind or another.
    const filled = all.filter((mesh) => mesh.count > 0);
    for (const mesh of filled) {
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
    }
    for (const mesh of all) if (mesh.count === 0) mesh.dispose();
    const meshes: Built["meshes"] = filled;
    if (wiresMesh.geometry.getAttribute("position")?.count) {
      wiresMesh.geometry.computeBoundingSphere();
      meshes.push(wiresMesh);
    }
    else wiresMesh.geometry.dispose();
    return { meshes, colliders: new NearColliders(tile, new Map(descs.map((d, k) => [k, d]))) };
  }

  // Lamps switch on at dusk. Chunks wholly beyond the fog are hidden, and the slim props (poles,
  // wires, stalls: a pixel or two wide out there) beyond SLIM_PROPS_M.
  useFrame(({ camera, scene }, dt) => {
    windTimeUniform.value += dt * (1.0 + weather.rain * 0.6 + weather.haze * 0.2);
    const on = Math.max(0, (nightUniform.value - 0.25) / 0.75);
    parts.lampHead.emissiveIntensity = on * 3;
    parts.poolMat.opacity = on * 0.32;
    const far = scene.fog instanceof Fog ? scene.fog.far : Infinity;
    for (const c of built.current.values())
      for (const mesh of c.meshes) {
        const sphere = mesh.geometry.boundingSphere && mesh instanceof LineSegments ? mesh.geometry.boundingSphere : (mesh as InstancedMesh).boundingSphere;
        if (!sphere) continue;
        const pool = mesh.name === "lamp-pools";
        const reach = (mesh.userData.chunk && mesh.name !== "vendors") || pool ? far : Math.min(far, SLIM_PROPS_M);
        mesh.visible = (!pool || on > 0.01) && Math.hypot(sphere.center.x - camera.position.x, sphere.center.z - camera.position.z) - sphere.radius < reach;
      }
  });

  return <primitive object={root} />;
}
