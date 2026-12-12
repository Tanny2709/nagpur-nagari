import { describe, expect, it } from "vitest";
import { makeProjection } from "../geo.ts";
import { area, bufferLines, difference, offset, pointInRegion, regionFromRings, toPolygons, triangulate, triangulationArea } from "../geom/poly.ts";
import { buildLaneGraph } from "../roads/lanegraph.ts";
import { laneOffset } from "../roads/markings.ts";
import { buildNetwork, LAYER_HEIGHT_M, MAX_GRADE } from "../roads/network.ts";
import { roadParams } from "../roads/params.ts";
import { shopRuns } from "../buildings.ts";
import { osmCategory, overtureCategory, SHOP_CATEGORIES } from "../shops.ts";
import { Terrain } from "../terrain.ts";
import { OsmBuilder, vincenty } from "./helpers.ts";

const ORIGIN = { lat: 21.1497877, lon: 79.0806859 }; // Zero Mile
const proj = makeProjection(ORIGIN);

/** Perfectly flat terrain for synthetic tests. */
function flatTerrain() {
  const g = { x0: -2000, y0: -2000, step: 4, nx: 1001, ny: 1001 };
  const z = new Float32Array(g.nx * g.ny);
  return new Terrain(g, z, z.slice(), 0);
}

describe("projection", () => {
  it("keeps distances within 5 cm of the ellipsoid across the Phase 1 area", () => {
    // Corners of the Phase 1 box (plan D9) and points between them.
    const pts = [
      [21.125, 79.03], [21.17, 79.095], [21.125, 79.095], [21.17, 79.03], [21.1497877, 79.0806859], [21.16, 79.045],
    ];
    for (const [la1, lo1] of pts)
      for (const [la2, lo2] of pts) {
        const [x1, y1] = proj.toLocal(la1, lo1);
        const [x2, y2] = proj.toLocal(la2, lo2);
        expect(Math.abs(Math.hypot(x2 - x1, y2 - y1) - vincenty(la1, lo1, la2, lo2))).toBeLessThan(0.05);
      }
  });

  it("round-trips lat/lon to the millimetre and puts the origin at 0,0", () => {
    const [x, y] = proj.toLocal(21.16, 79.05);
    const back = proj.toLatLon(x, y);
    expect(vincenty(21.16, 79.05, back.lat, back.lon)).toBeLessThan(0.001);
    const [ox, oy] = proj.toLocal(ORIGIN.lat, ORIGIN.lon);
    expect(Math.hypot(ox, oy)).toBeLessThan(1e-6);
  });
});

describe("polygons", () => {
  it("buffers a line to its full width", () => {
    expect(area(bufferLines([[[0, 0], [100, 0]]], 3.5, "butt"))).toBeCloseTo(700, 0);
    // Round ends: arcs are polygons within 3 cm of the true circle, so slightly smaller.
    expect(Math.abs(area(bufferLines([[[0, 0], [100, 0]]], 4)) - (800 + Math.PI * 16))).toBeLessThan(1);
  });

  it("grows and shrinks polygons by exactly the distance asked", () => {
    const sq = regionFromRings([[[0, 0], [10, 0], [10, 10], [0, 10]]]);
    expect(area(offset(sq, 1))).toBeCloseTo(100 + 40 + Math.PI, 0);
    expect(area(offset(sq, -1))).toBeCloseTo(64, 1);
  });

  it("keeps holes when splitting regions", () => {
    const donut = difference(regionFromRings([[[0, 0], [10, 0], [10, 10], [0, 10]]]), regionFromRings([[[2, 2], [8, 2], [8, 8], [2, 8]]]));
    const polys = toPolygons(donut);
    expect(polys).toHaveLength(1);
    expect(polys[0].holes).toHaveLength(1);
    expect(triangulationArea(triangulate(polys))).toBeCloseTo(64, 3);
  });

  it("merges overlapping roads into one surface without double-covering the junction", () => {
    const cross = bufferLines([[[-50, 0], [50, 0]], [[0, -50], [0, 50]]], 4, "butt");
    // Two 100 x 8 strips overlap in an 8 x 8 square.
    expect(area(cross)).toBeCloseTo(800 + 800 - 64, 0);
    expect(triangulationArea(triangulate(toPolygons(cross)))).toBeCloseTo(area(cross), 0);
  });
});

