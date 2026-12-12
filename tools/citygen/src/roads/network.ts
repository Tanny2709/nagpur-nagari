// OSM ways -> a road network: edges split at junctions, with cross-sections and elevation.

import type { OverpassResult } from "../fetch.ts";
import type { Projection, XY } from "../geo.ts";
import { polylineLength } from "../geom/poly.ts";
import { onewayOf, type RoadParams, roadParams } from "./params.ts";

/** Height of one OSM layer above the ground (flyover deck), metres. */
export const LAYER_HEIGHT_M = 7;
/** Steepest ramp grade we build. */
export const MAX_GRADE = 0.05;

export interface RoadNode {
  id: number; // OSM node id
  p: XY;
  edges: number[];
  signal: boolean;
  crossing: boolean;
}

export interface RoadEdge {
  id: number;
  wayId: number;
  /** OSM node ids along the edge; first and last are graph nodes. */
  nodeIds: number[];
  pts: XY[];
  length: number;
  from: number;
  to: number;
  p: RoadParams;
  /** Height above the smoothed ground at each point (flyovers and their ramps). */
  lift: number[];
}

export interface RoadNetwork {
  nodes: Map<number, RoadNode>;
  edges: RoadEdge[];
  /** All OSM node positions (for overlay checks). */
  osmPos: Map<number, XY>;
  /** OSM nodes tagged as traffic signals / pedestrian crossings (on junctions or along roads). */
  signalNodes: Set<number>;
  crossingNodes: Set<number>;
}

export function buildNetwork(osm: OverpassResult, proj: Projection): RoadNetwork {
  const osmPos = new Map<number, XY>();
  const nodeTags = new Map<number, Record<string, string>>();
  for (const e of osm.elements) {
    if (e.type === "node" && e.lat !== undefined && e.lon !== undefined) {
      osmPos.set(e.id, proj.toLocal(e.lat, e.lon));
      if (e.tags) nodeTags.set(e.id, e.tags);
    }
  }

  // Roads we build, with reversed one-ways flipped so node order is the travel direction.
  const ways: { id: number; nodes: number[]; p: RoadParams }[] = [];
  for (const e of osm.elements) {
    if (e.type !== "way" || !e.tags?.highway || !e.nodes) continue;
    const p = roadParams(e.tags);
    if (!p) continue;
    const nodes = onewayOf(e.tags) === -1 ? [...e.nodes].reverse() : e.nodes;
    if (nodes.every((n) => osmPos.has(n)) && nodes.length >= 2) ways.push({ id: e.id, nodes, p });
  }

  // A node is a graph node where ways meet (used twice or more) or where a way ends.
  const uses = new Map<number, number>();
  for (const w of ways) for (const n of w.nodes) uses.set(n, (uses.get(n) ?? 0) + 1);

  const nodes = new Map<number, RoadNode>();
  const edges: RoadEdge[] = [];
  const graphNode = (id: number) => {
    let n = nodes.get(id);
    if (!n) {
      const t = nodeTags.get(id) ?? {};
      n = {
        id,
        p: osmPos.get(id)!,
        edges: [],
        signal: t.highway === "traffic_signals" || t.crossing === "traffic_signals",
        crossing: t.highway === "crossing",
      };
      nodes.set(id, n);
    }
    return n;
  };

  for (const w of ways) {
    let start = 0;
    for (let i = 1; i < w.nodes.length; i++) {
      const last = i === w.nodes.length - 1;
      if (!last && (uses.get(w.nodes[i]) ?? 0) < 2) continue;
      const ids = w.nodes.slice(start, i + 1);
      // Drop zero-length steps (duplicate nodes).
      const pts: XY[] = [];
      const kept: number[] = [];
      for (const id of ids) {
        const p = osmPos.get(id)!;
        const prev = pts.at(-1);
        if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.01) continue;
        pts.push(p);
        kept.push(id);
      }
      if (pts.length >= 2) {
        const e: RoadEdge = {
          id: edges.length,
          wayId: w.id,
          nodeIds: kept,
          pts,
          length: polylineLength(pts),
          from: kept[0],
          to: kept.at(-1)!,
          p: w.p,
          lift: pts.map(() => 0),
        };
        edges.push(e);
        graphNode(e.from).edges.push(e.id);
        graphNode(e.to).edges.push(e.id);
      }
      start = i;
    }
  }

  const signalNodes = new Set<number>();
  const crossingNodes = new Set<number>();
  for (const [id, t] of nodeTags) {
    if (t.highway === "traffic_signals" || t.crossing === "traffic_signals") signalNodes.add(id);
    if (t.highway === "crossing") crossingNodes.add(id);
  }
  const net = { nodes, edges, osmPos, signalNodes, crossingNodes };
  assignLift(net);
  return net;
}

/** Arc length at each point of an edge. */
export function cumulative(pts: readonly XY[]): number[] {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return s;
}

