// Ground height from the Copernicus GLO-30 DEM.
//
// GLO-30 is a *surface* model at ~30 m: in a dense city it includes rooftops and tree
// canopies. We remove those with a morphological opening (min then max filter), smooth,
// and set y = 0 at the origin. Roads follow a heavily smoothed profile (no bumps), and
// the ground is flattened under roads and footpaths, blending back to natural over ~12 m.

import type { DemMeta } from "./fetch.ts";
import type { Projection } from "./geo.ts";
import { type Polygon, toPolygons, type Region } from "./geom/poly.ts";

export const TERRAIN_STEP_M = 4;
const OPENING_RADIUS_PX = 2; // ~60 m: wider than most buildings, narrower than real hills
const SIGMA_GROUND_M = 12;
const SIGMA_ROAD_M = 40;
const BLEND_M = 12;

export interface Grid {
  x0: number;
  y0: number;
  step: number;
  nx: number;
  ny: number;
}

export class Terrain {
  /** Natural ground (lightly smoothed). */
  readonly natural: Float32Array;
  /** Road profile (heavily smoothed). */
  readonly road: Float32Array;
  /** Final ground: natural, flattened to the road profile under roads. */
  readonly ground: Float32Array;
  /** Height of the raw (opened) DEM at the origin, metres above the DEM datum. */
  readonly datum: number;

  constructor(readonly grid: Grid, natural: Float32Array, road: Float32Array, datum: number) {
    this.natural = natural;
    this.road = road;
    this.ground = natural.slice();
    this.datum = datum;
  }

  private sample(field: Float32Array, x: number, y: number) {
    const { x0, y0, step, nx, ny } = this.grid;
    const fx = Math.min(nx - 1.0001, Math.max(0, (x - x0) / step));
    const fy = Math.min(ny - 1.0001, Math.max(0, (y - y0) / step));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const a = field[j * nx + i];
    const b = field[j * nx + i + 1];
    const c = field[(j + 1) * nx + i];
    const d = field[(j + 1) * nx + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  /** Height of a road surface (before any flyover lift). */
  roadAt(x: number, y: number) {
    return this.sample(this.road, x, y);
  }

  /** Height of the finished ground. */
  groundAt(x: number, y: number) {
    return this.sample(this.ground, x, y);
  }

  /**
   * Flattens the ground to the road profile inside `paved`, blending to natural ground.
   * Inside the paved area the ground sits 5 cm under the road so they never z-fight.
   */
  flattenUnder(paved: Region) {
    const { nx, ny, step } = this.grid;
    const mask = rasterize(toPolygons(paved), this.grid);
    const dist = distanceField(mask, nx, ny, step);
    for (let k = 0; k < nx * ny; k++) {
      const d = dist[k];
      if (d === 0) this.ground[k] = this.road[k] - 0.05;
      else if (d < BLEND_M) {
        const t = d / BLEND_M;
        const s = t * t * (3 - 2 * t);
        this.ground[k] = this.road[k] + (this.natural[k] - this.road[k]) * s;
      }
    }
  }
}

export function buildTerrain(
  dem: { meta: DemMeta; heights: Float32Array },
  proj: Projection,
  rect: { minX: number; maxX: number; minY: number; maxY: number },
): Terrain {
  const { meta } = dem;
  const opened = dilate(erode(dem.heights, meta.width, meta.height, OPENING_RADIUS_PX), meta.width, meta.height, OPENING_RADIUS_PX);

  const margin = 2 * SIGMA_ROAD_M;
  const step = TERRAIN_STEP_M;
  const x0 = Math.floor((rect.minX - margin) / step) * step;
  const y0 = Math.floor((rect.minY - margin) / step) * step;
  const nx = Math.ceil((rect.maxX + margin - x0) / step) + 1;
  const ny = Math.ceil((rect.maxY + margin - y0) / step) + 1;
  const grid: Grid = { x0, y0, step, nx, ny };

  const demAt = (x: number, y: number) => {
    const { lat, lon } = proj.toLatLon(x, y);
    const fx = Math.min(meta.width - 1.0001, Math.max(0, (lon - meta.west) / meta.resLon - 0.5));
    const fy = Math.min(meta.height - 1.0001, Math.max(0, (meta.north - lat) / meta.resLat - 0.5));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const w = meta.width;
    const a = opened[j * w + i];
    const b = opened[j * w + i + 1];
    const c = opened[(j + 1) * w + i];
    const d = opened[(j + 1) * w + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };

  const base = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) base[j * nx + i] = demAt(x0 + i * step, y0 + j * step);

  const natural = gaussian(base, nx, ny, SIGMA_GROUND_M / step);
  const road = gaussian(base, nx, ny, SIGMA_ROAD_M / step);

  // y = 0 at the origin's road level.
  const t = new Terrain(grid, natural, road, 0);
  const zero = t.roadAt(0, 0);
  for (let k = 0; k < nx * ny; k++) {
    natural[k] -= zero;
    road[k] -= zero;
  }
  return new Terrain(grid, natural, road, zero);
}

// ---------------------------------------------------------------------------
// Raster helpers
// ---------------------------------------------------------------------------

function minMaxFilter(src: Float32Array, w: number, h: number, r: number, pick: (a: number, b: number) => number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let k = -r; k <= r; k++) {
        const xx = Math.min(w - 1, Math.max(0, x + k));
        v = pick(v, src[y * w + xx]);
      }
      tmp[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = tmp[y * w + x];
      for (let k = -r; k <= r; k++) {
        const yy = Math.min(h - 1, Math.max(0, y + k));
        v = pick(v, tmp[yy * w + x]);
      }
      out[y * w + x] = v;
    }
  return out;
}

const erode = (s: Float32Array, w: number, h: number, r: number) => minMaxFilter(s, w, h, r, Math.min);
const dilate = (s: Float32Array, w: number, h: number, r: number) => minMaxFilter(s, w, h, r, Math.max);

export function gaussian(src: Float32Array, w: number, h: number, sigmaCells: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigmaCells * 3));
  const kernel: number[] = [];
  let sum = 0;
  for (let k = -r; k <= r; k++) {
    const v = Math.exp(-(k * k) / (2 * sigmaCells * sigmaCells));
    kernel.push(v);
    sum += v;
  }
  for (let k = 0; k < kernel.length; k++) kernel[k] /= sum;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = -r; k <= r; k++) v += kernel[k + r] * src[y * w + Math.min(w - 1, Math.max(0, x + k))];
      tmp[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = -r; k <= r; k++) v += kernel[k + r] * tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      out[y * w + x] = v;
    }
  return out;
}

