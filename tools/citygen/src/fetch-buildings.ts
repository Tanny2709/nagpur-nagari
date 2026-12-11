// Building data (plan D1, ADR 0004), cached next to the OSM and elevation data:
//   overture-buildings.json  Overture Maps building footprints (ODbL), pinned release
//   heights.bin / heights.json  Google Open Buildings 2.5D Temporal heights (CC BY 4.0), 1 m grid
// Both are read once over HTTPS (no accounts) and only the area's bounding box is kept.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import { fromUrl } from "geotiff";
import proj4 from "proj4";
import type { Area } from "./areas.ts";
import { type Bbox, expandBbox } from "./geo.ts";

const MARGIN_M = 200;
const STAC = "https://stac.overturemaps.org";
const HEIGHTS_BUCKET = "https://storage.googleapis.com/open-buildings-temporal-data";
/** Latest year of Open Buildings 2.5D Temporal (2016-2023). */
export const HEIGHTS_YEAR = 2023;
/** Height grid: 1 m cells, heights in 0.5 m steps (uint8), 0 = no building detected. */
export const HEIGHT_CELL_M = 1;
export const HEIGHT_STEP_M = 0.5;
/** building_presence is an uncalibrated confidence; above this we trust the height. */
const PRESENCE_MIN = 0.5;

export interface OvertureBuilding {
  id: string;
  cls?: string;
  subtype?: string;
  height?: number;
  floors?: number;
  name?: string;
  /** Source datasets, e.g. OpenStreetMap, Google Open Buildings, Microsoft ML Buildings. */
  sources: string[];
  /** OSM element when the footprint came from OSM, e.g. "w123456789". */
  osm?: string;
  /** GeoJSON Polygon or MultiPolygon coordinates (lon, lat). */
  geometry: { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] };
}

export interface HeightsMeta {
  source: string;
  year: number;
  epsg: number;
  /** UTM coordinates of the grid's top-left corner. */
  x0: number;
  y0: number;
  cell: number;
  step: number;
  width: number;
  height: number;
  tiles: string[];
}

export async function fetchBuildings(area: Area, dir: string) {
  const b = expandBbox(area.proj, area.bbox, MARGIN_M);
  await fetchOverture(b, dir);
  await fetchHeights(b, area.origin.lon, dir);
}

async function fetchOverture(b: Bbox, dir: string) {
  const catalog = (await (await fetch(`${STAC}/catalog.json`)).json()) as { latest: string };
  const release = catalog.latest;
  console.log(`Fetching Overture buildings (release ${release})...`);
  const db = await DuckDBInstance.create(":memory:");
  const c = await db.connect();
  await c.run("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;");
  const overlaps = (col: string) => `${col}.xmin < ${b.east} AND ${col}.xmax > ${b.west} AND ${col}.ymin < ${b.north} AND ${col}.ymax > ${b.south}`;
  // The release's STAC index lists every file with its bounding box: read only the ones we need.
  const files = (
    await c.runAndReadAll(`SELECT assets.aws.href AS href FROM read_parquet('${STAC}/${release}/collections.parquet')
      WHERE collection = 'building' AND ${overlaps("bbox")}`)
  ).getRowObjectsJson().map((r) => String(r.href));
  if (!files.length) throw new Error("No Overture building files cover this area");
  const list = files.map((f) => `'${f}'`).join(", ");
  const rows = (
    await c.runAndReadAll(`SELECT id, class, subtype, height, num_floors, names.primary AS name,
        list_transform(sources, s -> s.dataset) AS datasets,
        list_transform(sources, s -> s.record_id) AS records,
        ST_AsGeoJSON(geometry) AS geom
      FROM read_parquet([${list}]) WHERE ${overlaps("bbox")} ORDER BY id`)
  ).getRowObjectsJson();
  const buildings: OvertureBuilding[] = rows.map((r) => {
    const datasets = [...new Set((r.datasets as string[]) ?? [])];
    const osmRecord = ((r.records as string[]) ?? []).find((x, i) => (r.datasets as string[])[i] === "OpenStreetMap");
    return {
      id: String(r.id),
      ...(r.class ? { cls: String(r.class) } : {}),
      ...(r.subtype ? { subtype: String(r.subtype) } : {}),
      ...(r.height != null ? { height: Number(r.height) } : {}),
      ...(r.num_floors != null ? { floors: Number(r.num_floors) } : {}),
      ...(r.name ? { name: String(r.name) } : {}),
      sources: datasets,
      ...(osmRecord ? { osm: osmRecord.split("@")[0] } : {}),
      geometry: JSON.parse(String(r.geom)),
    };
  });
  writeFileSync(join(dir, "overture-buildings.json"), JSON.stringify({ release, files, buildings }));
  const by = (d: string) => buildings.filter((x) => x.sources.includes(d)).length;
  console.log(`  overture-buildings.json: ${buildings.length} buildings (OSM ${by("OpenStreetMap")}, Google ${by("Google Open Buildings")}, Microsoft ${by("Microsoft ML Buildings")})`);
}

interface Manifest {
  uriPrefix: string;
  tilesets: { crs: string; sources: { uris: string[]; affineTransform: { translateX: number; translateY: number; scaleX: number; scaleY: number }; dimensions: { width: number; height: number } }[] }[];
}

