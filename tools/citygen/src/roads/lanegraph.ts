// Lane graph for traffic AI, the minimap and GPS routing (roadgraph.json).
// Left-hand traffic: lane 0 is the kerb lane, on the left of the direction of travel.
// Left turns come from the kerb lane, right turns from the inner lane, U-turns only at dead ends.

import type { Terrain } from "../terrain.ts";
import { laneOffset, isSignalJunction } from "./markings.ts";
import { dirAt, type RoadEdge, type RoadNetwork } from "./network.ts";

export type Turn = "straight" | "left" | "right" | "uturn";

export interface LaneGraph {
  version: 1;
  /** Game axes: x east, y up, z = -north, metres from the origin. */
  units: "m";
  trafficSide: "left";
  nodes: { id: number; x: number; y: number; z: number; signal: boolean }[];
  edges: {
    id: number;
    way: number;
    name?: string;
    highway: string;
    from: number;
    to: number;
    /** Centreline [x, y, z] in game coordinates, including flyover height. */
    pts: [number, number, number][];
    length: number;
    width: number;
    median: number;
    laneWidth: number;
    lanesFwd: number;
    lanesBwd: number;
    speedKmh: number;
    layer: number;
  }[];
  lanes: {
    id: number;
    edge: number;
    /** 1: travels from edge.from to edge.to; -1: the other way. */
    dir: 1 | -1;
    /** 0 = kerb lane. */
    index: number;
    /** Sideways offset from the centreline; + = left of the edge's from->to direction. */
    offset: number;
    from: number;
    to: number;
  }[];
  connections: { from: number; to: number; turn: Turn }[];
  /** Lanes that end with nowhere to go: one-way roads leaving the mapped area. Traffic despawns here. */
  exits: number[];
  signals: { node: number; cycleS: number; allRedS: number; phases: { lanes: number[]; greenS: number; amberS: number }[] }[];
}

const STRAIGHT_DEG = 35;
const GREEN_S = 30; // TODO-VERIFY: real signal timings at Nagpur Squares
const AMBER_S = 3;
const ALL_RED_S = 2;

