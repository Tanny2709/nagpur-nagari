// Near-shop shopkeeper NPCs (plan R6 §"Shops: a shopkeeper behind the counter").
//
// For each shop within SHOW_M of the player, renders:
//   • A shallow dark interior volume suggesting depth
//   • A box-figure shopkeeper NPC standing behind a counter
//   • Registers the counter as an interactable so the player can walk up and buy
//
// Exact orientation is approximated (shops assumed to face toward the player's side of the
// building). Full interior geometry awaits the hand-modelled glTF shop-kit in plan D2.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useEffect } from "react";
import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { loadShops, type ShopIndex } from "../game/shopsData";
import { man, woman, peopleMaterial } from "./peopleModels";
import { nightUniform } from "./sky";
import { registerInteractable } from "../game/interact";
import { startActivity } from "../game/activities";

const SHOW_M = 75;
const MAX_SHOPS = 20;

/** Interior volume: a shallow dark box placed behind the shop entrance. */
function makeInteriorGeom() {
  return new BoxGeometry(3.5, 3.0, 3.0);
}

/** Shopkeeper body — alternates man/woman per seed. */
function shopkeeperGeom(seed: number) {
  return seed % 2 === 0 ? man() : woman();
}

export function NearShopInteriors({ area }: { area: string }) {
  const root = useMemo(() => new Group(), []);
  const shops = useRef<ShopIndex>({ list: [], grid: new Map() });
  const cityReady = useGame((s) => s.city?.status === "ready");

  useEffect(() => {
    let cancelled = false;
    loadShops(area).then((idx) => { if (!cancelled) shops.current = idx; });
    return () => { cancelled = true; };
  }, [area]);

  // Interior + shopkeeper instanced meshes, rebuilt once per area load.
  const meshes = useMemo(() => {
    const interiorMat = new MeshStandardMaterial({ color: "#0d0c0a", roughness: 1 });
    const counterMat = new MeshStandardMaterial({ color: "#5a4030", roughness: 0.9 });
    const keeperMat = peopleMaterial();
    const interiorGeom = makeInteriorGeom();
    const counterGeom = new BoxGeometry(3.0, 1.0, 0.5);
    const keeperGeomA = man();
    const keeperGeomB = woman();
    const interiorMesh = new InstancedMesh(interiorGeom, interiorMat, MAX_SHOPS);
    const counterMesh = new InstancedMesh(counterGeom, counterMat, MAX_SHOPS);
    const keeperMeshA = new InstancedMesh(keeperGeomA, keeperMat, MAX_SHOPS);
    const keeperMeshB = new InstancedMesh(keeperGeomB, keeperMat, MAX_SHOPS);
    for (const m of [interiorMesh, counterMesh, keeperMeshA, keeperMeshB]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
    }
    // Assign instance colours (clothes) to keepers.
    const c = new Color();
    const SHIRTS = ["#f2f2ee", "#7aa6d6", "#c9b48a", "#8f2b2b", "#3e6b48", "#e8c46a"];
    for (let i = 0; i < MAX_SHOPS; i++) {
      keeperMeshA.setColorAt(i, c.set(SHIRTS[i % SHIRTS.length]));
      keeperMeshB.setColorAt(i, c.set(SHIRTS[(i + 3) % SHIRTS.length]));
    }
    return { interiorMesh, counterMesh, keeperMeshA, keeperMeshB, interiorMat, counterMat, keeperMat, interiorGeom, counterGeom, keeperGeomA, keeperGeomB };
  }, []);

  useEffect(() => {
    root.add(meshes.interiorMesh, meshes.counterMesh, meshes.keeperMeshA, meshes.keeperMeshB);
    return () => {
      root.remove(meshes.interiorMesh, meshes.counterMesh, meshes.keeperMeshA, meshes.keeperMeshB);
      meshes.interiorMat.dispose(); meshes.counterMat.dispose(); meshes.keeperMat.dispose();
      meshes.interiorGeom.dispose(); meshes.counterGeom.dispose();
      meshes.keeperGeomA.dispose(); meshes.keeperGeomB.dispose();
    };
  }, [root, meshes]);

  // Keep anchor objects for the interactables registry.
  const anchors = useMemo(() => Array.from({ length: MAX_SHOPS }, () => new Object3D()), []);
  const registrations = useRef<(() => void)[]>([]);

  const dummy = useMemo(() => new Object3D(), []);
  const mat = useMemo(() => new Matrix4(), []);
  const lastUpdatePos = useRef({ x: NaN, z: NaN });

  useFrame(() => {
    if (!cityReady) return;
    const { x, z } = playerPose;
    if (Math.hypot(x - lastUpdatePos.current.x, z - lastUpdatePos.current.z) < 5) return;
    lastUpdatePos.current = { x, z };

    // Find near shops.
    const { list, grid } = shops.current;
    const near: { sx: number; sz: number; name: string; food: boolean; seed: number }[] = [];
    for (let i = Math.floor(x / 50) - 2; i <= Math.floor(x / 50) + 2 && near.length < MAX_SHOPS; i++)
      for (let j = Math.floor(z / 50) - 2; j <= Math.floor(z / 50) + 2; j++)
        for (const k of grid.get(`${i},${j}`) ?? []) {
          const shop = list[k];
          if (!shop) continue;
          if (Math.hypot(shop.x - x, shop.z - z) < SHOW_M)
            near.push({ sx: shop.x, sz: shop.z, name: shop.name, food: shop.food, seed: k });
          if (near.length >= MAX_SHOPS) break;
        }

    // Clear old interactable registrations.
    for (const r of registrations.current) r();
    registrations.current = [];

    const n = near.length;
    meshes.interiorMesh.count = n;
    meshes.counterMesh.count = n;
    meshes.keeperMeshA.count = n % 2 === 0 ? Math.ceil(n / 2) : Math.floor(n / 2);
    meshes.keeperMeshB.count = Math.floor(n / 2);

    for (let i = 0; i < n; i++) {
      const { sx, sz, seed } = near[i];
      // Assume shop faces towards player (south-ish = +z direction from shop).
      const facingX = x < sx ? -1 : 1;
      const angle = Math.atan2(x - sx, z - sz);

      // Interior box: 1.5m behind the shop entrance, slightly recessed.
      const ix = sx - facingX * 1.8, iy = 1.5, iz = sz;
      dummy.position.set(ix, iy, iz);
      dummy.rotation.set(0, angle, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      meshes.interiorMesh.setMatrixAt(i, dummy.matrix);

      // Counter: at the front of the interior, waist-height.
      const cx = sx - facingX * 2.2;
      dummy.position.set(cx, 0.5, sz);
      dummy.rotation.set(0, angle, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      meshes.counterMesh.setMatrixAt(i, dummy.matrix);

      // Shopkeeper: behind the counter.
      const kx = sx - facingX * 2.8;
      dummy.position.set(kx, 0, sz);
      dummy.rotation.set(0, angle + Math.PI, 0);
      dummy.scale.setScalar(0.95 + (seed % 10) * 0.005);
      dummy.updateMatrix();
      const keeperMesh = seed % 2 === 0 ? meshes.keeperMeshA : meshes.keeperMeshB;
      keeperMesh.setMatrixAt(Math.floor(i / 2), dummy.matrix);

      // Register counter as interactable.
      anchors[i].position.set(cx, 1.1, sz);
      const idx = i;
      registrations.current.push(
        registerInteractable({
          id: `shop-counter-${Math.round(sx)}-${Math.round(sz)}`,
          object3D: anchors[i],
          reach: 5,
          aimCone: Math.PI / 2,
          verb: "Buy here",
          enabled: () => true,
          act: () => startActivity({ kind: "shop", shop: { x: sx, z: sz, name: "Shop", food: near[idx].food, cat: "general" } as never }),
        }),
      );
    }

    for (const m of [meshes.interiorMesh, meshes.counterMesh, meshes.keeperMeshA, meshes.keeperMeshB]) {
      m.instanceMatrix.needsUpdate = true;
    }
  });

  return <primitive object={root} />;
}
