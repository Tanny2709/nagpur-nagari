// GPS routing on the citygen road graph: A* from the road nearest the player to the road
// nearest the waypoint. Driving keeps to the lanes' directions (one-way streets) and prefers
// faster roads; on foot any street goes either way and only distance counts.

import type { RoadGraph } from "../world/trafficSim";

export type XZ = [number, number];
export type TravelMode = "drive" | "walk";

export interface Turn {
  /** Distance along the route (m) of the junction. */
  at: number;
  dir: "left" | "right" | "uturn";
}

export interface Route {
  points: XZ[];
  /** Distance along the route at each point (m). */
  along: number[];
  length: number;
  turns: Turn[];
}

interface Edge {
  from: number;
  to: number;
  pts: XZ[];
  cum: number[];
  length: number;
  fwd: boolean;
  bwd: boolean;
  speed: number;
  highway?: string;
}

/** Cell size (m) of the grid used to find the road nearest a point. */
const CELL = 60;
/** Turns sharper than this (radians) at a junction are announced. */
const TURN_MIN = 0.5;

export class Router {
  private edges: Edge[] = [];
  private nodeIndex = new Map<number, number>();
  private nodeXZ: XZ[] = [];
  /** Outgoing (edge, forwards?) per node index. */
  private out: { edge: number; fwd: boolean }[][] = [];
  private grid = new Map<string, number[]>();
  private maxSpeed = 1;

  constructor(g: RoadGraph) {
    for (const n of g.nodes) {
      this.nodeIndex.set(n.id, this.nodeXZ.length);
      this.nodeXZ.push([n.x, n.z]);
      this.out.push([]);
    }
    const dirs = new Map<number, { fwd: boolean; bwd: boolean }>();
    for (const l of g.lanes) {
      const d = dirs.get(l.edge) ?? { fwd: false, bwd: false };
      if (l.dir === 1) d.fwd = true;
      else d.bwd = true;
      dirs.set(l.edge, d);
    }
    g.edges.forEach((e, k) => {
      const raw = e as RoadGraph["edges"][number] & { from?: number; to?: number };
      const pts = e.pts.map((p) => [p[0], p[2]] as XZ);
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const d = dirs.get(e.id) ?? { fwd: true, bwd: true };
      const from = this.nodeIndex.get(raw.from ?? -1) ?? this.nearestNode(pts[0]);
      const to = this.nodeIndex.get(raw.to ?? -1) ?? this.nearestNode(pts[pts.length - 1]);
      const speed = (e.speedKmh || 30) / 3.6;
      this.maxSpeed = Math.max(this.maxSpeed, speed);
      this.edges.push({ from, to, pts, cum, length: cum[cum.length - 1], fwd: d.fwd, bwd: d.bwd, speed, highway: e.highway });
      this.out[from].push({ edge: k, fwd: true });
      this.out[to].push({ edge: k, fwd: false });
      for (let i = 1; i < pts.length; i++) this.addToGrid(k, pts[i - 1], pts[i]);
    });
  }

  private nearestNode(p: XZ) {
    let best = 0;
    let bd = Infinity;
    this.nodeXZ.forEach((n, i) => {
      const d = Math.hypot(n[0] - p[0], n[1] - p[1]);
      if (d < bd) [bd, best] = [d, i];
    });
    return best;
  }