/** Other end of an edge. */
export const otherEnd = (e: RoadEdge, node: number) => (e.from === node ? e.to : e.from);

/**
 * Flyover heights. Bridge edges sit at layer x 7 m. Where a bridge meets ground roads,
 * the ramp runs down the most collinear continuation at no more than 5% grade
 * (OSM usually tags only the part on pillars as the bridge).
 */
function assignLift(net: RoadNetwork) {
  const { edges, nodes } = net;
  const nodeLift = new Map<number, number>();

  for (const e of edges) {
    if (e.p.layer <= 0) continue;
    const h = e.p.layer * LAYER_HEIGHT_M;
    e.lift = e.pts.map(() => h);
    for (const n of [e.from, e.to]) nodeLift.set(n, Math.max(nodeLift.get(n) ?? 0, h));
  }

  // Walk down from each raised node along ground edges until the ramp reaches the ground.
  const rampLen = (h: number) => h / MAX_GRADE;
  for (const [startNode, h] of nodeLift) {
    const start = nodes.get(startNode)!;
    // Leave the deck along the ground edge most in line with the bridge.
    const bridgeEdges = start.edges.map((i) => edges[i]).filter((e) => e.p.layer > 0);
    const groundEdges = start.edges.map((i) => edges[i]).filter((e) => e.p.layer <= 0 && e.p.drivable);
    if (!bridgeEdges.length || !groundEdges.length) continue;
    const inDir = dirAt(bridgeEdges[0], startNode, true);
    let best = groundEdges[0];
    let bestDot = -2;
    for (const g of groundEdges) {
      const d = dirAt(g, startNode, false);
      const dot = inDir[0] * d[0] + inDir[1] * d[1];
      if (dot > bestDot) [best, bestDot] = [g, dot];
    }

    let remaining = rampLen(h);
    let at = startNode;
    let edge: RoadEdge | undefined = best;
    const seen = new Set<number>();
    while (edge && remaining > 0 && !seen.has(edge.id)) {
      seen.add(edge.id);
      const s = cumulative(edge.pts);
      const forward = edge.from === at;
      const done = rampLen(h) - remaining; // distance already ramped
      for (let i = 0; i < edge.pts.length; i++) {
        const along = forward ? s[i] : edge.length - s[i];
        const lift = Math.max(0, h - (done + along) * MAX_GRADE);
        edge.lift[i] = Math.max(edge.lift[i], lift);
      }
      remaining -= edge.length;
      const travel = dirAt(edge, otherEnd(edge, at), true); // the way we're heading as we reach the far node
      at = otherEnd(edge, at);
      // Keep ramping down to the ground: through a simple join, or straight on through a junction
      // (the most in-line road), so the deck never ends abruptly in mid-air at a junction.
      const next: RoadEdge[] = nodes.get(at)!.edges.map((i) => edges[i]).filter((x) => x.id !== edge!.id && x.p.layer <= 0 && x.p.drivable);
      if (next.length === 1) edge = next[0];
      else if (next.length > 1) {
        let bestNext: RoadEdge | undefined;
        let bestDot = 0.35; // only carry on if a road continues roughly straight ahead
        for (const c of next) {
          const d = dirAt(c, at, false);
          const dot = travel[0] * d[0] + travel[1] * d[1];
          if (dot > bestDot) [bestDot, bestNext] = [dot, c];
        }
        edge = bestNext;
      } else edge = undefined;
    }
  }
}

/** Unit direction of travel along an edge, at a node: leaving it, or (arriving) towards it. */
export function dirAt(e: RoadEdge, node: number, arriving: boolean): XY {
  const atStart = e.from === node;
  const [a, b] = atStart ? [e.pts[0], e.pts[1]] : [e.pts.at(-1)!, e.pts.at(-2)!];
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  return arriving ? [-dx, -dy] : [dx, dy];
}

/** True if an edge is raised anywhere (built as a deck, not part of the ground surface). */
export const isRaised = (e: RoadEdge) => e.lift.some((l) => l > 0.3);

/**
 * How far from each end the junction area reaches along this edge: road markings,
 * medians and lane centrelines stop here.
 */
export function setbacks(net: RoadNetwork, e: RoadEdge): [number, number] {
  const at = (node: number) => {
    const n = net.nodes.get(node)!;
    const others = n.edges.map((i) => net.edges[i]).filter((o) => o.id !== e.id && o.p.drivable === e.p.drivable);
    if (others.length <= 1) return 0; // a simple join, not a junction
    const me = dirAt(e, node, false);
    let s = 0;
    for (const o of others) {
      const od = dirAt(o, node, false);
      const sin = Math.abs(me[0] * od[1] - me[1] * od[0]);
      s = Math.max(s, o.p.width / 2 / Math.max(sin, 0.4) + 2);
    }
    return Math.min(s, 40, e.length / 2);
  };
  return [at(e.from), at(e.to)];
}
