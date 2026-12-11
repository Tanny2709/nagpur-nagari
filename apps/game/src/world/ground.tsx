// Puts hand-placed props on the generated terrain: the city's height comes from real elevation
// data, so nothing may assume the ground is at y = 0.

import { useRapier } from "@react-three/rapier";
import { type ReactNode, useEffect, useState } from "react";
import { useGame } from "../store";

type RapierCtx = ReturnType<typeof useRapier>;

/** Handles of the city tiles' colliders (World.tsx), the only things ground can be. */
export const cityColliders = new Set<number>();
/** The city material (world/materials.ts) of each of those colliders: what a tyre rolls on. */
export const citySurface = new Map<number, string>();

/**
 * Height of the first city surface below (x, z), or undefined before the city's colliders exist.
 * Props, the player and vehicles are ignored: a landmark must not land on its own collider.
 */
export function groundAt({ world, rapier }: RapierCtx, x: number, z: number): number | undefined {
  const top = 300;
  const hit = world.castRay(new rapier.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), 2 * top, true, undefined, undefined, undefined, undefined, (c) => cityColliders.has(c.handle));
  return hit ? top - hit.timeOfImpact : undefined;
}

/** Renders children at (x, ground, z) once the city colliders exist. */
export function OnGround({ x, z, rotationY = 0, children }: { x: number; z: number; rotationY?: number; children: ReactNode }) {
  const ctx = useRapier();
  const ready = useGame((s) => s.city?.status === "ready");
  const [y, setY] = useState<number>();
  useEffect(() => {
    // Colliders are added outside a physics step, so the query pipeline may only see them a frame
    // or two later: try each frame until the ray hits.
    if (!ready) return;
    let id = 0;
    const probe = () => {
      const g = groundAt(ctx, x, z);
      if (g === undefined) id = requestAnimationFrame(probe);
      else setY(g);
    };
    id = requestAnimationFrame(probe);
    return () => cancelAnimationFrame(id);
  }, [ready, ctx, x, z]);
  if (y === undefined) return null;
  return (
    <group position={[x, y, z]} rotation={[0, rotationY, 0]}>
      {children}
    </group>
  );
}