export function buildLaneGraph(net: RoadNetwork, terrain: Terrain): LaneGraph {
  const drivable = net.edges.filter((e) => e.p.drivable);
  const edgeIndex = new Map<number, number>(); // network edge id -> graph edge id
  const g: LaneGraph = { version: 1, units: "m", trafficSide: "left", nodes: [], edges: [], lanes: [], connections: [], exits: [], signals: [] };

  const usedNodes = new Set<number>();
  for (const e of drivable) {
    edgeIndex.set(e.id, g.edges.length);
    g.edges.push({
      id: g.edges.length,
      way: e.wayId,
      ...(e.p.name ? { name: e.p.name } : {}),
      highway: e.p.highway,
      from: e.from,
      to: e.to,
      pts: e.pts.map((p, i) => [r2(p[0]), r2(terrain.roadAt(p[0], p[1]) + e.lift[i]), r2(-p[1])]),
      length: r2(e.length),
      width: r2(e.p.width),
      median: e.p.median,
      laneWidth: r2(e.p.laneWidth),
      lanesFwd: e.p.lanesFwd,
      lanesBwd: e.p.lanesBwd,
      speedKmh: e.p.speedKmh,
      layer: e.p.layer,
    });
    usedNodes.add(e.from).add(e.to);
  }
  for (const id of usedNodes) {
    const n = net.nodes.get(id)!;
    g.nodes.push({ id, x: r2(n.p[0]), y: r2(terrain.roadAt(n.p[0], n.p[1])), z: r2(-n.p[1]), signal: isSignalJunction(net, id) });
  }

  // Lanes.
  const lanesOf = new Map<string, number[]>(); // `${edge}:${dir}` -> lane ids, kerb first
  for (const e of drivable) {
    for (const dir of [1, -1] as const) {
      const n = dir === 1 ? e.p.lanesFwd : e.p.lanesBwd;
      const ids: number[] = [];
      for (let k = 0; k < n; k++) {
        ids.push(g.lanes.length);
        g.lanes.push({
          id: g.lanes.length,
          edge: edgeIndex.get(e.id)!,
          dir,
          index: k,
          offset: r2(laneOffset(e, dir, k)),
          from: dir === 1 ? e.from : e.to,
          to: dir === 1 ? e.to : e.from,
        });
      }
      lanesOf.set(`${e.id}:${dir}`, ids);
    }
  }

  // Connections at each node.
  for (const id of usedNodes) {
    const node = net.nodes.get(id)!;
    // A loop (a way that returns to its start, e.g. a service road round a building) is listed
    // twice on its node; it arrives and leaves in both directions.
    const here = [...new Set(node.edges)].map((i) => net.edges[i]).filter((e) => e.p.drivable);
    const arriving: { e: RoadEdge; lanes: number[] }[] = [];
    const leaving: { e: RoadEdge; lanes: number[] }[] = [];
    for (const e of here) {
      if (e.to === id) arriving.push({ e, lanes: lanesOf.get(`${e.id}:1`)! });
      if (e.from === id) arriving.push({ e, lanes: lanesOf.get(`${e.id}:-1`)! });
      if (e.from === id) leaving.push({ e, lanes: lanesOf.get(`${e.id}:1`)! });
      if (e.to === id) leaving.push({ e, lanes: lanesOf.get(`${e.id}:-1`)! });
    }

    for (const a of arriving) {
      if (!a.lanes.length) continue;
      const made = new Set<number>();
      const link = (from: number, to: number, turn: Turn) => {
        g.connections.push({ from, to, turn });
        made.add(from);
      };
      const inDir = dirAt(a.e, id, true);
      const others = leaving.filter((l) => l.e.id !== a.e.id && l.lanes.length);

      if (!others.length) {
        // Dead end: turn around if the road is two-way.
        const back = leaving.find((l) => l.e.id === a.e.id);
        if (back?.lanes.length) for (const from of a.lanes) link(from, back.lanes[0], "uturn");
        else g.exits.push(...a.lanes);
        continue;
      }

      for (const l of others) {
        const outDir = dirAt(l.e, id, false);
        const cross = inDir[0] * outDir[1] - inDir[1] * outDir[0];
        const dot = inDir[0] * outDir[0] + inDir[1] * outDir[1];
        const deg = (Math.atan2(cross, dot) * 180) / Math.PI; // + = left (counter-clockwise)
        const simpleJoin = others.length === 1;
        const n = a.lanes.length;
        const m = l.lanes.length;
        if (simpleJoin || Math.abs(deg) <= STRAIGHT_DEG) {
          for (let k = 0; k < n; k++) link(a.lanes[k], l.lanes[Math.min(k, m - 1)], "straight");
          for (let k = n; k < m; k++) link(a.lanes[n - 1], l.lanes[k], "straight");
        } else if (deg > 0) link(a.lanes[0], l.lanes[0], "left");
        else link(a.lanes[n - 1], l.lanes[m - 1], "right");
      }

      // Every arriving lane must lead somewhere: route stragglers along the gentlest turn.
      for (const from of a.lanes) {
        if (made.has(from)) continue;
        let best = others[0];
        let bestDot = -2;
        for (const l of others) {
          const d = dirAt(l.e, id, false);
          const dot = inDir[0] * d[0] + inDir[1] * d[1];
          if (dot > bestDot) [best, bestDot] = [l, dot];
        }
        const k = Math.min(g.lanes[from].index, best.lanes.length - 1);
        g.connections.push({ from, to: best.lanes[k], turn: "straight" });
      }
    }

    // Signal phases: approaches grouped by road axis (opposite approaches go together).
    if (isSignalJunction(net, id)) {
      const approaches = arriving.filter((a) => a.lanes.length);
      const axes: { angle: number; lanes: number[] }[] = [];
      for (const a of approaches) {
        const d = dirAt(a.e, id, true);
        const ang = (Math.atan2(d[1], d[0]) + Math.PI) % Math.PI; // 0..π: same for opposite approaches
        const axis = axes.find((x) => angleDiff(x.angle, ang) < Math.PI / 4);
        if (axis) axis.lanes.push(...a.lanes);
        else axes.push({ angle: ang, lanes: [...a.lanes] });
      }
      const phases = axes.map((x) => ({ lanes: x.lanes, greenS: GREEN_S, amberS: AMBER_S }));
      g.signals.push({ node: id, allRedS: ALL_RED_S, phases, cycleS: phases.reduce((t, p) => t + p.greenS + p.amberS + ALL_RED_S, 0) });
    }
  }
  return g;
}

/** Smallest difference between two axis angles in [0, π). */
function angleDiff(a: number, b: number) {
  const d = Math.abs(a - b) % Math.PI;
  return Math.min(d, Math.PI - d);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export type { RoadEdge };
