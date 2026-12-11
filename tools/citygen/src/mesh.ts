// Collects triangles per tile and per material, in game coordinates:
// x = east, y = up, z = -north (Three.js convention), metres from the origin.

import type { XY } from "./geo.ts";

/** Materials the game knows by name (apps/game/src/world/materials.ts). */
export type MaterialName =
  | "terrain"
  | "asphalt"
  | "footpath"
  | "kerb"
  | "median"
  | "marking"
  | "marking_faded"
  | "marking_yellow"
  | "deck"
  | "concrete"
  | "park"
  | "water"
  | "building";

export class MeshBuilder {
  pos: number[] = [];
  idx: number[] = [];
  color?: number[];
  /** Building walls (glTF _FACADE): bays along the wall / 256, storeys / 64, seed, kind / 4. */
  facade?: number[];

  vertex(x: number, y: number, z: number, rgb?: [number, number, number], facade?: [number, number, number, number]) {
    this.pos.push(x, y, z);
    if (rgb) (this.color ??= []).push(...rgb);
    if (facade) (this.facade ??= []).push(...facade);
    return this.pos.length / 3 - 1;
  }

  /** Triangle facing up (+y); winding is fixed automatically. */
  triUp(a: number, b: number, c: number) {
    const p = this.pos;
    const ux = p[b * 3] - p[a * 3], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const ny = uz * vx - ux * vz; // y of cross(u, v)
    if (ny >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }

  /** Triangle with the winding as given (counter-clockwise = front face). */
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  get triangles() {
    return this.idx.length / 3;
  }
}

export interface TileKey {
  i: number;
  j: number;
}

export const tileId = (i: number, j: number) => `${i}_${j}`;

/** Routes geometry to 250 m tiles. Tile (i, j) covers east [i*T, (i+1)*T), north [j*T, (j+1)*T). */
export class TileSink {
  readonly tiles = new Map<string, { i: number; j: number; parts: Map<MaterialName, MeshBuilder> }>();

  constructor(
    readonly tileSize: number,
    readonly rect: { minX: number; maxX: number; minY: number; maxY: number },
  ) {}

  /** Tile for a local (east, north) point, or undefined outside the area. */
  tileOf(x: number, y: number): TileKey | undefined {
    if (x < this.rect.minX || x >= this.rect.maxX || y < this.rect.minY || y >= this.rect.maxY) return undefined;
    return { i: Math.floor(x / this.tileSize), j: Math.floor(y / this.tileSize) };
  }

  builder(t: TileKey, material: MaterialName): MeshBuilder {
    const id = tileId(t.i, t.j);
    let tile = this.tiles.get(id);
    if (!tile) {
      tile = { i: t.i, j: t.j, parts: new Map() };
      this.tiles.set(id, tile);
    }
    let b = tile.parts.get(material);
    if (!b) {
      b = new MeshBuilder();
      tile.parts.set(material, b);
    }
    return b;
  }

  /** Builder for the tile containing a local point, or undefined outside the area. */
  at(p: XY, material: MaterialName): MeshBuilder | undefined {
    const t = this.tileOf(p[0], p[1]);
    return t && this.builder(t, material);
  }

  /** Every tile index in the area (even empty ones). */
  allTiles(): TileKey[] {
    const out: TileKey[] = [];
    for (let j = Math.floor(this.rect.minY / this.tileSize); j < Math.ceil(this.rect.maxY / this.tileSize); j++)
      for (let i = Math.floor(this.rect.minX / this.tileSize); i < Math.ceil(this.rect.maxX / this.tileSize); i++) out.push({ i, j });
    return out;
  }
}

/** Local (east, north, height) -> game [x, y, z]. */
export const toGame = (x: number, north: number, h: number): [number, number, number] => [x, h, -north];