describe("road defaults (Nagpur rules where OSM has no tags)", () => {
  it("gives a two-way primary road 4 lanes, a median and footpaths", () => {
    const p = roadParams({ highway: "primary" })!;
    expect(p.lanesFwd + p.lanesBwd).toBe(4);
    expect(p.median).toBeGreaterThan(0);
    expect(p.footLeft).toBeGreaterThan(0);
    expect(p.footRight).toBeGreaterThan(0);
  });

  it("puts the footpath of a one-way trunk half on the left only (kerb side in left-hand traffic)", () => {
    const p = roadParams({ highway: "trunk", oneway: "yes" })!;
    expect(p.lanesBwd).toBe(0);
    expect(p.footLeft).toBeGreaterThan(0);
    expect(p.footRight).toBe(0);
  });

  it("respects lanes and width tags", () => {
    const p = roadParams({ highway: "secondary", lanes: "4", width: "14" })!;
    expect(p.lanesFwd + p.lanesBwd).toBe(4);
    expect(p.width).toBeCloseTo(14);
  });

  it("skips roads under construction and areas", () => {
    expect(roadParams({ highway: "construction" })).toBeUndefined();
    expect(roadParams({ highway: "pedestrian", area: "yes" })).toBeUndefined();
  });

  it("makes bridges layer 1 without footpaths", () => {
    const p = roadParams({ highway: "trunk", bridge: "yes", oneway: "yes" })!;
    expect(p.layer).toBe(1);
    expect(p.footLeft + p.footRight).toBe(0);
  });
});

describe("lane graph (left-hand traffic)", () => {
  // A four-way junction at the origin: east-west secondary, north-south residential.
  function crossroads(signal = false) {
    const b = new OsmBuilder(proj);
    const c = b.node(0, 0, signal ? { highway: "traffic_signals" } : undefined);
    const w = b.node(-100, 0), e = b.node(100, 0), n = b.node(0, 100), s = b.node(0, -100);
    b.way([w, c, e], { highway: "secondary" });
    b.way([s, c, n], { highway: "residential" });
    return { osm: b.result(), c };
  }

  it("puts lanes travelling in the way's direction on the left of the centreline", () => {
    const net = buildNetwork(crossroads().osm, proj);
    const eastbound = net.edges.find((e) => e.pts[0][0] < -50)!; // west -> centre
    expect(laneOffset(eastbound, 1, 0)).toBeGreaterThan(0); // left of travel = north side
    expect(laneOffset(eastbound, -1, 0)).toBeLessThan(0);
  });

  it("connects every arriving lane, with left turns from the kerb lane and no U-turns at junctions", () => {
    const g = buildLaneGraph(buildNetwork(crossroads().osm, proj), flatTerrain());
    const arriving = g.lanes.filter((l) => l.to === g.nodes.find((n) => n.x === 0 && n.z === 0)!.id);
    for (const l of arriving) expect(g.connections.some((c) => c.from === l.id)).toBe(true);
    for (const c of g.connections) {
      const from = g.lanes[c.from];
      const to = g.lanes[c.to];
      if (c.turn === "left") expect(from.index).toBe(0);
      if (c.turn === "right") expect(from.index).toBe(Math.max(...g.lanes.filter((l) => l.edge === from.edge && l.dir === from.dir).map((l) => l.index)));
      expect(c.turn === "uturn" && from.edge !== to.edge).toBe(false);
    }
    expect(g.connections.filter((c) => c.turn === "uturn")).toHaveLength(4); // only at the 4 dead ends (one lane each way)
  });

  it("classifies a turn to the north from an eastbound road as a left turn", () => {
    const g = buildLaneGraph(buildNetwork(crossroads().osm, proj), flatTerrain());
    const centre = g.nodes.find((n) => n.x === 0 && n.z === 0)!.id;
    const eastIn = g.lanes.find((l) => l.to === centre && g.edges[l.edge].pts[0][0] < -50 && l.dir === 1)!;
    const northOut = g.lanes.filter((l) => l.from === centre && g.edges[l.edge].pts.some((p) => p[2] < -50));
    const c = g.connections.find((c) => c.from === eastIn.id && northOut.some((l) => l.id === c.to));
    expect(c?.turn).toBe("left");
  });

  it("gives a signalled junction two phases, one per road axis", () => {
    const g = buildLaneGraph(buildNetwork(crossroads(true).osm, proj), flatTerrain());
    expect(g.signals).toHaveLength(1);
    expect(g.signals[0].phases).toHaveLength(2);
  });
});

