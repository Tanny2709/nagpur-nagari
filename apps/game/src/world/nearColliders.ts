// Colliders for what stands on one city tile (trees, poles, stalls, parked vehicles), in the
// physics world only while the player is near the tile. Rapier's step slows with every collider
// in the world, and of the tens of thousands on the tiles streamed in only a few hundred are
// ever within reach.

import type { useRapier } from "@react-three/rapier";
import { tileDistance } from "./tiles";

type RWorld = ReturnType<typeof useRapier>["world"];
type Collider = ReturnType<RWorld["createCollider"]>;
export type ColliderDesc = Parameters<RWorld["createCollider"]>[0];

/** Colliders go in within this of the tile (m), and come out beyond it plus a margin. */
export const PHYSICS_M = 120;
const PHYSICS_OUT_M = PHYSICS_M + 50;

export class NearColliders<K = number> {
  private live = new Map<K, Collider>();
  constructor(
    private tile: { i: number; j: number },
    private descs: Map<K, ColliderDesc>,
  ) {}

  get active() {
    return this.live.size > 0;
  }

  /** Puts the colliders in or takes them out for a player at (x, z). */
  update(world: RWorld, x: number, z: number, size: number) {
    const d = tileDistance(this.tile, size, x, z);
    if (d < PHYSICS_M && !this.live.size) for (const [k, desc] of this.descs) this.live.set(k, world.createCollider(desc));
    else if (d > PHYSICS_OUT_M && this.live.size) this.clear(world);
  }

  /** Drops one (a parked vehicle taken), at once and for good. */
  delete(world: RWorld, k: K) {
    const c = this.live.get(k);
    if (c) world.removeCollider(c, false);
    this.live.delete(k);
    this.descs.delete(k);
  }

  clear(world: RWorld) {
    for (const c of this.live.values()) world.removeCollider(c, false);
    this.live.clear();
  }
}
