// Land cover (ESA WorldCover 10 m 2021 v200, CC BY 4.0), cached next to the other raw data:
//   landcover.bin / landcover.json  class per 10 m cell for the area plus a margin
// Read over HTTPS from the AWS open-data copy, no account; only the area's window is kept.
// Classes (product legend, checked against the data: Pench National Park's core reads 73 %
// class 10, Ambazari Lake 98 % class 80): 10 tree cover, 20 shrubland, 30 grassland,
// 40 cropland, 50 built-up, 60 bare, 80 water.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fromUrl } from "geotiff";
import type { Area } from "./areas.ts";
import { retry } from "./fetch-buildings.ts";
import { expandBbox, type Projection, type XY } from "./geo.ts";

const MARGIN_M = 200;
export const WORLDCOVER = { year: 2021, version: "v200" };
export const LandCover = { tree: 10, shrub: 20, grass: 30, crop: 40, built: 50, bare: 60, water: 80 } as const;

export interface LandcoverMeta {
  source: string;
  /** North-west corner of the grid, degrees. */
  west: number;
  north: number;
  resLon: number;
  resLat: number;
  width: number;
  height: number;
}

const tileUrl = (lat: number, lon: number) => {
  const la = Math.floor(lat / 3) * 3, lo = Math.floor(lon / 3) * 3;
  const name = `N${String(la).padStart(2, "0")}E${String(lo).padStart(3, "0")}`;
  return `https://esa-worldcover.s3.eu-central-1.amazonaws.com/${WORLDCOVER.version}/${WORLDCOVER.year}/map/ESA_WorldCover_10m_${WORLDCOVER.year}_${WORLDCOVER.version}_${name}_Map.tif`;
};

export async function fetchLandcover(area: Area, dir: string) {
  const b = expandBbox(area.proj, area.bbox, MARGIN_M);
  const url = tileUrl(b.south, b.west);
  if (url !== tileUrl(b.north, b.east)) throw new Error("Area spans two WorldCover tiles; add stitching to fetchLandcover.");
  console.log(`Reading land cover window from ${url} ...`);
  const img = await retry(async () => (await fromUrl(url)).getImage());
  const [west, south, east, north] = img.getBoundingBox();
  const W = img.getWidth(), H = img.getHeight();
  const resLon = (east - west) / W, resLat = (north - south) / H;
  const x0 = Math.floor((b.west - west) / resLon), x1 = Math.ceil((b.east - west) / resLon);
  const y0 = Math.floor((north - b.north) / resLat), y1 = Math.ceil((north - b.south) / resLat);
  const [band] = (await retry(() => img.readRasters({ window: [x0, y0, x1, y1] }))) as unknown as Uint8Array[];
  const meta: LandcoverMeta = { source: url, west: west + x0 * resLon, north: north - y0 * resLat, resLon, resLat, width: x1 - x0, height: y1 - y0 };
  writeFileSync(join(dir, "landcover.bin"), Buffer.from(band));
  writeFileSync(join(dir, "landcover.json"), JSON.stringify(meta, null, 2));
  const trees = band.reduce((n, v) => n + (v === LandCover.tree ? 1 : 0), 0);
  console.log(`  landcover.bin: ${meta.width} x ${meta.height} cells, ${((trees / band.length) * 100).toFixed(1)} % tree cover`);
}

/** WorldCover class at a local (east, north) point, or undefined outside the cached window. */
export function landcoverSampler(lc: { meta: LandcoverMeta; grid: Uint8Array }, proj: Projection) {
  const { meta, grid } = lc;
  return (p: XY): number | undefined => {
    const ll = proj.toLatLon(p[0], p[1]);
    const i = Math.floor((ll.lon - meta.west) / meta.resLon), j = Math.floor((meta.north - ll.lat) / meta.resLat);
    return i < 0 || j < 0 || i >= meta.width || j >= meta.height ? undefined : grid[j * meta.width + i];
  };
}
