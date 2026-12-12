// Raw cache -> game files in apps/game/public/city/<area>/:
//   manifest.json   tiles, hashes, sources, attribution
//   roadgraph.json  lane graph (left-hand traffic)
//   props.json      street lights and trees
//   tiles/<i>_<j>.glb

import { buildMetro, type MetroFile } from "./metro.ts";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Area } from "./areas.ts";
import { writeTileGlb } from "./export/gltf.ts";
import { REPO_ROOT, type RawData } from "./fetch.ts";
import { placeProps, type Props } from "./props.ts";
import { collectBuildings, emitBuildings, type Footprint } from "./buildings.ts";
import { collectShops, SHOP_CATEGORIES } from "./shops.ts";
import { emitLandcover, emitTerrain, parksAndWater } from "./landcover.ts";
import { buildMapData } from "./mapdata.ts";
import { TileSink, tileId } from "./mesh.ts";
import { buildLaneGraph, driveReachability, type LaneGraph } from "./roads/lanegraph.ts";
import { buildWalkGraph, type WalkGraph } from "./roads/walkgraph.ts";
import { emitMarkings } from "./roads/markings.ts";
import { buildNetwork, isRaised, type RoadNetwork } from "./roads/network.ts";
import { emitFlat, emitRaised, emitWalls, FOOTPATH_HEIGHT_M, type GroundRegions, groundRegions, MEDIAN_HEIGHT_M } from "./roads/surfaces.ts";
import { buildTerrain, type Terrain } from "./terrain.ts";

export const OUT_ROOT = join(REPO_ROOT, "apps/game/public/city");

export interface BuildResult {
  net: RoadNetwork;
  terrain: Terrain;
  regions: GroundRegions;
  graph: LaneGraph;
  walk: WalkGraph;
  sink: TileSink;
  footprints: Footprint[];
  props: Props;
  metro: MetroFile;
  manifest: Manifest;
}

export interface Manifest {
  version: 1;
  area: string;
  label: string;
  origin: { lat: number; lon: number };
  projection: string;
  /** Game axes: x east, y up, z = -north. Ground at the origin is y = 0. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  tileSize: number;
  /** Sign categories, in the order the facade attribute codes them (atlas rows in the game). */
  shopCategories?: string[];
  tiles: { id: string; i: number; j: number; url: string; bytes: number; sha256: string; triangles: number; materials: string[] }[];
  roadgraph: { url: string; bytes: number; sha256: string };
  walkgraph?: { url: string; bytes: number; sha256: string };
  /** Street lights and trees placed by rule (props.ts). */
  props?: { url: string; bytes: number; sha256: string };
  metro?: { url: string; bytes: number; sha256: string };
  /** Water and park outlines for the in-game map (mapdata.ts). */
  map?: { url: string; bytes: number; sha256: string };
  /** Named shops you can enter: food places and buyable stores (shops.ts). */
  shops?: { url: string; bytes: number; sha256: string };
  /** OSM's named neighbourhoods (place=suburb, neighbourhood, quarter, locality), for the HUD: game x, z. */
  places?: { name: string; x: number; z: number }[];
  source: { osmDate: string; osmTimestamp?: string; hashes: Record<string, string>; dem: string; demDatumM: number };
  stats: Record<string, number>;
  attribution: string[];
}

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

