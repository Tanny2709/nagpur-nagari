// Shops and other businesses from Overture Maps Places, cached next to the other raw data:
//   places.json  every place in the area's box (plus a margin), pinned release
//
// Overture Places merges Meta and Microsoft business listings (CDLA-Permissive-2.0), Foursquare
// OS Places (Apache-2.0) and AllThePlaces (CC0). We keep each place's position, category,
// confidence and source datasets. Names are kept in the raw cache only, for checking our
// invented sign names never copy a real shop; they are never shipped to the game.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import type { Area } from "./areas.ts";
import { expandBbox } from "./geo.ts";

const MARGIN_M = 100;
const STAC = "https://stac.overturemaps.org";

export interface OverturePlace {
  id: string;
  name?: string;
  /** Overture's basic_category, e.g. "pharmacy_and_drug_store". */
  category?: string;
  /** Taxonomy from general to specific, e.g. ["shopping", "specialty_store", "electronics_store"]. */
  hierarchy: string[];
  /** 0-1: how sure Overture is the place exists. */
  confidence: number;
  datasets: string[];
  lat: number;
  lon: number;
}

export interface PlacesFile {
  release: string;
  places: OverturePlace[];
}

export async function fetchPlaces(area: Area, dir: string) {
  const b = expandBbox(area.proj, area.bbox, MARGIN_M);
  const catalog = (await (await fetch(`${STAC}/catalog.json`)).json()) as { latest: string };
  const release = catalog.latest;
  console.log(`Fetching Overture places (release ${release})...`);
  const db = await DuckDBInstance.create(":memory:");
  const c = await db.connect();
  await c.run("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;");
  const overlaps = (col: string) => `${col}.xmin < ${b.east} AND ${col}.xmax > ${b.west} AND ${col}.ymin < ${b.north} AND ${col}.ymax > ${b.south}`;
  const files = (
    await c.runAndReadAll(`SELECT assets.aws.href AS href FROM read_parquet('${STAC}/${release}/collections.parquet')
      WHERE collection = 'place' AND ${overlaps("bbox")}`)
  ).getRowObjectsJson().map((r) => String(r.href));
  if (!files.length) throw new Error("No Overture place files cover this area");
  const rows = (
    await c.runAndReadAll(`SELECT id, names.primary AS name, basic_category AS category, taxonomy.hierarchy AS hierarchy,
        confidence, operating_status, list_transform(sources, s -> s.dataset) AS datasets,
        ST_Y(geometry) AS lat, ST_X(geometry) AS lon
      FROM read_parquet([${files.map((f) => `'${f}'`).join(", ")}]) WHERE ${overlaps("bbox")} ORDER BY id`)
  ).getRowObjectsJson();
  const places: OverturePlace[] = rows
    // Closed places are dropped; most have no status at all.
    .filter((r) => r.operating_status == null || r.operating_status === "open")
    .map((r) => ({
      id: String(r.id),
      ...(r.name ? { name: String(r.name) } : {}),
      ...(r.category ? { category: String(r.category) } : {}),
      hierarchy: ((r.hierarchy as string[] | null) ?? []).map(String),
      confidence: Number(r.confidence ?? 0),
      datasets: [...new Set(((r.datasets as string[] | null) ?? []).map(String))],
      lat: Number(r.lat),
      lon: Number(r.lon),
    }));
  const file: PlacesFile = { release, places };
  writeFileSync(join(dir, "places.json"), JSON.stringify(file));
  console.log(`  places.json: ${places.length} places (${places.filter((p) => p.confidence >= 0.5).length} with confidence 0.5 or more)`);
}
