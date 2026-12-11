// Every vehicle standing still that the player could take: the ones citygen parked
// (props.json), the player's own scooter, and wherever the player left one.

import { type DriveKind, SPECS } from "./specs";

export interface ParkedVehicle {
  id: number;
  kind: DriveKind;
  x: number;
  z: number;
  /** Ground height under it (NaN until the city's colliders exist). */
  y: number;
  /** Which way it faces: rotation.y, 0 facing +z (the player's convention). */
  heading: number;
  paint: string;
  /** The player's own (the scooter they start beside). */
  own?: boolean;
}

/** How close (m) to a vehicle's side the player must be to get on or in. */
export const REACH_M = 2;

/** Distance from (x, z) to the outline of a parked vehicle (0 inside it). */
export function distanceTo(v: ParkedVehicle, x: number, z: number): number {
  const b = SPECS[v.kind].body;
  const dx = x - v.x, dz = z - v.z;
  // Into its frame: forward (sin h, cos h), left (cos h, -sin h).
  const along = dx * Math.sin(v.heading) + dz * Math.cos(v.heading);
  const across = dx * Math.cos(v.heading) - dz * Math.sin(v.heading);
  const ox = Math.max(0, Math.abs(across) - b.hx), oz = Math.max(0, Math.abs(along) - b.hz);
  return Math.hypot(ox, oz);
}

export class ParkedStore {
  readonly list: ParkedVehicle[] = [];
  /** Bumped on every change, for the renderer. */
  version = 0;
  /** Called as a vehicle is taken, before anyone moves into its place (the renderer drops its collider). */
  onTake?: (id: number) => void;
  private nextId = 1;

  add(v: Omit<ParkedVehicle, "id">): ParkedVehicle {
    const p = { ...v, id: this.nextId++ };
    this.list.push(p);
    this.version++;
    return p;
  }

  /** The closest vehicle within reach of (x, z), if any. */
  nearest(x: number, z: number, reach = REACH_M): ParkedVehicle | undefined {
    let best: ParkedVehicle | undefined;
    let bestD = reach;
    for (const v of this.list) {
      if (Math.abs(v.x - x) > 6 || Math.abs(v.z - z) > 6) continue;
      const d = distanceTo(v, x, z);
      if (d <= bestD) [best, bestD] = [v, d];
    }
    return best;
  }

  take(id: number): ParkedVehicle | undefined {
    const i = this.list.findIndex((v) => v.id === id);
    if (i < 0) return undefined;
    const [v] = this.list.splice(i, 1);
    this.onTake?.(id);
    this.version++;
    return v;
  }

  clear() {
    this.list.length = 0;
    this.version++;
  }
}

export const parked = new ParkedStore();
