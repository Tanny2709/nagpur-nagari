// Materials for city tiles, by the names citygen writes (tools/citygen/src/mesh.ts).
// Flat colours for M1; PBR textures (asphalt wear, tiles, paint) replace these later in M1/M2.

import { DoubleSide, type Material, MeshStandardMaterial } from "three";

const std = (color: string, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
  new MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, ...extra });

const marking = (color: string) => std(color, { roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

export const CITY_MATERIALS: Record<string, Material> = {
  terrain: std("#a8916b"),
  asphalt: std("#3f3d3b", { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  footpath: std("#b3a691"),
  kerb: std("#c9c1b1", { side: DoubleSide }),
  median: std("#6c7a4a"),
  marking: marking("#ecebe4"),
  marking_faded: marking("#a9a59b"),
  marking_yellow: marking("#e2b72c"),
  deck: std("#a19c92", { side: DoubleSide }),
  concrete: std("#aaa69d", { side: DoubleSide }),
  park: std("#6f8f48"),
  water: std("#4d7c96", { roughness: 0.15 }),
  building: std("#ffffff", { vertexColors: true, side: DoubleSide }),
};

/** Surfaces you can stand or drive on, plus solid things you bump into. Markings, kerb walls,
 * park and water decals are visual only (the ground under them already collides). */
export const SOLID = new Set(["terrain", "asphalt", "footpath", "median", "deck", "concrete", "building"]);
