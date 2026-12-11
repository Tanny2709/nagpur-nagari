// Downloads raw data once into data/raw/<area>/<date>/. Builds only ever read this cache,
// so the same cache always produces the same city (plan R9: Overpass is often overloaded).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fromUrl } from "geotiff";
import type { Area } from "./areas.ts";
import { fetchLandcover, type LandcoverMeta } from "./fetch-landcover.ts";
import { fetchPlaces, type PlacesFile } from "./fetch-places.ts";
import { fetchBuildings, type HeightsMeta, type OvertureBuilding } from "./fetch-buildings.ts";
import { type Bbox, expandBbox } from "./geo.ts";

export const REPO_ROOT = resolve(new URL("../../..", import.meta.url).pathname);
export const RAW_DIR = join(REPO_ROOT, "data/raw");

/** Extra OSM around the area so roads that cross the edge are complete. */
const OSM_MARGIN_M = 200;
/** Extra elevation around the area for smoothing kernels. */
const DEM_MARGIN_M = 600;

const OVERPASS = [
  process.env.OVERPASS_URL,
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
].filter(Boolean) as string[];

// Copernicus GLO-30 DEM on the AWS Open Data registry; no account needed.
const demTileUrl = (lat: number, lon: number) => {
  const ns = `${lat >= 0 ? "N" : "S"}${String(Math.abs(Math.floor(lat))).padStart(2, "0")}_00`;
  const ew = `${lon >= 0 ? "E" : "W"}${String(Math.abs(Math.floor(lon))).padStart(3, "0")}_00`;
  const name = `Copernicus_DSM_COG_10_${ns}_${ew}_DEM`;
  return `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`;
};

export interface DemMeta {
  source: string;
  /** Lon/lat of the north-west corner of the first pixel's area. */
  west: number;
  north: number;
  /** Degrees per pixel (positive). */
  resLon: number;
  resLat: number;
  width: number;
  height: number;
}

export interface RawData {
  dir: string;
  date: string;
  osm: OverpassResult;
  dem: { meta: DemMeta; heights: Float32Array };
  /** Overture footprints and Open Buildings heights (plan D1); absent in caches made before M2. */
  buildings?: { release: string; overture: OvertureBuilding[]; heights: { meta: HeightsMeta; grid: Uint8Array } };
  /** ESA WorldCover classes (10 m); absent in caches made before it was added. */
  landcover?: { meta: LandcoverMeta; grid: Uint8Array };
  /** Overture Maps Places: shops and businesses (absent before M2). */
  places?: PlacesFile;
  hashes: Record<string, string>;
}

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
}

export interface OverpassResult {
  osm3s?: { timestamp_osm_base?: string };
  elements: OverpassElement[];
}

const today = () => new Date().toISOString().slice(0, 10);
const sha256 = (buf: Buffer | Uint8Array) => createHash("sha256").update(buf).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function bboxStr(b: Bbox) {
  return [b.south, b.west, b.north, b.east].map((v) => v.toFixed(6)).join(",");
}

async function overpass(query: string): Promise<string> {
  let delay = 15_000;
  for (let attempt = 1; attempt <= 6; attempt++) {
    for (const url of OVERPASS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "nagari-citygen/0.1" },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(300_000),
        });
        const text = await res.text();
        if (res.ok && text.trimStart().startsWith("{")) return text;
        console.warn(`  ${url}: HTTP ${res.status}, ${text.slice(0, 80).replace(/\s+/g, " ")}`);
      } catch (e) {
        console.warn(`  ${url}: ${(e as Error).message}`);
      }
    }
    console.warn(`  all Overpass servers failed (attempt ${attempt}); retrying in ${delay / 1000} s`);
    await sleep(delay);
    delay = Math.min(delay * 2, 300_000);
  }
  throw new Error("Overpass unavailable. Try again later or set OVERPASS_URL.");
}

async function fetchOsm(area: Area, dir: string) {
  const b = bboxStr(expandBbox(area.proj, area.bbox, OSM_MARGIN_M));
  // Ways and nodes in the box, plus multipolygons (lakes, parks, big buildings) with their
  // members. Not every relation: admin boundaries would pull in half of India.
  const query = `[out:json][timeout:300];
(
  way(${b});
  node(${b});
  relation["type"="multipolygon"](${b});
);
out body;
>;
out skel qt;`;
  console.log(`Fetching OSM for ${area.id} (bbox ${b})...`);
  const text = await overpass(query);
  writeFileSync(join(dir, "osm.json"), text);
  console.log(`  osm.json: ${(text.length / 1e6).toFixed(1)} MB`);
}