  private addToGrid(edge: number, a: XZ, b: XZ) {
    const [x0, x1] = [Math.floor(Math.min(a[0], b[0]) / CELL), Math.floor(Math.max(a[0], b[0]) / CELL)];
    const [z0, z1] = [Math.floor(Math.min(a[1], b[1]) / CELL), Math.floor(Math.max(a[1], b[1]) / CELL)];
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) {
        const key = `${i},${j}`;
        const list = this.grid.get(key);
        if (!list) this.grid.set(key, [edge]);
        else if (list[list.length - 1] !== edge) list.push(edge);
      }
  }

  /** The point on a road nearest (x, z), searching out to `maxM`. */
  nearest(x: number, z: number, maxM = 400, accept?: (highway: string | undefined) => boolean): { edge: number; s: number; point: XZ; dist: number } | undefined {
    let best: { edge: number; s: number; point: XZ; dist: number } | undefined;
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(z / CELL);
    for (let r = 0; r * CELL <= maxM + CELL; r++) {
      for (let i = ci - r; i <= ci + r; i++)
        for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
          for (const k of this.grid.get(`${i},${j}`) ?? []) {
            const e = this.edges[k];
            if (accept && !accept(e.highway)) continue;
            for (let n = 1; n < e.pts.length; n++) {
              const [ax, az] = e.pts[n - 1];
              const [bx, bz] = e.pts[n];
              const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
              const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2));
              const px = ax + (bx - ax) * t;
              const pz = az + (bz - az) * t;
              const d = Math.hypot(x - px, z - pz);
              if (!best || d < best.dist) best = { edge: k, s: e.cum[n - 1] + t * Math.sqrt(len2), point: [px, pz], dist: d };
            }
          }
        }
      // Anything in a further ring is at least r * CELL away.
      if (best && best.dist <= r * CELL) break;
    }
    return best && best.dist <= maxM ? best : undefined;
  }

  /** A random point on the roads (challenges.ts's fallback when there's no place to go). */
  somewhere(rand: () => number): XZ | undefined {
    if (!this.edges.length) return undefined;
    const e = this.edges[Math.floor(rand() * this.edges.length)];
    return e.pts[Math.floor(e.pts.length / 2)];
  }

  /** Direction of the road (radians, game heading: 0 is +z) at distance s along an edge. */
  headingAt(edge: number, s: number) {
    const e = this.edges[edge];
    let i = 1;
    while (i < e.cum.length - 1 && e.cum[i] < s) i++;
    return Math.atan2(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]);
  }

  /** The way from `a` to `b`, or undefined if either is far from any road or b can't be reached. */
  route(a: XZ, b: XZ, mode: TravelMode = "drive"): Route | undefined {
    const start = this.nearest(a[0], a[1]);
    const end = this.nearest(b[0], b[1]);
    if (!start || !end) return undefined;
    const walk = mode === "walk";
    const cost = (e: Edge, metres: number) => (walk ? metres : metres / e.speed);
    const can = (e: Edge, fwd: boolean) => walk || (fwd ? e.fwd : e.bwd);
    const se = this.edges[start.edge];
    const ee = this.edges[end.edge];

    // Both on the same road, and it may be driven that way: straight there.
    if (start.edge === end.edge && can(se, end.s >= start.s)) return this.build([{ edge: start.edge, fwd: end.s >= start.s, s0: start.s, s1: end.s }], start.point, end.point);

    // A* over nodes. The start reaches its edge's ends; the goal is reached from its edge's ends.
    const n = this.nodeXZ.length;
    const g = new Float64Array(n).fill(Infinity);
    const prev: ({ node: number; edge: number; fwd: boolean } | undefined)[] = new Array(n);
    const h = (i: number) => {
      const d = Math.hypot(this.nodeXZ[i][0] - b[0], this.nodeXZ[i][1] - b[1]);
      return walk ? d : d / this.maxSpeed;
    };
    const heap = new Heap();
    const seed = (node: number, c: number) => {
      if (c < g[node]) {
        g[node] = c;
        prev[node] = undefined;
        heap.push(node, c + h(node));
      }
    };
    if (can(se, true)) seed(se.to, cost(se, se.length - start.s));
    if (can(se, false)) seed(se.from, cost(se, start.s));
    // Entering the goal edge: from its `from` end going forwards, or its `to` end backwards.
    const finish = (node: number) => {
      let best = Infinity;
      if (node === ee.from && can(ee, true)) best = Math.min(best, cost(ee, end.s));
      if (node === ee.to && can(ee, false)) best = Math.min(best, cost(ee, ee.length - end.s));
      return best;
    };
    let goal = { node: -1, cost: Infinity };
    const done = new Uint8Array(n);
    while (heap.size) {
      const [u, f] = heap.pop();
      if (done[u]) continue;
      if (f >= goal.cost) break;
      done[u] = 1;
      const fin = g[u] + finish(u);
      if (fin < goal.cost) goal = { node: u, cost: fin };
      for (const { edge, fwd } of this.out[u]) {
        const e = this.edges[edge];
        if (!can(e, fwd)) continue;
        const v = fwd ? e.to : e.from;
        const c = g[u] + cost(e, e.length);
        if (c < g[v]) {
          g[v] = c;
          prev[v] = { node: u, edge, fwd };
          heap.push(v, c + h(v));
        }
      }
    }
    if (goal.node < 0) return undefined;

    // Walk back from the goal node to a start seed.
    const legs: { edge: number; fwd: boolean; s0: number; s1: number }[] = [];
    for (let v = goal.node, p = prev[v]; p; v = p.node, p = prev[v]) {
      const e = this.edges[p.edge];
      legs.unshift({ edge: p.edge, fwd: p.fwd, s0: p.fwd ? 0 : e.length, s1: p.fwd ? e.length : 0 });
    }
    const first = legs.length ? (legs[0].fwd ? this.edges[legs[0].edge].from : this.edges[legs[0].edge].to) : goal.node;
    legs.unshift(first === se.to && can(se, true) ? { edge: start.edge, fwd: true, s0: start.s, s1: se.length } : { edge: start.edge, fwd: false, s0: start.s, s1: 0 });
    legs.push(goal.node === ee.from && can(ee, true) ? { edge: end.edge, fwd: true, s0: 0, s1: end.s } : { edge: end.edge, fwd: false, s0: ee.length, s1: end.s });
    return this.build(legs, start.point, end.point);
  }

  private build(legs: { edge: number; fwd: boolean; s0: number; s1: number }[], a: XZ, b: XZ): Route {
    const points: XZ[] = [a];
    const junctions: number[] = [];
    for (const leg of legs) {
      if (Math.abs(leg.s1 - leg.s0) < 0.01) continue;
      if (points.length > 1) junctions.push(points.length - 1);
      const e = this.edges[leg.edge];
      const lo = Math.min(leg.s0, leg.s1);
      const hi = Math.max(leg.s0, leg.s1);
      const mid = e.pts.filter((_, i) => e.cum[i] > lo && e.cum[i] < hi);
      const piece = [pointAt(e, lo), ...mid, pointAt(e, hi)];
      if (!leg.fwd) piece.reverse();
      for (const p of piece) {
        const last = points[points.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.05) points.push(p);
      }
    }
    const last = points[points.length - 1];
    if (Math.hypot(b[0] - last[0], b[1] - last[1]) > 0.05) points.push(b);
    const along = [0];
    for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const turns: Turn[] = [];
    for (const j of junctions) {
      if (j <= 0 || j >= points.length - 1) continue;
      const before = pointBack(points, along, j, 12);
      const after = pointAhead(points, along, j, 12);
      const dir = turnDir(before, points[j], after);
      if (dir) turns.push({ at: along[j], dir });
    }
    return { points, along, length: along[along.length - 1], turns };
  }
}