describe("flyovers", () => {
  it("raises bridges to 7 m per layer and ramps down at no more than 5%", () => {
    const b = new OsmBuilder(proj);
    const a = b.node(-400, 0), p = b.node(-100, 0), q = b.node(100, 0), z = b.node(400, 0);
    b.way([a, p], { highway: "trunk", oneway: "yes" });
    b.way([p, q], { highway: "trunk", oneway: "yes", bridge: "yes", layer: "1" });
    b.way([q, z], { highway: "trunk", oneway: "yes" });
    const net = buildNetwork(b.result(), proj);
    const bridge = net.edges.find((e) => e.p.bridge)!;
    expect(Math.min(...bridge.lift)).toBe(LAYER_HEIGHT_M);
    const ramp = net.edges.find((e) => !e.p.bridge && e.pts.some((pt) => pt[0] < -300))!;
    const atJoin = ramp.lift[ramp.pts.findIndex((pt) => Math.abs(pt[0] + 100) < 1)];
    const atFar = ramp.lift[ramp.pts.findIndex((pt) => Math.abs(pt[0] + 400) < 1)];
    expect(atJoin).toBeCloseTo(LAYER_HEIGHT_M);
    expect(atFar).toBe(0); // 300 m away: past the 140 m ramp
    expect(LAYER_HEIGHT_M / MAX_GRADE).toBeLessThanOrEqual(300);
  });
});

describe("pointInRegion", () => {
  it("is exact and treats holes as outside", () => {
    const square = (c: number, r: number): [number, number][] => [[c - r, c - r], [c + r, c - r], [c + r, c + r], [c - r, c + r]];
    const ring = difference(regionFromRings([square(0, 10)]), regionFromRings([square(0, 4)]));
    expect(pointInRegion([7, 0], ring)).toBe(true);
    expect(pointInRegion([0, 0], ring)).toBe(false); // in the hole
    expect(pointInRegion([10.05, 0], ring)).toBe(false);
    expect(pointInRegion([9.95, 0], ring)).toBe(true);
  });
});

describe("shop categories", () => {
  const cat = (c: string) => SHOP_CATEGORIES.indexOf(c as (typeof SHOP_CATEGORIES)[number]);
  it("sorts Overture places by their most specific term", () => {
    expect(overtureCategory({ hierarchy: ["shopping", "specialty_store", "electronics_store", "mobile_phone_store"] })).toBe(cat("electronics"));
    expect(overtureCategory({ hierarchy: ["food_and_drink", "casual_eatery", "bakery"] })).toBe(cat("sweets-bakery"));
    expect(overtureCategory({ hierarchy: ["food_and_drink", "casual_eatery", "cafe"] })).toBe(cat("tea-snacks"));
    expect(overtureCategory({ hierarchy: ["services_and_business", "financial_service", "atm"] })).toBe(cat("bank"));
    expect(overtureCategory({ hierarchy: ["education", "educational_service", "test_preparation"] })).toBe(cat("coaching"));
    expect(overtureCategory({ hierarchy: ["shopping"] })).toBe(-1);
  });
  it("gives institutions and places of worship no shopfront", () => {
    expect(overtureCategory({ hierarchy: ["health_care", "hospital"] })).toBeUndefined();
    expect(overtureCategory({ hierarchy: ["education", "place_of_learning", "college_university"] })).toBeUndefined();
    expect(overtureCategory({ hierarchy: ["community_and_government", "religious_organization", "hindu_place_of_worship"] })).toBeUndefined();
    expect(overtureCategory({ hierarchy: ["community_and_government", "government_office"] })).toBeUndefined();
  });
  it("reads OSM shop and amenity tags", () => {
    expect(osmCategory({ shop: "jewelry" })).toBe(cat("jewellery-optical"));
    expect(osmCategory({ amenity: "pharmacy" })).toBe(cat("medical"));
    expect(osmCategory({ shop: "something_rare" })).toBe(-1);
    expect(osmCategory({ amenity: "place_of_worship" })).toBeUndefined();
  });
});

