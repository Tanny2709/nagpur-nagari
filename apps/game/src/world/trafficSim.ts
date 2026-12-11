// Placeholder traffic for the M1 performance test: vehicles drive the citygen lane graph
// (roadgraph.json), keep left, take a random connection at each junction and wait at red
// signals. No car-following or overtaking yet: that is the traffic AI in M3.

import { mulberry32 } from "../game/math";

export interface RoadGraph {
  version: 1;
  nodes: { id: number; x: number; y: number; z: number; signal: boolean }[];
  edges: { id: number; pts: [number, number, number][]; speedKmh: number }[];
  lanes: { id: number; edge: number; dir: 1 | -1; index: number; offset: number; from: number; to: number }[];
  connections: { from: number; to: number; turn: "straight" | "left" | "right" | "uturn" }[];
  exits: number[];
  signals: { node: number; cycleS: number; allRedS: number; phases: { lanes: number[]; greenS: number; amberS: number }[] }[];
}

type P3 = [number, number, number];

/**
 * A lane's path in game coordinates: the edge centreline shifted sideways by the lane offset
 * (+ = left of the edge's from->to direction), reversed for lanes running the other way.
 */
export function lanePath(edgePts: P3[], offset: number, dir: 1 | -1): P3[] {
  const out = edgePts.map((p, i): P3 => {
    const a = edgePts[Math.max(0, i - 1)];
    const b = edgePts[Math.min(edgePts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    // Game axes: x east, z = -north. Left of travel (dx, dz) is (dz, -dx).
    return [p[0] + (dz / l) * offset, p[1], p[2] - (dx / l) * offset];
  });
  return dir === 1 ? out : out.reverse();
}

/** True when the signal lets this lane go at time t (seconds). Lanes not in any phase always go. */
export function isGreen(sig: RoadGraph["signals"][number], lane: number, t: number): boolean {
  let s = t % sig.cycleS;
  for (const ph of sig.phases) {
    const span = ph.greenS + ph.amberS + sig.allRedS;
    if (s < span) return ph.lanes.includes(lane) ? s < ph.greenS : !sig.phases.some((p) => p.lanes.includes(lane));
    s -= span;
  }
  return !sig.phases.some((p) => p.lanes.includes(lane));
}

interface Vehicle {
  lane: number;
  path: P3[];
  seg: number;
  along: number;
  speed: number;
}

export class TrafficSim {
  readonly vehicles: Vehicle[] = [];
  private paths: P3[][];
  private next = new Map<number, number[]>();
  private signalAt = new Map<number, RoadGraph["signals"][number]>();
  private rand: () => number;
  time = 0;

  constructor(
    private g: RoadGraph,
    count: number,
    seed = 1,
  ) {
    this.rand = mulberry32(seed);
    this.paths = g.lanes.map((l) => lanePath(g.edges[l.edge].pts, l.offset, l.dir));
    for (const c of g.connections) {
      const list = this.next.get(c.from) ?? [];
      list.push(c.to);
      this.next.set(c.from, list);
    }
    for (const s of g.signals) this.signalAt.set(s.node, s);
    for (let i = 0; i < count; i++) this.vehicles.push(this.spawn());
  }

  private spawn(): Vehicle {
    const lane = Math.floor(this.rand() * this.g.lanes.length);
    const path = this.paths[lane];
    return { lane, path, seg: Math.floor(this.rand() * (path.length - 1)), along: 0, speed: this.speedOf(lane) };
  }

  private speedOf(lane: number) {
    return (this.g.edges[this.g.lanes[lane].edge].speedKmh / 3.6) * (0.7 + 0.3 * this.rand());
  }

  step(dt: number) {
    this.time += dt;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      let move = v.speed * dt;
      while (move > 0) {
        const a = v.path[v.seg];
        const b = v.path[v.seg + 1];
        const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (v.along + move < len) {
          v.along += move;
          break;
        }
        move -= len - v.along;
        v.along = 0;
        v.seg++;
        if (v.seg < v.path.length - 1) continue;
        // End of the lane: wait at a red light, otherwise pick where to go.
        const lane = this.g.lanes[v.lane];
        const sig = this.signalAt.get(lane.to);
        if (sig && !isGreen(sig, v.lane, this.time)) {
          v.seg = v.path.length - 2;
          v.along = len;
          break;
        }
        const options = this.next.get(v.lane);
        if (!options?.length) {
          // A one-way road leaving the map (graph.exits): respawn somewhere else.
          this.vehicles[i] = this.spawn();
          break;
        }
        const to = options[Math.floor(this.rand() * options.length)];
        // Cross the junction in a straight line from here to the next lane's start.
        v.path = [b, ...this.paths[to]];
        v.lane = to;
        v.seg = 0;
        v.speed = this.speedOf(to);
      }
    }
  }

  /** Writes position (x, y, z) and heading (radians about +y, 0 = facing -z) for vehicle i. */
  pose(i: number, out: { x: number; y: number; z: number; heading: number }) {
    const v = this.vehicles[i];
    const a = v.path[v.seg];
    const b = v.path[Math.min(v.seg + 1, v.path.length - 1)];
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const t = Math.min(1, v.along / len);
    out.x = a[0] + (b[0] - a[0]) * t;
    out.y = a[1] + (b[1] - a[1]) * t;
    out.z = a[2] + (b[2] - a[2]) * t;
    out.heading = Math.atan2(-(b[0] - a[0]), -(b[2] - a[2]));
  }
}
