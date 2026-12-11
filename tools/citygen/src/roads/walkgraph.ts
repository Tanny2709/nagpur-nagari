// Walk graph for pedestrians (walkgraph.json): the middle of each footpath, links round the
// kerb corners at junctions, crossings over each arm of a junction, and separate footways.
//
// Crossing links carry the road (lane-graph edge id) and junction they cross, so the game can
// hold people at a red light, or until there is a gap in the traffic.

import type { XY } from "../geo.ts";
import { offsetPolyline, pointInRegion, polylineLength, type Region, slicePolyline } from "../geom/poly.ts";
import type { Terrain } from "../terrain.ts";
import { isSignalJunction } from "./markings.ts";
import { dirAt, isRaised, type RoadNetwork, setbacks } from "./network.ts";
import { FOOTPATH_HEIGHT_M } from "./surfaces.ts";

export const WalkKind = { footpath: 0, corner: 1, crossing: 2, footway: 3, roadside: 4 } as const;

/** Streets without a footpath: people walk this far in from the edge of the asphalt. */
const ROADSIDE_IN_M = 0.35;
/** Fast roads nobody walks along the edge of (they cross them at junctions). */
const NO_ROADSIDE = new Set(["motorway", "trunk", "primary", "trunk_link", "primary_link", "motorway_link"]);

export interface WalkGraph {
  version: 1;
  /** Node positions [x, y, z] in game coordinates. */
  nodes: [number, number, number][];
  links: {
    a: number;
    b: number;
    kind: number;
    /** Points from a to b, [x, y, z]. */
    pts: [number, number, number][];
    /** Crossings: the lane-graph edge crossed, and the junction (lane-graph node id) it is at. */
    edge?: number;
    node?: number;
    signal?: boolean;
  }[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;
/** Corners further than this from the junction are joined straight (nearly parallel roads). */
const CORNER_MAX_M = 15;

export function buildWalkGraph(net: RoadNetwork, terrain: Terrain, carriageway: Region): WalkGraph {
  const g: WalkGraph = { version: 1, nodes: [], links: [] };
  const drivable = net.edges.filter((e) => e.p.drivable);
  const graphEdge = new Map(drivable.map((e, i) => [e.id, i]));
  const nodeAt = new Map<string, number>();
  const node = (key: string, p: XY, y: number) => {
    let i = nodeAt.get(key);
    if (i === undefined) {
      i = g.nodes.length;
      nodeAt.set(key, i);
      g.nodes.push([r2(p[0]), r2(y), r2(-p[1])]);
    }
    return i;
  };
  const parent = new Map<number, number>();
  const find = (i: number): number => {
    const p = parent.get(i);
    return p === undefined ? i : find(p);
  };
  const same = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent.set(rb, ra);
  };
  const walkY = (p: XY) => terrain.roadAt(p[0], p[1]) + FOOTPATH_HEIGHT_M;
  const to3 = (pts: XY[], y: (p: XY) => number): [number, number, number][] => pts.map((p) => [r2(p[0]), r2(y(p)), r2(-p[1])]);
  const link = (a: number, b: number, kind: number, pts: XY[], extra: Partial<WalkGraph["links"][number]> = {}, y = walkY) => {
    if (a === b || pts.length < 2 || polylineLength(pts) < 0.5) return;
    const p3 = to3(pts, y);
    // Ends at their nodes' heights (a corner may join a footpath to a roadside walk).
    p3[0][1] = g.nodes[a][1];
    p3[p3.length - 1][1] = g.nodes[b][1];
    g.links.push({ a, b, kind, pts: p3, ...extra });
  };

  // Footpaths: one line down the middle of each, between the junction areas.
  // ends.get(`${edge}:${side}`) = [start node, start point, end node, end point]
  const ends = new Map<string, { n0: number; p0: XY; n1: number; p1: XY }>();
  const ground = drivable.filter((e) => !isRaised(e));
  for (const e of ground) {
    const [sa, sb] = setbacks(net, e);
    const core = slicePolyline(e.pts, sa, e.length - sb);
    if (core.length < 2) continue;
    for (const side of [1, -1] as const) {
      const w = side === 1 ? e.p.footLeft : e.p.footRight;
      const kerb = w > 0;
      if (!kerb && NO_ROADSIDE.has(e.p.highway)) {
        // Nobody walks along it, but crossings still land here (on a median, say).
        const pts = offsetPolyline(core, side * (e.p.width / 2 + 0.3));
        const p0 = pts[0], p1 = pts[pts.length - 1];
        const y = (p: XY) => terrain.roadAt(p[0], p[1]);
        ends.set(`${e.id}:${side}`, { n0: node(`${e.id}:${side}:0`, p0, y(p0)), p0, n1: node(`${e.id}:${side}:1`, p1, y(p1)), p1 });
        continue;
      }
      let pts = offsetPolyline(core, side * (kerb ? e.p.width / 2 + w / 2 : e.p.width / 2 - ROADSIDE_IN_M));
      // At an oblique junction a footpath off to the side reaches the other road before the
      // centreline does: pull its ends back off the asphalt.
      if (kerb) pts = offRoad(pts, carriageway);
      if (pts.length < 2) continue;
      const y = kerb ? walkY : (p: XY) => terrain.roadAt(p[0], p[1]);
      const p0 = pts[0], p1 = pts[pts.length - 1];
      const n0 = node(`${e.id}:${side}:0`, p0, y(p0));
      const n1 = node(`${e.id}:${side}:1`, p1, y(p1));
      ends.set(`${e.id}:${side}`, { n0, p0, n1, p1 });
      link(n0, n1, kerb ? WalkKind.footpath : WalkKind.roadside, pts, {}, y);
    }
  }

  // Junctions: round each corner, and across each arm.
  for (const [nodeId, n] of net.nodes) {
    const arms = [...new Set(n.edges)]
      .map((i) => net.edges[i])
      .filter((e) => e.p.drivable && !isRaised(e) && e.from !== e.to)
      .map((e) => {
        const u = dirAt(e, nodeId, false); // pointing away from the junction
        const out = e.from === nodeId;
        // The footpaths on the left and right of the arm, looking out of the junction.
        const end = (side: 1 | -1) => {
          const f = ends.get(`${e.id}:${out ? side : -side}`);
          return f && (out ? { n: f.n0, p: f.p0 } : { n: f.n1, p: f.p1 });
        };
        return { e, u, angle: Math.atan2(u[1], u[0]), left: end(1), right: end(-1) };
      })
      .sort((x, y) => x.angle - y.angle);
    if (arms.length < 2) continue;
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i], b = arms[(i + 1) % arms.length];
      // Corner between a's left footpath and b's right one (b is next anticlockwise).
      if (!a.left || !b.right) continue;
      // Footpaths that simply carry on (a road split into two edges): one node.
      if (Math.hypot(a.left.p[0] - b.right.p[0], a.left.p[1] - b.right.p[1]) < 0.5) same(a.left.n, b.right.n);
      else link(a.left.n, b.right.n, WalkKind.corner, cornerPath(a.left.p, a.u, b.right.p, b.u, n.p, carriageway));
    }
    if (arms.length < 3) continue;
    const signal = isSignalJunction(net, nodeId);
    for (const a of arms) {
      if (!a.left || !a.right) continue;
      const edge = graphEdge.get(a.e.id)!;
      link(a.right.n, a.left.n, WalkKind.crossing, [a.right.p, a.left.p], { edge, node: nodeId, ...(signal ? { signal } : {}) }, (p) => terrain.roadAt(p[0], p[1]));
    }
  }

  // Separate footways and paths, joined where they share OSM nodes.
  for (const e of net.edges) {
    if (e.p.drivable || isRaised(e) || e.p.highway === "steps") continue;
    const a = node(`osm:${e.from}`, e.pts[0], terrain.groundAt(...e.pts[0]));
    const b = node(`osm:${e.to}`, e.pts[e.pts.length - 1], terrain.groundAt(...e.pts[e.pts.length - 1]));
    link(a, b, WalkKind.footway, e.pts, {}, (p) => terrain.groundAt(p[0], p[1]) + 0.05);
  }
  for (const l of g.links) [l.a, l.b] = [find(l.a), find(l.b)];
  g.links = g.links.filter((l) => l.a !== l.b || l.kind !== WalkKind.corner);
  return g;
}

