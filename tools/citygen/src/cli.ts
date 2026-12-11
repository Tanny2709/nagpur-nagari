// pnpm citygen --area m1 [--refresh] [--date YYYY-MM-DD] [--offline]
//
//   --area      an area from areas.json (default m1)
//   --refresh   download fresh OSM and elevation data even if today's cache exists
//   --date      build from the cache of that date instead of the newest
//   --offline   never download; fail if there's no cache
//   --debug     also write a top-down overlay (OSM centrelines over the result) to data/debug/

import { loadArea } from "./areas.ts";
import { build, OUT_ROOT } from "./build.ts";
import { writeDebugSvg } from "./debug-svg.ts";
import { fetchRaw, latestRawDate, readRaw } from "./fetch.ts";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "true";
}

const area = loadArea(arg("area") ?? "m1");
const t0 = performance.now();

let date = arg("date");
if (!date) {
  if (arg("offline")) date = latestRawDate(area.id);
  // Reuse the newest cache, downloading only what it lacks (data sources added since it was made).
  else date = arg("refresh") ? await fetchRaw(area, { refresh: true }) : await fetchRaw(area, { date: latestRawDate(area.id) });
}
if (!date) throw new Error(`No cached data for ${area.id}. Run without --offline to download it.`);

console.log(`Building ${area.label} from data/raw/${area.id}/${date} ...`);
const result = await build(area, readRaw(area.id, date), { log: true });
const { manifest } = result;
if (arg("debug")) console.log(`  debug overlay: ${writeDebugSvg(area, result)}`);
const s = manifest.stats;
console.log(
  [
    `  roads: ${s.roadEdges} edges (${s.raisedEdges} raised), ${s.lanes} lanes, ${s.connections} connections, ${s.signals} signals`,
    `  buildings: ${s.buildings} (heights: ${s.buildingHeightsFromOpenBuildings ?? 0} measured, ${s.buildingHeightsFromNeighbours ?? 0} from neighbours, ${s.buildingHeightsFromRules ?? 0} rules, ${s.buildingHeightsFromOsm ?? 0} OSM tags; across the area and its margin)`,
    `  tiles: ${manifest.tiles.length}, ${s.triangles.toLocaleString()} triangles, ${(s.tileBytes / 1e6).toFixed(2)} MB`,
    `  roadgraph.json: ${(manifest.roadgraph.bytes / 1e3).toFixed(0)} KB`,
    `  written to ${OUT_ROOT}/${area.id}/ in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
  ].join("\n"),
);
