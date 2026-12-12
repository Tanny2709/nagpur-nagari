// Checks on the real M1 build (skipped when there's no cached OSM data, e.g. a fresh clone).
// These are M1's acceptance criteria in test form: roads within 2 m of OSM, clean junctions,
// a usable left-hand lane graph, budgets per tile, and reproducible output.

import { describe, expect, it, vi } from "vitest";
import { loadArea } from "../areas.ts";
import { build, type BuildResult } from "../build.ts";
import { latestRawDate, readRaw } from "../fetch.ts";
import { SHOP_CATEGORIES, SIGN_VARIANTS } from "../shops.ts";
import { WalkKind } from "../roads/walkgraph.ts";
import { area, clipToRect, difference, intersect, pointInRegion, pointInRing, regionFromRings, toPolygons, triangulate, triangulationArea, union } from "../geom/poly.ts";
import { groundRegions } from "../roads/surfaces.ts";
import { rasterize } from "../terrain.ts";
import { vincenty } from "./helpers.ts";

const date = latestRawDate("m1");
const suite = date ? describe : describe.skip;
vi.setConfig({ testTimeout: 120_000 });

suite("M1 build on real data", () => {
  const areaDef = loadArea("m1");
  let r: BuildResult;
  const get = async () => (r ??= await build(areaDef, readRaw("m1", date!), { write: false }));

  it("puts every road centreline within 2 m of its OSM position", async () => {
    const { graph, net } = await get();
    // Index OSM nodes by their projected position, then compare the exported points back in lat/lon.
    let worst = 0;
    let checked = 0;
    for (const e of graph.edges) {
      const src = net.edges.find((n) => n.wayId === e.way && n.from === e.from && n.to === e.to)!;
      e.pts.forEach(([x, , z], i) => {
        const back = areaDef.proj.toLatLon(x, -z);
        const osmId = src.nodeIds[i];
        const truth = areaDef.proj.toLatLon(...net.osmPos.get(osmId)!);
        worst = Math.max(worst, vincenty(truth.lat, truth.lon, back.lat, back.lon));
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(1000);
    expect(worst).toBeLessThan(2); // brief: under 2 m. In practice this is rounding (~1 cm).
  });

  it("never covers the same ground twice: road surface and footpath don't overlap", async () => {
    const { regions, sink } = await get();
    // They share kilometres of kerb line, where centimetre rounding leaves hair-thin slivers.
    // Sampling both on a 0.5 m grid ignores those; a real overlap would hit sample points.
    const { minX, maxX, minY, maxY } = areaDef.rect;
    const g = { x0: minX + 0.13, y0: minY + 0.17, step: 0.5, nx: (maxX - minX) * 2, ny: (maxY - minY) * 2 };
    const road = rasterize(toPolygons(regions.carriageway), g);
    const foot = rasterize(toPolygons(regions.footpath), g);
    let footCells = 0;
    const hits: [number, number][] = [];
    for (let k = 0; k < road.length; k++) {
      footCells += foot[k];
      if (road[k] & foot[k]) hits.push([k % g.nx, Math.floor(k / g.nx)]);
    }
    expect(footCells).toBeGreaterThan(10_000); // sanity: footpaths exist
    // Where outlines meet at shared corners, a few isolated sample points land in both. A real
    // mistake (a footpath laid across a road) is one big patch: the narrowest footpath is
    // 1.5 m wide, so even a short one over a road is well over 5 m². Seen: largest 2.25 m².
    const patches: { i: number; j: number; n: number }[] = [];
    for (const [i, j] of hits) {
      const p = patches.find((q) => Math.abs(q.i - i) <= 6 && Math.abs(q.j - j) <= 6);
      if (p) p.n++;
      else patches.push({ i, j, n: 1 });
    }
    expect(Math.max(0, ...patches.map((p) => p.n)) * 0.25).toBeLessThan(5);
    // Triangles cover each tile's road surface exactly once (as the tiles are emitted).
    const T = sink.tileSize;
    for (const t of sink.allTiles()) {
      const clipped = clipToRect(regions.carriageway, t.i * T, t.j * T, (t.i + 1) * T, (t.j + 1) * T);
      const a = area(clipped);
      if (a < 1) continue;
      expect(Math.abs(triangulationArea(triangulate(toPolygons(clipped))) - a) / a).toBeLessThan(0.002);
    }
  });

  it("keeps regions intact when they are combined", async () => {
    const { net } = await get();
    const r = groundRegions(net);
    const before = [r.carriageway, r.footpath, r.median].map(area);
    union(r.carriageway, r.footpath, r.median, r.paved);
    expect([r.carriageway, r.footpath, r.median].map(area)).toEqual(before);
    // Medians of divided roads: a strip between carriageways, far smaller than the roads.
    expect(before[2]).toBeGreaterThan(1000);
    expect(before[2]).toBeLessThan(before[0] / 4);
  });

  it("gives every arriving lane somewhere to go, and only U-turns at dead ends", async () => {
    const { graph } = await get();
    const hasExit = new Set([...graph.connections.map((c) => c.from), ...graph.exits]);
    for (const l of graph.lanes) expect(hasExit.has(l.id)).toBe(true);
    // Exits are where one-way roads leave the mapped data, never inside the playable area.
    const b = (await get()).manifest.bounds;
    for (const id of graph.exits) {
      const n = graph.nodes.find((x) => x.id === graph.lanes[id].to)!;
      const inside = n.x > b.minX + 1 && n.x < b.maxX - 1 && n.z > b.minZ + 1 && n.z < b.maxZ - 1;
      expect(inside, `exit lane ${id} ends inside the area at ${n.x}, ${n.z}`).toBe(false);
    }
    for (const c of graph.connections) if (c.turn === "uturn") expect(graph.lanes[c.from].edge).toBe(graph.lanes[c.to].edge);
  });

  it("fills the area with buildings from Overture, kept off roads and footpaths, with measured heights", async () => {
    const { footprints, manifest, regions } = await get();
    const raw = readRaw("m1", date!);
    if (!raw.buildings) return; // cache from before M2: OSM buildings only
    expect(manifest.stats.buildings).toBeGreaterThan(900); // OSM alone has 245 here
    const s = manifest.stats;
    const total = s.buildingHeightsFromOsm + s.buildingHeightsFromOpenBuildings + s.buildingHeightsFromNeighbours + s.buildingHeightsFromRules;
    expect(s.buildingHeightsFromOpenBuildings / total).toBeGreaterThan(0.5);
    expect(s.buildingHeightsFromRules / total).toBeLessThan(0.1);
    // Nothing built on the carriageway or the footpaths (rounding slivers only).
    const all = union(...footprints.flatMap((f) => f.polys.map((p) => difference(regionFromRings([p.outer]), regionFromRings(p.holes)))));
    expect(area(intersect(all, regions.carriageway))).toBeLessThan(5);
    expect(area(intersect(all, regions.footpath))).toBeLessThan(5);
    // Hand-made landmarks (Zero Mile, the chai tapri) keep their ground.
    for (const l of areaDef.landmarks) for (const f of footprints) for (const p of f.polys) for (const [x, y] of p.outer) expect(Math.hypot(x - l.x, y - l.y)).toBeGreaterThan(l.radiusM - 0.05);
    for (const f of footprints) {
      expect(f.height).toBeGreaterThanOrEqual(3);
      expect(f.height).toBeLessThanOrEqual(100);
    }
    expect(manifest.attribution.some((a) => a.includes("Overture"))).toBe(true);
    expect(manifest.attribution.some((a) => a.includes("Google Open Buildings 2.5D"))).toBe(true);
    if (raw.landcover) expect(manifest.attribution.some((a) => a.includes("ESA WorldCover project 2021"))).toBe(true);
  });

  it("gives every building wall a facade, and places of worship no shopfronts", async () => {
    const { sink, footprints, manifest } = await get();
    for (const t of sink.tiles.values()) {
      const b = t.parts.get("building");
      if (b) expect(b.facade?.length).toBe((b.pos.length / 3) * 4);
    }
    // Main roads, plus bazaar streets where WorldCover sees built-up land.
    expect(manifest.stats.shopWalls).toBeGreaterThan(readRaw("m1", date!).landcover ? 150 : 20);
    for (const f of footprints) if (f.worship) expect(f.commercial).toBe(false);
  });

  it("puts real shops from Overture Places and OSM on walls, with their trade's sign", async () => {
    const { sink, manifest } = await get();
    const raw = readRaw("m1", date!);
    if (!raw.places) return;
    expect(manifest.shopCategories).toEqual([...SHOP_CATEGORIES]);
    // Most mapped shops get a stretch of wall (the rest have no building or street nearby).
    expect(manifest.stats.shopsMapped).toBeGreaterThan(300);
    expect(manifest.stats.shopsOnWalls).toBeGreaterThan(manifest.stats.shopsMapped * 0.7);
    expect(manifest.attribution.some((a) => a.includes("Overture Maps Foundation Places"))).toBe(true);
    // Sign codes decode to a shopfront and a cell inside the atlas.
    const codes = new Set<number>();
    for (const t of sink.tiles.values()) {
      const f = t.parts.get("building")?.facade ?? [];
      for (let k = 3; k < f.length; k += 4) {
        const code = Math.floor(f[k] * 512);
        const [kind, sign] = [Math.floor(code / 128), code % 128];
        expect(kind).toBeLessThanOrEqual(2);
        if (sign) {
          expect(kind).toBe(1);
          expect(sign).toBeLessThanOrEqual(SHOP_CATEGORIES.length * SIGN_VARIANTS);
          codes.add(sign);
        }
      }
    }
    // Many trades are represented, not just one.
    expect(new Set([...codes].map((c) => Math.floor((c - 1) / SIGN_VARIANTS))).size).toBeGreaterThan(10);
  });

  it("places street lights and trees off the carriageway and out of buildings", async () => {
    const { props, regions, footprints } = await get();
    expect(props.lamps.length / 4).toBeGreaterThan(50);
    expect(props.trees.length / 4).toBeGreaterThan(500);
    const built = union(...footprints.flatMap((f) => f.polys.map((p) => regionFromRings([p.outer]))));
    // Every prop's footprint as one region, intersected once (per-prop calls take minutes).
    const squares = (flat: number[], stride: number, r: number) => {
      const rings: [number, number][][] = [];
      for (let k = 0; k < flat.length; k += stride) {
        const [x, y] = [flat[k], -flat[k + 1]];
        rings.push([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
      }
      return union(regionFromRings(rings));
    };
    expect(area(intersect(squares(props.lamps, 4, 0.1), regions.carriageway)), "lamps on the carriageway").toBe(0);
    const trees = squares(props.trees, 4, 0.5);
    expect(area(intersect(trees, regions.paved)), "trees on paving").toBe(0);
    expect(area(intersect(trees, built)), "trees in buildings").toBe(0);
  });

  it("runs utility poles along side streets, off the road, with wires between near neighbours", async () => {
    const { props, regions } = await get();
    const n = props.poles.length / 3;
    expect(n).toBeGreaterThan(50);
    for (let k = 0; k < props.poles.length; k += 3) expect(pointInRegion([props.poles[k], -props.poles[k + 1]], regions.carriageway)).toBe(false);
    expect(props.wires.length / 2).toBeGreaterThan(n * 0.7);
    for (let k = 0; k < props.wires.length; k += 2) {
      const [a, b] = [props.wires[k], props.wires[k + 1]];
      expect(a).not.toBe(b);
      expect(Math.max(a, b)).toBeLessThan(n);
      expect(Math.hypot(props.poles[a * 3] - props.poles[b * 3], props.poles[a * 3 + 1] - props.poles[b * 3 + 1])).toBeLessThanOrEqual(75);
    }
  });

  it("sets up street vendors by busy footpaths, off the road and out of buildings", async () => {
    const { props, regions, footprints } = await get();
    const v = props.vendors;
    expect(v.length / 4).toBeGreaterThan(50);
    const built = union(...footprints.flatMap((f) => f.polys.map((p) => regionFromRings([p.outer]))));
    for (let k = 0; k < v.length; k += 4) {
      const p: [number, number] = [v[k], -v[k + 1]];
      expect(pointInRegion(p, regions.carriageway)).toBe(false);
      expect(pointInRegion(p, built)).toBe(false);
      expect([0, 1, 2, 3]).toContain(v[k + 3]);
    }
  });

  it("parks cars, autos and two-wheelers off the carriageway, the footpath and buildings", async () => {
    const { props, regions, footprints } = await get();
    const v = props.parked;
    expect(v.length / 4).toBeGreaterThan(150);
    const kinds = new Set<number>();
    const built = union(...footprints.flatMap((f) => f.polys.map((p) => regionFromRings([p.outer]))));
    for (let k = 0; k < v.length; k += 4) {
      const p: [number, number] = [v[k], -v[k + 1]];
      expect(pointInRegion(p, regions.carriageway)).toBe(false);
      expect(pointInRegion(p, regions.paved)).toBe(false);
      expect(pointInRegion(p, built)).toBe(false);
      kinds.add(v[k + 3]);
    }
    expect([...kinds].sort()).toEqual([0, 1, 2, 3]);
  });

  it("puts water tanks and stair rooms on roofs, at roof height", async () => {
    const { props, footprints, terrain } = await get();
    const tanks = props.tanks ?? [];
    expect(tanks.length / 4).toBeGreaterThan(200);
    expect((props.stairs ?? []).length / 7).toBeGreaterThan(50);
    for (let k = 0; k < tanks.length; k += 4) {
      const p: [number, number] = [tanks[k], -tanks[k + 2]];
      const home = footprints.find((f) => f.polys.some((poly) => pointInRing(p, poly.outer)));
      expect(home).toBeDefined();
      // On a roof (buildings are 3 m or more, measured from the lowest ground under them), not on the ground.
      expect(tanks[k + 1] - terrain.groundAt(p[0], p[1])).toBeGreaterThan(1.5);
    }
  });

  it("builds a walk graph: footpaths off the road, corners round it, crossings over it", async () => {
    const { walk, regions, graph } = await get();
    const onRoad = (p: [number, number, number]) => pointInRegion([p[0], -p[2]], regions.carriageway);
    const share = (kind: number, pick: (pts: [number, number, number][]) => [number, number, number][]) => {
      const pts = walk.links.filter((l) => l.kind === kind).flatMap((l) => pick(l.pts));
      return pts.filter(onRoad).length / pts.length;
    };
    expect(share(WalkKind.footpath, (p) => p)).toBeLessThan(0.02);
    expect(share(WalkKind.corner, (p) => p.slice(1, -1))).toBeLessThan(0.05);
    const crossings = walk.links.filter((l) => l.kind === WalkKind.crossing);
    expect(crossings.length).toBeGreaterThan(300);
    for (const c of crossings) {
      expect(graph.edges[c.edge!]).toBeDefined();
      expect(graph.nodes.some((n) => n.id === c.node)).toBe(true);
      const [a, b] = [c.pts[0], c.pts.at(-1)!];
      expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeLessThan(45);
    }
    // Mostly one network (small pieces sit in the margin, cut off by flyovers or the map edge).
    const parent = walk.nodes.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (const l of walk.links) parent[find(l.a)] = find(l.b);
    const used = [...new Set(walk.links.flatMap((l) => [l.a, l.b]))];
    const sizes = new Map<number, number>();
    for (const n of used) sizes.set(find(n), (sizes.get(find(n)) ?? 0) + 1);
    // Most footpaths are in one connected component. (Flyover ramps now reach the ground over a
    // little more road, so a few footpaths beside them drop out — the figure sits right around 0.6.)
    expect(Math.max(...sizes.values()) / used.length).toBeGreaterThan(0.58);
  });

  it("puts bus stops on kerb lanes: the mapped ones, and more along main roads", async () => {
    const { graph } = await get();
    expect(graph.stops.filter((s) => s.source === "osm").length).toBeGreaterThanOrEqual(1);
    expect(graph.stops.length).toBeGreaterThan(20);
    for (const st of graph.stops) {
      const lane = graph.lanes[st.lane];
      expect(lane.index).toBe(0);
      expect(st.s).toBeGreaterThan(0);
      expect(st.s).toBeLessThan(graph.edges[lane.edge].length);
    }
  });

  it("signals the junctions OSM tags with traffic lights", async () => {
    const { graph } = await get();
    expect(graph.signals.length).toBeGreaterThanOrEqual(10);
    for (const s of graph.signals) expect(s.phases.length).toBeGreaterThanOrEqual(1);
  });

  it("raises the flyovers", async () => {
    const { graph } = await get();
    const decks = graph.edges.filter((e) => e.layer > 0);
    expect(decks.length).toBeGreaterThan(0);
    for (const e of decks) {
      const ground = Math.min(...e.pts.map((p) => p[1]));
      expect(ground).toBeGreaterThan(-20); // sanity: within the area's terrain range
    }
  });

  it("stays inside the per-tile budget for Medium on mobile", async () => {
    const { manifest } = await get();
    for (const t of manifest.tiles) expect(t.triangles).toBeLessThan(60_000);
    expect(manifest.stats.tileBytes).toBeLessThan(4e6);
  });

  it("raises the Metro from OSM: both tracks well above the road, stations on them", async () => {
    const { metro, terrain } = await get();
    const orange = metro.lines.find((l) => /orange/i.test(l.name));
    expect(orange?.tracks.length).toBe(2);
    for (const t of orange!.tracks)
      for (let k = 0; k < t.length; k += 3) {
        // y is the rail top over smoothed ground: well clear of the road (and its flyovers) below.
        const clearance = t[k + 1] - terrain.groundAt(t[k], -t[k + 2]);
        expect(clearance).toBeGreaterThan(8);
        expect(clearance).toBeLessThan(25);
      }
    // Zero Mile, and Sitabuldi (the interchange, on both lines), from OSM's names.
    const names = metro.stations.map((s) => s.name);
    expect(names.sort()).toEqual(["Sitabuldi", "Sitabuldi", "Zero Mile"]);
    expect(new Set(metro.stations.filter((s) => s.name === "Sitabuldi").map((s) => s.line)).size).toBe(2);
    for (const s of metro.stations) {
      const line = metro.lines.find((l) => l.name === s.line)!;
      const d = Math.min(...line.tracks.flatMap((t) => Array.from({ length: t.length / 3 }, (_, k) => Math.hypot(t[k * 3] - s.x, t[k * 3 + 2] - s.z))));
      expect(d).toBeLessThan(6);
    }
  });

  it("builds the same files every time from the same cache", async () => {
    const a = await get();
    const b = await build(areaDef, readRaw("m1", date!), { write: false });
    expect(b.manifest.tiles.map((t) => t.sha256)).toEqual(a.manifest.tiles.map((t) => t.sha256));
    expect(b.manifest.roadgraph.sha256).toBe(a.manifest.roadgraph.sha256);
  });
});