/** 1 where a grid point is inside any polygon (even-odd scanline, holes respected). */
export function rasterize(polys: Polygon[], g: Grid): Uint8Array {
  const mask = new Uint8Array(g.nx * g.ny);
  const rings = polys.flatMap((p) => [p.outer, ...p.holes]);
  for (let j = 0; j < g.ny; j++) {
    const y = g.y0 + j * g.step;
    const xs: number[] = [];
    for (const ring of rings) {
      for (let k = 0; k < ring.length; k++) {
        const [ax, ay] = ring[k];
        const [bx, by] = ring[(k + 1) % ring.length];
        if (ay <= y !== by <= y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - g.x0) / g.step));
      const i1 = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.step));
      for (let i = i0; i <= i1; i++) mask[j * g.nx + i] = 1;
    }
  }
  return mask;
}

/** Approximate distance (metres) to the nearest masked cell; 0 inside. Two-pass chamfer. */
export function distanceField(mask: Uint8Array, nx: number, ny: number, step: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(nx * ny);
  for (let k = 0; k < d.length; k++) d[k] = mask[k] ? 0 : INF;
  const D1 = step;
  const D2 = step * Math.SQRT2;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i > 0) d[k] = Math.min(d[k], d[k - 1] + D1);
      if (j > 0) {
        d[k] = Math.min(d[k], d[k - nx] + D1);
        if (i > 0) d[k] = Math.min(d[k], d[k - nx - 1] + D2);
        if (i < nx - 1) d[k] = Math.min(d[k], d[k - nx + 1] + D2);
      }
    }
  for (let j = ny - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      if (i < nx - 1) d[k] = Math.min(d[k], d[k + 1] + D1);
      if (j < ny - 1) {
        d[k] = Math.min(d[k], d[k + nx] + D1);
        if (i < nx - 1) d[k] = Math.min(d[k], d[k + nx + 1] + D2);
        if (i > 0) d[k] = Math.min(d[k], d[k + nx - 1] + D2);
      }
    }
  return d;
}
