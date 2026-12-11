#!/usr/bin/env node
// Fetches OpenStreetMap data around Zero Mile, Nagpur, and writes a compact tile
// the client extrudes into 3D: client/public/tiles/<name>.json
//
//   node tools/osm/fetch-tile.mjs [--size 1000] [--name sitabuldi]
//
// Map data © OpenStreetMap contributors, ODbL. The game shows this credit on the
// lobby and in the HUD; keep it there.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const SIZE_M = Number(args.size ?? 1000);
const NAME = args.name ?? "sitabuldi";
const OVERPASS = process.env.OVERPASS_URL ?? "https://overpass-api.de/api/interpreter";

// Approximate Zero Mile; refined below from the OSM node if one is tagged.
const GUESS = { lat: 21.1497, lon: 79.0806 };

const M_PER_DEG_LAT = 110_574;
const mPerDegLon = (lat) => 111_320 * Math.cos((lat * Math.PI) / 180);

async function overpass(query) {
  const res = await fetch(OVERPASS, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "nagari-osm-tile-tool/0.1" },
    body: new URLSearchParams({ data: query }),
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

function bbox(center, sizeM) {
  const dLat = sizeM / 2 / M_PER_DEG_LAT;
  const dLon = sizeM / 2 / mPerDegLon(center.lat);
  return [center.lat - dLat, center.lon - dLon, center.lat + dLat, center.lon + dLon].map((v) => v.toFixed(6)).join(",");
}

async function findZeroMile() {
  const q = `[out:json][timeout:25];
    (node["name"~"zero mile",i](${bbox(GUESS, 2000)});
     way["name"~"zero mile",i](${bbox(GUESS, 2000)}););
    out center 5;`;
  const { elements } = await overpass(q);
  const hit = elements.find((e) => e.type === "node") ?? elements[0];
  if (!hit) return { ...GUESS, found: false };
  return { lat: hit.lat ?? hit.center.lat, lon: hit.lon ?? hit.center.lon, found: true, tags: hit.tags };
}

const ROAD_WIDTH = {
  motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8,
  unclassified: 6, residential: 6, living_street: 5, service: 4,
  motorway_link: 8, trunk_link: 8, primary_link: 8, secondary_link: 7, tertiary_link: 6,
};

/** Deterministic 0..1 from an OSM id, so heights stay stable between runs. */
const hash01 = (id) => (((id * 2654435761) >>> 0) % 10_000) / 10_000;

function buildingHeight(tags, id) {
  const h = parseFloat(tags.height);
  if (Number.isFinite(h) && h > 2) return h;
  const levels = parseFloat(tags["building:levels"]);
  if (Number.isFinite(levels) && levels > 0) return levels * 3.2 + 0.6;
  // Untagged: Sitabuldi is mostly 2-6 storey commercial blocks.
  if (["house", "hut", "shed", "garage", "roof"].includes(tags.building)) return 3.5 + hash01(id) * 3;
  return (2 + Math.floor(hash01(id) * 5)) * 3.2;
}

function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    a += x1 * z2 - x2 * z1;
  }
  return Math.abs(a / 2);
}

async function main() {
  console.log(`Looking up Zero Mile in OSM...`);
  const origin = await findZeroMile();
  console.log(origin.found ? `  found at ${origin.lat}, ${origin.lon}` : `  not tagged; using ${GUESS.lat}, ${GUESS.lon}`);

  const bb = bbox(origin, SIZE_M);
  console.log(`Fetching ${SIZE_M} m x ${SIZE_M} m around it (bbox ${bb})...`);
  const q = `[out:json][timeout:90];
    (
      way["building"](${bb});
      relation["building"](${bb});
      way["highway"](${bb});
      way["natural"="water"](${bb});
      relation["natural"="water"](${bb});
      way["landuse"~"reservoir|basin"](${bb});
      way["leisure"~"park|garden|playground|pitch"](${bb});
      way["landuse"~"grass|recreation_ground|forest"](${bb});
    );
    out geom;`;
  const { elements } = await overpass(q);

  const kx = mPerDegLon(origin.lat);
  // +x east, -z north (Three.js convention used by the client)
  const toLocal = (p) => [Math.round((p.lon - origin.lon) * kx * 10) / 10, Math.round(-(p.lat - origin.lat) * M_PER_DEG_LAT * 10) / 10];
  const ring = (geom) => {
    const pts = geom.map(toLocal);
    const [a, b] = [pts[0], pts[pts.length - 1]];
    if (pts.length > 1 && a[0] === b[0] && a[1] === b[1]) pts.pop();
    return pts;
  };
  const rings = (e) =>
    e.type === "way" ? [ring(e.geometry)] : (e.members ?? []).filter((m) => m.role === "outer" && m.geometry).map((m) => ring(m.geometry));

  const tile = { name: NAME, origin: { lat: origin.lat, lon: origin.lon }, sizeM: SIZE_M, attribution: "Map data © OpenStreetMap contributors (ODbL)", buildings: [], roads: [], water: [], parks: [] };

  for (const e of elements) {
    const t = e.tags ?? {};
    if (t.building) {
      const h = Math.round(buildingHeight(t, e.id) * 10) / 10;
      for (const pts of rings(e)) if (pts.length >= 3 && area(pts) >= 4) tile.buildings.push({ h, pts });
    } else if (t.highway && ROAD_WIDTH[t.highway] && e.geometry) {
      tile.roads.push({ kind: t.highway, w: ROAD_WIDTH[t.highway], pts: e.geometry.map(toLocal) });
    } else if (t.natural === "water" || /reservoir|basin/.test(t.landuse ?? "")) {
      tile.water.push(...rings(e).filter((p) => p.length >= 3));
    } else if (t.leisure || t.landuse) {
      tile.parks.push(...rings(e).filter((p) => p.length >= 3));
    }
  }

  const out = resolve(dirname(fileURLToPath(import.meta.url)), "../../apps/game/public/tiles", `${NAME}.json`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(tile));
  console.log(
    `Wrote ${out}\n  ${tile.buildings.length} buildings, ${tile.roads.length} roads, ${tile.water.length} water, ${tile.parks.length} parks`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