/** The polyline with each end pulled back (up to 15 m) until it is off the carriageway. */
function offRoad(pts: XY[], carriageway: Region): XY[] {
  const len = polylineLength(pts);
  let s0 = 0, s1 = len;
  const at = (s: number) => slicePolyline(pts, s, s + 0.01)[0];
  while (s0 < Math.min(15, len / 2) && pointInRegion(at(s0), carriageway)) s0 += 0.5;
  while (len - s1 < Math.min(15, len / 2) && pointInRegion(at(s1 - 0.01), carriageway)) s1 -= 0.5;
  return s0 === 0 && s1 === len ? pts : slicePolyline(pts, s0, s1);
}

/**
 * From one footpath's end round the corner to the next: via the point where the two footpath
 * lines meet, nudged back out of the road if the kerb's rounded corner reaches it.
 */
function cornerPath(pa: XY, ua: XY, pb: XY, ub: XY, junction: XY, carriageway: Region): XY[] {
  const den = ua[0] * ub[1] - ua[1] * ub[0];
  if (Math.abs(den) < 0.2) return [pa, pb]; // nearly straight on
  const t = ((pb[0] - pa[0]) * ub[1] - (pb[1] - pa[1]) * ub[0]) / den;
  const p: XY = [pa[0] + ua[0] * t, pa[1] + ua[1] * t];
  if (Math.hypot(p[0] - junction[0], p[1] - junction[1]) > CORNER_MAX_M) return [pa, pb];
  const bis = [ua[0] + ub[0], ua[1] + ub[1]];
  const l = Math.hypot(bis[0], bis[1]) || 1;
  for (let k = 0; k < 16 && pointInRegion(p, carriageway); k++) {
    p[0] += (bis[0] / l) * 0.25;
    p[1] += (bis[1] / l) * 0.25;
  }
  return [pa, p, pb];
}

