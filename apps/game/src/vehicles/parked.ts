// Every vehicle standing still that the player could take: the ones citygen parked
// (props.json), the player's own scooter, and wherever the player left one.

import { type DriveKind, SPECS } from "./specs";
import { DEBUG_AT_START } from "../debug";
import { tileAt } from "../world/tiles";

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
  const dx = x - v.x,
    dz = z - v.z;
  // Into its frame: forward (sin h, cos h), left (cos h, -sin h).
  const along = dx * Math.sin(v.heading) + dz * Math.cos(v.heading);
  const across = dx * Math.cos(v.heading) - dz * Math.sin(v.heading);
  const ox = Math.max(0, Math.abs(across) - b.hx),
    oz = Math.max(0, Math.abs(along) - b.hz);
  return Math.hypot(ox, oz);
}

export class ParkedStore {
  readonly list: ParkedVehicle[] = [];
  /** The same vehicles by city tile, and the tiles whose vehicles changed since the renderer looked. */
  readonly byTile = new Map<string, ParkedVehicle[]>();
  readonly dirty = new Set<string>();
  /** Bumped on every change. */
  version = 0;
  /** Called as a vehicle is taken, before anyone moves into its place (the renderer drops its collider). */
  onTake?: (id: number) => void;
  private nextId = 1;

  add(v: Omit<ParkedVehicle, "id">): ParkedVehicle {
    const p = { ...v, id: this.nextId++ };
    this.list.push(p);
    const t = tileAt(p.x, p.z);
    const on = this.byTile.get(t);
    if (on) on.push(p);
    else this.byTile.set(t, [p]);
    this.dirty.add(t);
    this.version++;
    return p;
  }

  /** The closest vehicle within reach of (x, z), if any. */
  nearest(x: number, z: number, reach = REACH_M): ParkedVehicle | undefined {
    let best: ParkedVehicle | undefined;
    let bestD = reach;
    // The tiles within 6 m (a car's length and reach) of (x, z).
    const tiles = new Set([tileAt(x - 6, z - 6), tileAt(x + 6, z - 6), tileAt(x - 6, z + 6), tileAt(x + 6, z + 6)]);
    for (const t of tiles)
      for (const v of this.byTile.get(t) ?? []) {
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
    const t = tileAt(v.x, v.z);
    const on = this.byTile.get(t);
    on?.splice(on.indexOf(v), 1);
    this.dirty.add(t);
    this.onTake?.(id);
    this.version++;
    return v;
  }

  /** Repaints the player's own vehicle where it stands (bought in the phone's shop). */
  repaintOwn(paint: string) {
    const v = this.list.find((p) => p.own);
    if (!v) return false;
    v.paint = paint;
    this.dirty.add(tileAt(v.x, v.z));
    this.version++;
    return true;
  }

  clear() {
    this.list.length = 0;
    this.byTile.clear();
    this.dirty.clear();
    this.version++;
  }
}

export const parked = new ParkedStore();
// For tests and the debug tools: what's parked where, from the browser console.
if (typeof window !== "undefined" && DEBUG_AT_START) (window as unknown as { nagariParked: ParkedStore }).nagariParked = parked;