function pointAt(e: Edge, s: number): XZ {
  let i = 1;
  while (i < e.cum.length - 1 && e.cum[i] < s) i++;
  const t = (s - e.cum[i - 1]) / (e.cum[i] - e.cum[i - 1] || 1);
  return [e.pts[i - 1][0] + (e.pts[i][0] - e.pts[i - 1][0]) * t, e.pts[i - 1][1] + (e.pts[i][1] - e.pts[i - 1][1]) * t];
}

function pointBack(points: XZ[], along: number[], j: number, d: number): XZ {
  let i = j;
  while (i > 0 && along[j] - along[i] < d) i--;
  return points[i];
}

function pointAhead(points: XZ[], along: number[], j: number, d: number): XZ {
  let i = j;
  while (i < points.length - 1 && along[i] - along[j] < d) i++;
  return points[i];
}

/**
 * Which way the route turns at `at`, coming from `a` and going on to `b`, or undefined if it
 * carries on about straight. Game x is east and z south, so seen from above (north up) a left
 * turn is anticlockwise.
 */
export function turnDir(a: XZ, at: XZ, b: XZ): Turn["dir"] | undefined {
  const ux = at[0] - a[0],
    uz = at[1] - a[1];
  const vx = b[0] - at[0],
    vz = b[1] - at[1];
  const angle = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
  if (Math.abs(angle) < TURN_MIN) return undefined;
  if (Math.abs(angle) > 2.6) return "uturn";
  return angle < 0 ? "left" : "right";
}

/** Where the player is along a route: progress, distance off it, and the next turn. */
export function progress(r: Route, x: number, z: number, hint = 0) {
  let best = { along: 0, off: Infinity, seg: 0 };
  // Search near the last known segment first; the whole route if that's no good.
  const scan = (from: number, to: number) => {
    for (let i = Math.max(1, from); i < Math.min(r.points.length, to); i++) {
      const [ax, az] = r.points[i - 1];
      const [bx, bz] = r.points[i];
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2));
      const d = Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t));
      if (d < best.off) best = { along: r.along[i - 1] + t * Math.sqrt(len2), off: d, seg: i };
    }
  };
  scan(hint - 5, hint + 40);
  if (best.off > 30) scan(1, r.points.length);
  const next = r.turns.find((t) => t.at > best.along + 2);
  return { along: best.along, remaining: r.length - best.along, off: best.off, seg: best.seg, next: next && { dir: next.dir, in: next.at - best.along } };
}

/** A binary min-heap of (node, priority). */
class Heap {
  private items: number[] = [];
  private prio: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, p: number) {
    const { items, prio } = this;
    let i = items.length;
    items.push(item);
    prio.push(p);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (prio[parent] <= p) break;
      items[i] = items[parent];
      prio[i] = prio[parent];
      i = parent;
    }
    items[i] = item;
    prio[i] = p;
  }
  pop(): [number, number] {
    const { items, prio } = this;
    const top: [number, number] = [items[0], prio[0]];
    const item = items.pop()!;
    const p = prio.pop()!;
    if (items.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= items.length) break;
        const c = l + 1 < items.length && prio[l + 1] < prio[l] ? l + 1 : l;
        if (prio[c] >= p) break;
        items[i] = items[c];
        prio[i] = prio[c];
        i = c;
      }
      items[i] = item;
      prio[i] = p;
    }
    return top;
  }
}
