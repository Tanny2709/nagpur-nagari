// Puts hand-placed props on the generated terrain: the city's height comes from real elevation
// data, so nothing may assume the ground is at y = 0.

import { useRapier } from "@react-three/rapier";
import { type ReactNode, useEffect, useState } from "react";
import { useGame } from "../store";

type RapierCtx = ReturnType<typeof useRapier>;

/** Height of the first solid surface below (x, z), or undefined if there is none. */
export function groundAt({ world, rapier }: RapierCtx, x: number, z: number): number | undefined {
  const top = 300;
  const hit = world.castRay(new rapier.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), 2 * top, true);
  return hit ? top - hit.timeOfImpact : undefined;
}

/** Renders children at (x, ground, z) once the city colliders exist. */
export function OnGround({ x, z, rotationY = 0, children }: { x: number; z: number; rotationY?: number; children: ReactNode }) {
  const ctx = useRapier();
  const ready = useGame((s) => s.city?.status === "ready");
  const [y, setY] = useState<number>();
  useEffect(() => {
    // Colliders are added outside a physics step; one frame later the query pipeline has them.
    if (!ready) return;
    const id = requestAnimationFrame(() => setY(groundAt(ctx, x, z) ?? 0));
    return () => cancelAnimationFrame(id);
  }, [ready, ctx, x, z]);
  if (y === undefined) return null;
  return (
    <group position={[x, y, z]} rotation={[0, rotationY, 0]}>
      {children}
    </group>
  );
}
