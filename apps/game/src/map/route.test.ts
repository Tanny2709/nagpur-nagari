import { describe, expect, it } from "vitest";
import type { RoadGraph } from "../world/trafficSim";
import { progress, Router, turnDir } from "./route";

/** A 3 × 3 grid of junctions 100 m apart (ids 0..8, x east, z south), all two-way. */
function grid(oneWay: [number, number][] = []): RoadGraph {
  const nodes = [...Array(9).keys()].map((id) => ({ id, x: (id % 3) * 100, y: 0, z: Math.floor(id / 3) * 100, signal: false }));
  const edges: RoadGraph["edges"] = [];
  const lanes: RoadGraph["lanes"] = [];
  const link = (a: number, b: number) => {
    const id = edges.length;
    const [na, nb] = [nodes[a], nodes[b]];
    edges.push({
      id,
      from: a,
      to: b,
      pts: [
        [na.x, 0, na.z],
        [nb.x, 0, nb.z],
      ],
      speedKmh: 30,
    } as RoadGraph["edges"][number]);
    lanes.push({ id: lanes.length, edge: id, dir: 1, index: 0, offset: 1.75, from: a, to: b });
    if (!oneWay.some(([p, q]) => p === a && q === b)) lanes.push({ id: lanes.length, edge: id, dir: -1, index: 0, offset: -1.75, from: b, to: a });
  };
  for (let i = 0; i < 9; i++) {
    if (i % 3 < 2) link(i, i + 1);
    if (i < 6) link(i, i + 3);
  }
  return { version: 1, nodes, edges, lanes, connections: [], exits: [], signals: [] };
}

describe("GPS routes", () => {
  it("finds the shortest way along the streets, from and to points off them", () => {
    const r = new Router(grid()).route([5, 3], [195, 205])!;
    expect(r.points[0]).toEqual([5, 0]);
    expect(r.points.at(-1)).toEqual([195, 200]); // 5 m from the south street, 7 from the east one
    expect(r.length).toBeCloseTo(190 + 200, 3);
  });

  it("keeps to one-way streets when driving, and ignores them on foot", () => {
    // 0 → 1 is one-way eastwards: going west along it means going round the block.
    const g = grid([[0, 1]]);
    const drive = new Router(g).route([90, 0], [10, 0], "drive")!;
    const walk = new Router(g).route([90, 0], [10, 0], "walk")!;
    expect(walk.length).toBeCloseTo(80, 3);
    expect(drive.length).toBeGreaterThan(300);
  });

  it("announces the turns at junctions, and says which way", () => {
    // From the middle of the top street east then south: a right turn (x east, z south).
    const r = new Router(grid()).route([50, 0], [200, 50], "walk")!;
    expect(r.turns).toEqual([{ at: 150, dir: "right" }]);
    expect(turnDir([0, 0], [100, 0], [100, -100])).toBe("left");
    expect(turnDir([0, 0], [100, 0], [200, 5])).toBeUndefined();
  });

  it("tracks progress: distance left, how far off the route, and the next turn", () => {
    const r = new Router(grid()).route([50, 0], [200, 50], "walk")!;
    const p = progress(r, 100, 4);
    expect(p.remaining).toBeCloseTo(150, 3);
    expect(p.off).toBeCloseTo(4, 3);
    expect(p.next).toEqual({ dir: "right", in: 100 });
  });
});