async function fetchDem(area: Area, dir: string) {
  const b = expandBbox(area.proj, area.bbox, DEM_MARGIN_M);
  if (Math.floor(b.south) !== Math.floor(b.north) || Math.floor(b.west) !== Math.floor(b.east)) {
    throw new Error("Area spans more than one 1-degree DEM tile; add tile stitching to fetchDem.");
  }
  const url = demTileUrl(b.south, b.west);
  console.log(`Reading elevation window from ${url} ...`);
  const tiff = await fromUrl(url);
  const img = await tiff.getImage();
  const [west, south, east, north] = img.getBoundingBox();
  const W = img.getWidth();
  const H = img.getHeight();
  const resLon = (east - west) / W;
  const resLat = (north - south) / H;
  const x0 = Math.max(0, Math.floor((b.west - west) / resLon));
  const x1 = Math.min(W, Math.ceil((b.east - west) / resLon));
  const y0 = Math.max(0, Math.floor((north - b.north) / resLat));
  const y1 = Math.min(H, Math.ceil((north - b.south) / resLat));
  const [band] = (await img.readRasters({ window: [x0, y0, x1, y1] })) as unknown as Float32Array[];
  const meta: DemMeta = {
    source: url,
    west: west + x0 * resLon,
    north: north - y0 * resLat,
    resLon,
    resLat,
    width: x1 - x0,
    height: y1 - y0,
  };
  writeFileSync(join(dir, "dem.bin"), Buffer.from(new Float32Array(band).buffer));
  writeFileSync(join(dir, "dem.json"), JSON.stringify(meta, null, 2));
  console.log(`  dem.bin: ${meta.width} x ${meta.height} pixels`);
}

/** Fetches anything missing for today (or `date`), or everything with refresh. */
export async function fetchRaw(area: Area, opts: { refresh?: boolean; date?: string } = {}) {
  const date = opts.date ?? today();
  const dir = join(RAW_DIR, area.id, date);
  mkdirSync(dir, { recursive: true });
  if (opts.refresh || !existsSync(join(dir, "osm.json"))) await fetchOsm(area, dir);
  if (opts.refresh || !existsSync(join(dir, "dem.bin"))) await fetchDem(area, dir);
  if (opts.refresh || !existsSync(join(dir, "overture-buildings.json")) || !existsSync(join(dir, "heights.bin"))) await fetchBuildings(area, dir);
  if (opts.refresh || !existsSync(join(dir, "landcover.bin"))) await fetchLandcover(area, dir);
  if (opts.refresh || !existsSync(join(dir, "places.json"))) await fetchPlaces(area, dir);
  return date;
}

/** Newest cached date for an area, if any. */
export function latestRawDate(areaId: string): string | undefined {
  const dir = join(RAW_DIR, areaId);
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && existsSync(join(dir, d, "osm.json")) && existsSync(join(dir, d, "dem.bin")))
    .sort()
    .at(-1);
}

export function readRaw(areaId: string, date: string): RawData {
  const dir = join(RAW_DIR, areaId, date);
  const osmBuf = readFileSync(join(dir, "osm.json"));
  const demBuf = readFileSync(join(dir, "dem.bin"));
  const meta = JSON.parse(readFileSync(join(dir, "dem.json"), "utf8")) as DemMeta;
  const heights = new Float32Array(demBuf.buffer, demBuf.byteOffset, demBuf.byteLength / 4);
  const hashes: Record<string, string> = { "osm.json": sha256(osmBuf), "dem.bin": sha256(demBuf) };
  let buildings: RawData["buildings"];
  if (existsSync(join(dir, "overture-buildings.json")) && existsSync(join(dir, "heights.bin"))) {
    const ovBuf = readFileSync(join(dir, "overture-buildings.json"));
    const hBuf = readFileSync(join(dir, "heights.bin"));
    const ov = JSON.parse(ovBuf.toString("utf8")) as { release: string; buildings: OvertureBuilding[] };
    buildings = {
      release: ov.release,
      overture: ov.buildings,
      heights: { meta: JSON.parse(readFileSync(join(dir, "heights.json"), "utf8")) as HeightsMeta, grid: new Uint8Array(hBuf) },
    };
    hashes["overture-buildings.json"] = sha256(ovBuf);
    hashes["heights.bin"] = sha256(hBuf);
  } else {
    console.warn(`  no building data in data/raw/${areaId}/${date}: run without --offline to fetch it (OSM buildings only)`);
  }
  let landcover: RawData["landcover"];
  if (existsSync(join(dir, "landcover.bin"))) {
    const lcBuf = readFileSync(join(dir, "landcover.bin"));
    landcover = { meta: JSON.parse(readFileSync(join(dir, "landcover.json"), "utf8")) as LandcoverMeta, grid: new Uint8Array(lcBuf) };
    hashes["landcover.bin"] = sha256(lcBuf);
  } else console.warn(`  no land cover in data/raw/${areaId}/${date}: run without --offline to fetch it (trees placed by rule only)`);
  let places: PlacesFile | undefined;
  if (existsSync(join(dir, "places.json"))) {
    const pBuf = readFileSync(join(dir, "places.json"));
    places = JSON.parse(pBuf.toString("utf8")) as PlacesFile;
    hashes["places.json"] = sha256(pBuf);
  } else console.warn(`  no places in data/raw/${areaId}/${date}: run without --offline to fetch them (shops from OSM only)`);
  return { dir, date, osm: JSON.parse(osmBuf.toString("utf8")) as OverpassResult, dem: { meta, heights }, buildings, landcover, places, hashes };
}