export async function build(area: Area, raw: RawData, opts: { write?: boolean; log?: boolean } = {}): Promise<BuildResult> {
  // Each stage's time, for big areas.
  let tStage = performance.now();
  const stage = (label: string) => {
    if (opts.log) console.log(`  ${label}: ${((performance.now() - tStage) / 1000).toFixed(1)} s`);
    tStage = performance.now();
  };
  const net = buildNetwork(raw.osm, area.proj);
  stage("net");
  const terrain = buildTerrain(raw.dem, area.proj, area.rect);
  stage("terrain");
  const regions = groundRegions(net);
  stage("regions");
  terrain.flattenUnder(regions.paved);
  stage("flatten");

  const sink = new TileSink(area.tileSizeM, area.rect);
  emitTerrain(sink, terrain);
  stage("emitTerrain");
  const cover = parksAndWater(raw.osm, net.osmPos);
  stage("cover");
  emitLandcover(sink, terrain, cover, regions.paved);
  stage("emitLandcover");
  emitFlat(sink, terrain, regions.carriageway, "asphalt", 0);
  stage("emitFlat");
  emitFlat(sink, terrain, regions.footpath, "footpath", FOOTPATH_HEIGHT_M);
  stage("emitFlat");
  emitWalls(sink, terrain, regions.footpath, "kerb", FOOTPATH_HEIGHT_M);
  stage("emitWalls");
  emitFlat(sink, terrain, regions.median, "median", MEDIAN_HEIGHT_M);
  stage("emitFlat");
  emitWalls(sink, terrain, regions.median, "kerb", MEDIAN_HEIGHT_M);
  stage("emitWalls");
  emitRaised(sink, terrain, net);
  stage("emitRaised");
  emitMarkings(sink, terrain, net);
  stage("emitMarkings");
  const { footprints, stats: buildingStats } = collectBuildings(raw, area.proj, net.osmPos, cover.ways, regions.paved, area.landmarks);
  stage("footprints");
  const shops = collectShops(raw.osm, raw.places?.places, area.proj);
  stage("shops");
  const r = area.rect;
  const shopsInArea = shops.filter(({ at: [x, y] }) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY);
  const FOOD_CATS = ["restaurant", "tea-snacks", "sweets-bakery"].map((c) => (SHOP_CATEGORIES as readonly string[]).indexOf(c));
  const food = shopsInArea.filter((s) => FOOD_CATS.includes(s.cat));
  const { buildings, shopWalls, realShops, roof } = emitBuildings(sink, terrain, footprints, net.edges, shops);
  stage("buildings");

  const props = { ...placeProps(net, regions, footprints, cover, area.rect, area.landmarks, raw.landcover && { ...raw.landcover, proj: area.proj }), ...roof };
  stage("props");
  const busStops = raw.osm.elements
    .filter((e) => e.type === "node" && e.lat !== undefined && (e.tags?.highway === "bus_stop" || (e.tags?.public_transport === "platform" && e.tags?.bus === "yes")))
    .map((e) => area.proj.toLocal(e.lat!, e.lon!));
  const graph = buildLaneGraph(net, terrain, busStops);
  stage("graph");
  const reach = driveReachability(graph);
  console.log(`  drive reachability: ${(reach.pct * 100).toFixed(1)} % of ${reach.total} edges reachable from Zero Mile${reach.pct < 0.9 ? ` — WARNING: ${reach.unreachableEdges.length} edges unreachable (broken links)` : ""}`);
  const metro = buildMetro(raw.osm, area.proj, terrain, area.rect);
  stage("metro");
  const walk = buildWalkGraph(net, terrain, regions.carriageway);
  stage("walk");
  const places = raw.osm.elements
    .filter((e) => e.type === "node" && e.lat !== undefined && ["suburb", "neighbourhood", "quarter", "locality"].includes(e.tags?.place ?? "") && (e.tags?.["name:en"] ?? e.tags?.name))
    .map((e) => {
      const [x, y] = area.proj.toLocal(e.lat!, e.lon!);
      return { name: (e.tags!["name:en"] ?? e.tags!.name)!, x: Math.round(x), z: Math.round(-y) };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.x - b.x);
  const outDir = join(OUT_ROOT, area.id);
  const T = area.tileSizeM;

  const manifest: Manifest = {
    version: 1,
    area: area.id,
    label: area.label,
    origin: area.origin,
    projection: area.proj.def,
    bounds: { minX: area.rect.minX, maxX: area.rect.maxX, minZ: -area.rect.maxY, maxZ: -area.rect.minY },
    tileSize: T,
    tiles: [],
    places,
    shopCategories: [...SHOP_CATEGORIES],
    roadgraph: { url: "roadgraph.json", bytes: 0, sha256: "" },
    walkgraph: { url: "walkgraph.json", bytes: 0, sha256: "" },
    source: {
      osmDate: raw.date,
      osmTimestamp: raw.osm.osm3s?.timestamp_osm_base,
      hashes: raw.hashes,
      dem: raw.dem.meta.source,
      demDatumM: Math.round(terrain.datum * 10) / 10,
    },
    stats: {
      roadEdges: net.edges.filter((e) => e.p.drivable).length,
      raisedEdges: net.edges.filter((e) => isRaised(e)).length,
      lanes: graph.lanes.length,
      connections: graph.connections.length,
      signals: graph.signals.length,
      buildings,
      buildingHeightsFromOsm: buildingStats.heightFromOsm,
      buildingHeightsFromOpenBuildings: buildingStats.heightFromOpenBuildings,
      buildingHeightsFromNeighbours: buildingStats.heightFromNeighbours,
      buildingHeightsFromRules: buildingStats.heightFromRules,
      buildingsDroppedOnRoads: buildingStats.droppedOnRoads,
      shopWalls,
      // Shops whose mapped point is inside the area (the rest are in the margin around it).
      shopsMapped: shopsInArea.length,
      shopsMappedFromOverture: shopsInArea.filter((s) => s.source === "overture").length,
      shopsOnWalls: realShops,
      commercialBuildings: buildingStats.commercial,
      trees: props.trees.length / 4,
      streetLights: props.lamps.length / 4,
      utilityPoles: props.poles.length / 3,
      wireSpans: props.wires.length / 2,
      walkLinks: walk.links.length,
      busStops: graph.stops.length,
      walkCrossings: walk.links.filter((l) => l.kind === 2).length,
      vendors: props.vendors.length / 4,
      parked: props.parked.length / 4,
      roofTanks: roof.tanks.length / 4,
      stairRooms: roof.stairs.length / 7,
      // Points are about 10 m apart.
      metroTrackKm: Math.round(metro.lines.reduce((n, l) => n + l.tracks.reduce((m, t) => m + t.length / 3, 0), 0) / 10) / 10,
      metroStations: metro.stations.length,
      driveReachablePct: Math.round(reach.pct * 1000) / 10,
      foodPlaces: food.length,
      worshipSites: 0, // set after map.json is built
    },
    attribution: [
      "Map data © OpenStreetMap contributors (ODbL)",
      ...(raw.buildings
        ? [
            `Buildings: Overture Maps Foundation, release ${raw.buildings.release} (ODbL): © OpenStreetMap contributors, Esri Community Maps contributors, Microsoft Global ML Building Footprints, Google Open Buildings`,
            "Building heights: Google Open Buildings 2.5D Temporal (CC BY 4.0)",
          ]
        : []),
      ...(raw.places
        ? [
            // TODO-VERIFY: Overture's recommended wording for Places attribution.
            `Shop locations and trades: Overture Maps Foundation Places, release ${raw.places.release} (CDLA-Permissive-2.0; includes Foursquare OS Places, Apache-2.0, and AllThePlaces, CC0). Shop names on signs are invented`,
          ]
        : []),
      ...(raw.landcover ? ["Land cover: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)"] : []),
      // TODO-VERIFY: exact Copernicus attribution wording (plan TODO-VERIFY 8).
      "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved",
    ],
  };

  if (opts.write !== false) {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(join(outDir, "tiles"), { recursive: true });
  }
  let totalTris = 0;
  let totalBytes = 0;
  for (const key of [...sink.tiles.keys()].sort()) {
    const t = sink.tiles.get(key)!;
    const origin: [number, number, number] = [t.i * T, 0, -t.j * T];
    const { glb, triangles } = await writeTileGlb(tileId(t.i, t.j), origin, t.parts);
    const url = `tiles/${tileId(t.i, t.j)}.glb`;
    if (opts.write !== false) writeFileSync(join(outDir, url), glb);
    manifest.tiles.push({ id: tileId(t.i, t.j), i: t.i, j: t.j, url, bytes: glb.byteLength, sha256: sha(glb), triangles, materials: [...t.parts.keys()].sort() });
    totalTris += triangles;
    totalBytes += glb.byteLength;
  }
  const graphJson = JSON.stringify(graph);
  const walkJson = JSON.stringify(walk);
  manifest.walkgraph = { url: "walkgraph.json", bytes: walkJson.length, sha256: sha(walkJson) };
  manifest.roadgraph = { url: "roadgraph.json", bytes: graphJson.length, sha256: sha(graphJson) };
  const mapData = buildMapData(cover, area.rect, raw.osm, net.osmPos, cover.ways);
  // Places of worship (P6 guardrail): the centroid and a radius of each worship footprint, in game
  // coordinates. The game keeps shoving and carjacking off within these.
  const worship: number[] = [];
  for (const f of footprints) {
    if (!f.worship) continue;
    const pts = f.polys.flatMap((p) => p.outer);
    if (!pts.length) continue;
    let x0 = Infinity, x1 = -Infinity, n0 = Infinity, n1 = -Infinity, sx = 0, sn = 0;
    for (const [px, pn] of pts) {
      sx += px;
      sn += pn;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (pn < n0) n0 = pn;
      if (pn > n1) n1 = pn;
    }
    const cx = sx / pts.length, cn = sn / pts.length;
    const radius = Math.max(25, Math.round(0.5 * Math.hypot(x1 - x0, n1 - n0) + 18));
    worship.push(Math.round(cx), Math.round(-cn), radius);
  }
  // Many places of worship are mapped as a single node (amenity=place_of_worship), not a building:
  // add those too, with a modest radius.
  for (const e of raw.osm.elements) {
    if (e.type !== "node" || e.lat === undefined || e.tags?.amenity !== "place_of_worship") continue;
    const [x, y] = area.proj.toLocal(e.lat, e.lon!);
    worship.push(Math.round(x), Math.round(-y), 45);
  }
  mapData.worship = worship;
  manifest.stats.worshipSites = worship.length / 3;
  const mapJson = JSON.stringify(mapData);
  manifest.map = { url: "map.json", bytes: mapJson.length, sha256: sha(mapJson) };
  const metroJson = JSON.stringify(metro);
  manifest.metro = { url: "metro.json", bytes: metroJson.length, sha256: sha(metroJson) };
  const propsJson = JSON.stringify(props);
  manifest.props = { url: "props.json", bytes: propsJson.length, sha256: sha(propsJson) };
  // Named shops the game can walk you into (food places and buyable stores): flat [x, z, cat,
  // variant] per shop. The game invents the name from the category and variant (signs.ts).
  const shopList: number[] = [];
  for (const s of shopsInArea) {
    if (s.cat < 0) continue;
    shopList.push(Math.round(s.at[0] * 10) / 10, Math.round(-s.at[1] * 10) / 10, s.cat, s.variant);
  }
  const shopsJson = JSON.stringify({ version: 1, categories: SHOP_CATEGORIES, shops: shopList });
  manifest.shops = { url: "shops.json", bytes: shopsJson.length, sha256: sha(shopsJson) };
  manifest.stats.triangles = totalTris;
  manifest.stats.tileBytes = totalBytes;
  if (opts.write !== false) {
    writeFileSync(join(outDir, "roadgraph.json"), graphJson);
    writeFileSync(join(outDir, "walkgraph.json"), walkJson);
    writeFileSync(join(outDir, "props.json"), propsJson);
    writeFileSync(join(outDir, "metro.json"), metroJson);
    writeFileSync(join(outDir, "map.json"), mapJson);
    writeFileSync(join(outDir, "shops.json"), shopsJson);
    writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  }
  return { net, terrain, regions, graph, walk, sink, footprints, props, metro, manifest };
}
