// Raw cache -> game files in apps/game/public/city/<area>/:
//   manifest.json   tiles, hashes, sources, attribution
//   roadgraph.json  lane graph (left-hand traffic)
//   props.json      street lights and trees
//   tiles/<i>_<j>.glb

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
import { TileSink, tileId } from "./mesh.ts";
import { buildLaneGraph, type LaneGraph } from "./roads/lanegraph.ts";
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
  source: { osmDate: string; osmTimestamp?: string; hashes: Record<string, string>; dem: string; demDatumM: number };
  stats: Record<string, number>;
  attribution: string[];
}

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

export async function build(area: Area, raw: RawData, opts: { write?: boolean } = {}): Promise<BuildResult> {
  const net = buildNetwork(raw.osm, area.proj);
  const terrain = buildTerrain(raw.dem, area.proj, area.rect);
  const regions = groundRegions(net);
  terrain.flattenUnder(regions.paved);

  const sink = new TileSink(area.tileSizeM, area.rect);
  emitTerrain(sink, terrain);
  const cover = parksAndWater(raw.osm, net.osmPos);
  emitLandcover(sink, terrain, cover, regions.paved);
  emitFlat(sink, terrain, regions.carriageway, "asphalt", 0);
  emitFlat(sink, terrain, regions.footpath, "footpath", FOOTPATH_HEIGHT_M);
  emitWalls(sink, terrain, regions.footpath, "kerb", FOOTPATH_HEIGHT_M);
  emitFlat(sink, terrain, regions.median, "median", MEDIAN_HEIGHT_M);
  emitWalls(sink, terrain, regions.median, "kerb", MEDIAN_HEIGHT_M);
  emitRaised(sink, terrain, net);
  emitMarkings(sink, terrain, net);
  const { footprints, stats: buildingStats } = collectBuildings(raw, area.proj, net.osmPos, cover.ways, regions.paved, area.landmarks);
  const shops = collectShops(raw.osm, raw.places?.places, area.proj);
  const r = area.rect;
  const shopsInArea = shops.filter(({ at: [x, y] }) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY);
  const { buildings, shopWalls, realShops, roof } = emitBuildings(sink, terrain, footprints, net.edges, shops);

  const props = { ...placeProps(net, regions, footprints, cover, area.rect, area.landmarks, raw.landcover && { ...raw.landcover, proj: area.proj }), ...roof };
  const busStops = raw.osm.elements
    .filter((e) => e.type === "node" && e.lat !== undefined && (e.tags?.highway === "bus_stop" || (e.tags?.public_transport === "platform" && e.tags?.bus === "yes")))
    .map((e) => area.proj.toLocal(e.lat!, e.lon!));
  const graph = buildLaneGraph(net, terrain, busStops);
  const walk = buildWalkGraph(net, terrain, regions.carriageway);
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
  const propsJson = JSON.stringify(props);
  manifest.props = { url: "props.json", bytes: propsJson.length, sha256: sha(propsJson) };
  manifest.stats.triangles = totalTris;
  manifest.stats.tileBytes = totalBytes;
  if (opts.write !== false) {
    writeFileSync(join(outDir, "roadgraph.json"), graphJson);
    writeFileSync(join(outDir, "walkgraph.json"), walkJson);
    writeFileSync(join(outDir, "props.json"), propsJson);
    writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  }
  return { net, terrain, regions, graph, walk, sink, footprints, props, manifest };
}
