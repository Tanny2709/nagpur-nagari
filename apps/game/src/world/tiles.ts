// Which city tiles are streamed in (World.tsx), for what's placed on them to follow.

/**
 * Streaming state: the ids of tiles in the scene with their colliders (for props and other
 * things placed on the ground to follow), bumping `version` on each change; and numbers for the
 * debug panel.
 */
export const cityStream = { bounds: undefined as { minX: number; maxX: number; minZ: number; maxZ: number } | undefined, places: [] as { name: string; x: number; z: number }[], tiles: new Set<string>(), version: 0, tileSize: 250, loaded: 0, loading: 0, total: 0, bytes: 0, lastAddMs: 0 };

/** How far (m) inside the area's edge the player is held: past it there's no ground. */
export const EDGE_MARGIN_M = 20;

/** Metres from (x, z) to the edge of the built area (negative outside it; Infinity before it's known). */
export function edgeDistance(x: number, z: number, b = cityStream.bounds) {
  if (!b) return Infinity;
  return Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
}

/** (x, z) moved inside the area's edge less EDGE_MARGIN_M, or undefined if it's already inside. */
export function keepInside(x: number, z: number, b = cityStream.bounds): { x: number; z: number } | undefined {
  if (!b) return undefined;
  const m = EDGE_MARGIN_M;
  const cx = Math.min(b.maxX - m, Math.max(b.minX + m, x)), cz = Math.min(b.maxZ - m, Math.max(b.minZ + m, z));
  return cx === x && cz === z ? undefined : { x: cx, z: cz };
}

/** The tile id (citygen's "i_j") that (x, z) is on. */
export function tileAt(x: number, z: number, size = cityStream.tileSize) {
  return `${Math.floor(x / size)}_${Math.floor(-z / size)}`;
}

/** Ground distance (m) from (x, z) to a tile's square. Tile (i, j) spans north j..j+1 tiles, and z is -north. */
export function tileDistance(t: { i: number; j: number }, size: number, x: number, z: number) {
  const minX = t.i * size,
    maxX = minX + size;
  const minZ = -(t.j + 1) * size,
    maxZ = minZ + size;
  return Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));
}

/** Within this (m) of a neighbourhood OSM names, the HUD shows its name; elsewhere just the city's. */
const PLACE_NAME_M = 600;

/** The OSM-mapped neighbourhood the player is in or near, else "Nagpur" (OSM's are sparse: no guessing). */
export function placeName(x: number, z: number, places: { name: string; x: number; z: number }[]) {
  let best = { name: "Nagpur", d: PLACE_NAME_M };
  for (const p of places) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best.d) best = { name: p.name, d };
  }
  return best.name;
}