export async function retry<T>(f: () => Promise<T>, tries = 4): Promise<T> {
  for (let k = 1; ; k++) {
    try {
      return await f();
    } catch (e) {
      if (k >= tries) throw e;
      console.warn(`  retry ${k}: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 2000 * k));
    }
  }
}

async function fetchHeights(b: Bbox, lon: number, dir: string) {
  const zone = Math.floor((lon + 180) / 6) + 1;
  const epsg = 32600 + zone; // northern hemisphere
  const utm = proj4("WGS84", `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`);
  const corners = [
    [b.west, b.south],
    [b.east, b.south],
    [b.east, b.north],
    [b.west, b.north],
  ].map((p) => utm.forward(p));
  const cell = HEIGHT_CELL_M;
  const x0 = Math.floor(Math.min(...corners.map((p) => p[0])) / cell) * cell;
  const x1 = Math.ceil(Math.max(...corners.map((p) => p[0])) / cell) * cell;
  const y1 = Math.ceil(Math.max(...corners.map((p) => p[1])) / cell) * cell; // top
  const y0 = Math.floor(Math.min(...corners.map((p) => p[1])) / cell) * cell;
  const width = (x1 - x0) / cell;
  const height = (y1 - y0) / cell;
  const grid = new Uint8Array(width * height);

  console.log(`Fetching Open Buildings 2.5D heights (${HEIGHTS_YEAR}, EPSG:${epsg})...`);
  // Manifests are named <s2 token>_EPSG_<code>_<year>_06_30.json; list them and keep our zone and year.
  const keys: string[] = [];
  let marker = "";
  for (;;) {
    const q = new URLSearchParams({ prefix: "v1/manifests/", "max-keys": "1000", marker });
    const xml = await (await fetch(`${HEIGHTS_BUCKET}?${q}`)).text();
    const page = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]);
    keys.push(...page);
    if (!xml.includes("<IsTruncated>true")) break;
    marker = page.at(-1)!;
  }
  const wanted = keys.filter((k) => k.includes(`_EPSG_${epsg}_${HEIGHTS_YEAR}_`));
  const tiles: string[] = [];
  for (const key of wanted) {
    const m = (await (await fetch(`${HEIGHTS_BUCKET}/${key}`)).json()) as Manifest;
    for (const ts of m.tilesets) {
      if (ts.crs !== `EPSG:${epsg}`) continue;
      for (const s of ts.sources) {
        const { translateX: tx, translateY: ty, scaleX: sx, scaleY: sy } = s.affineTransform;
        const { width: w, height: h } = s.dimensions;
        const tx1 = tx + sx * w;
        const ty0 = ty + sy * h;
        if (tx >= x1 || tx1 <= x0 || ty0 >= y1 || ty <= y0) continue;
        const url = (m.uriPrefix + s.uris[0]).replace("gs://open-buildings-temporal-data", HEIGHTS_BUCKET);
        tiles.push(url);
        // Window of this tile inside our box, in tile pixels.
        const px0 = Math.max(0, Math.floor((x0 - tx) / sx));
        const px1 = Math.min(w, Math.ceil((x1 - tx) / sx));
        const py0 = Math.max(0, Math.floor((ty - y1) / -sy));
        const py1 = Math.min(h, Math.ceil((ty - y0) / -sy));
        console.log(`  reading ${px1 - px0} x ${py1 - py0} px from ${url.split("/").slice(-2).join("/")}`);
        const img = await retry(async () => (await fromUrl(url)).getImage());
        // In blocks, one at a time: one big window fires dozens of parallel range requests
        // and the server resets the connection.
        const BLOCK = 1024;
        for (let by = py0; by < py1; by += BLOCK)
          for (let bx = px0; bx < px1; bx += BLOCK) {
            const win = [bx, by, Math.min(px1, bx + BLOCK), Math.min(py1, by + BLOCK)];
            const [hBand, pBand] = await retry(() => img.readRasters({ window: win, samples: [1, 2] }) as unknown as Promise<Float32Array[]>);
            const ww = win[2] - win[0];
            for (let j = 0; j < win[3] - win[1]; j++)
              for (let i = 0; i < ww; i++) {
                const k = j * ww + i;
                const hv = hBand[k];
                if (!(pBand[k] >= PRESENCE_MIN) || !(hv > 0)) continue;
                const gx = Math.floor((tx + (win[0] + i + 0.5) * sx - x0) / cell);
                const gy = Math.floor((y1 - (ty + (win[1] + j + 0.5) * sy)) / cell);
                if (gx < 0 || gy < 0 || gx >= width || gy >= height) continue;
                const v = Math.min(255, Math.max(1, Math.round(hv / HEIGHT_STEP_M)));
                const g = gy * width + gx;
                if (v > grid[g]) grid[g] = v; // a 1 m cell takes the tallest of its 0.5 m pixels
              }
          }
      }
    }
  }
  if (!tiles.length) console.warn("  no Open Buildings height tiles cover this area: heights will come from rules");
  const meta: HeightsMeta = {
    source: "Google Open Buildings 2.5D Temporal v1 (CC BY 4.0)",
    year: HEIGHTS_YEAR,
    epsg,
    x0,
    y0: y1,
    cell,
    step: HEIGHT_STEP_M,
    width,
    height,
    tiles,
  };
  writeFileSync(join(dir, "heights.bin"), grid);
  writeFileSync(join(dir, "heights.json"), JSON.stringify(meta, null, 2));
  const built = grid.reduce((n, v) => n + (v ? 1 : 0), 0);
  console.log(`  heights.bin: ${width} x ${height} m, ${((100 * built) / grid.length).toFixed(1)}% built`);
}