describe("shopRuns", () => {
  it("gives each shop its own bays, in order, covering the wall", () => {
    const runs = shopRuns([{ t: 0.9, cat: 2, variant: 0 }, { t: 0.1, cat: 6, variant: 1 }], 6);
    expect(runs).toEqual([[0, 3, 1 + 6 * 4 + 1], [3, 6, 1 + 2 * 4]]);
  });
  it("spreads shops that share one point, one bay each at least", () => {
    const runs = shopRuns([0, 1, 2].map(() => ({ t: 0.5, cat: 3, variant: 0 })), 4);
    expect(runs).toHaveLength(3);
    for (const [a, b] of runs) expect(b).toBeGreaterThan(a);
    expect(runs[0][0]).toBe(0);
    expect(runs.at(-1)![1]).toBe(4);
    // Neighbours of one trade never share a name.
    for (let i = 1; i < runs.length; i++) expect(runs[i][2]).not.toBe(runs[i - 1][2]);
  });
  it("keeps only as many shops as there are bays", () => {
    expect(shopRuns([0.2, 0.4, 0.6].map((t) => ({ t, cat: -1, variant: 0 })), 2)).toHaveLength(2);
  });
});

describe("multipolygon outlines", () => {
  it("joins open ways end to end into closed loops, whichever way round they're drawn", async () => {
    const { stitch } = await import("../landcover.ts");
    // Futala Lake's shape: one outline drawn as two open ways, the second one backwards.
    expect(stitch([[1, 2, 3], [5, 4, 3]]).map((r) => r.length)).toEqual([]);
    expect(stitch([[1, 2, 3], [5, 4, 3], [5, 6, 1]])).toEqual([[5, 6, 1, 2, 3, 4, 5]]);
    expect(stitch([[7, 8, 9, 7]])).toEqual([[7, 8, 9, 7]]);
  });
});

describe("map outlines", () => {
  it("simplifies a closed ring to within the tolerance, keeping its corners", async () => {
    const { simplifyRing, ringArea } = await import("../mapdata.ts");
    // A 100 m square with extra points along its sides, a little off the line.
    const ring: [number, number][] = [];
    for (let i = 0; i < 10; i++) ring.push([i * 10, i % 2 ? 0.3 : 0]);
    for (let i = 0; i < 10; i++) ring.push([100, i * 10]);
    for (let i = 0; i < 10; i++) ring.push([100 - i * 10, 100]);
    for (let i = 0; i < 10; i++) ring.push([0, 100 - i * 10]);
    const s = simplifyRing(ring, 1);
    expect(s.length).toBe(4);
    expect(Math.abs(ringArea(s))).toBeCloseTo(10000, 0);
  });
});

describe("drive reachability", () => {
  it("flags edges you can't reach from the start, respecting one-way", async () => {
    const { driveReachability } = await import("../roads/lanegraph.ts");
    const edge = (id: number, from: number, to: number, fwd: number, bwd: number, pts: [number, number, number][]) => ({
      id, way: id, highway: "residential", from, to, pts, length: 10, width: 7, median: 0, laneWidth: 3, lanesFwd: fwd, lanesBwd: bwd, speedKmh: 30, layer: 0,
    });
    // 0-1-2 joined (two-way), plus an island edge 3-4 with no connection to them.
    const g = {
      version: 1, units: "m", trafficSide: "left", nodes: [], lanes: [], connections: [], exits: [], stops: [], signals: [],
      edges: [
        edge(0, 0, 1, 1, 1, [[0, 0, 0], [10, 0, 0]]),
        edge(1, 1, 2, 1, 1, [[10, 0, 0], [20, 0, 0]]),
        edge(2, 3, 4, 1, 1, [[500, 0, 500], [510, 0, 500]]),
      ],
    } as never;
    const r = driveReachability(g, [0, 0]);
    expect(r.total).toBe(3);
    expect(r.reachable).toBe(2);
    expect(r.unreachableEdges).toEqual([2]);

    // A one-way edge leaving node 2 can be entered; one only reachable against its direction can't.
    const g2 = {
      version: 1, units: "m", trafficSide: "left", nodes: [], lanes: [], connections: [], exits: [], stops: [], signals: [],
      edges: [edge(0, 0, 1, 1, 1, [[0, 0, 0], [10, 0, 0]]), edge(1, 2, 1, 1, 0, [[20, 0, 0], [10, 0, 0]])],
    } as never;
    // edge 1 is one-way 2->1; from the start we reach node 1 but can't go up a one-way into node 2.
    expect(driveReachability(g2, [0, 0]).reachable).toBe(1);
  });
});
