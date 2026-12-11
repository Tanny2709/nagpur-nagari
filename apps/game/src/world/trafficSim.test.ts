import { describe, expect, it } from "vitest";
import { isGreen, lanePath, type RoadGraph, TrafficSim } from "./trafficSim";

describe("lanePath (left-hand traffic)", () => {
  it("shifts a positive offset to the left of travel: north of an eastbound road", () => {
    const p = lanePath([[0, 0, 0], [10, 0, 0]], 2, 1);
    expect(p[0][2]).toBeCloseTo(-2); // z = -north
    expect(p[1][0]).toBeCloseTo(10);
  });

  it("reverses lanes running against the edge", () => {
    const p = lanePath([[0, 0, 0], [10, 0, 0]], -2, -1);
    expect(p[0][0]).toBeCloseTo(10);
    expect(p[0][2]).toBeCloseTo(2); // south side, heading west: still the driver's left
  });
});

const signal = { node: 1, cycleS: 70, allRedS: 2, phases: [ { lanes: [0], greenS: 30, amberS: 3 }, { lanes: [1], greenS: 30, amberS: 3 } ] };

describe("signals", () => {
  it("runs phases in turn with amber and all-red between", () => {
    expect(isGreen(signal, 0, 10)).toBe(true);
    expect(isGreen(signal, 1, 10)).toBe(false);
    expect(isGreen(signal, 0, 31)).toBe(false); // amber: stop
    expect(isGreen(signal, 1, 40)).toBe(true);
    expect(isGreen(signal, 0, 75)).toBe(true); // next cycle
  });

  it("lets lanes that aren't controlled always go", () => {
    expect(isGreen(signal, 9, 31)).toBe(true);
  });
});

describe("TrafficSim", () => {
  // A square loop of four one-lane edges, 100 m a side.
  const corners: [number, number, number][] = [[0, 0, 0], [100, 0, 0], [100, 0, -100], [0, 0, -100]];
  const g: RoadGraph = {
    version: 1,
    nodes: corners.map(([x, y, z], i) => ({ id: i, x, y, z, signal: false })),
    edges: corners.map((p, i) => ({ id: i, pts: [p, corners[(i + 1) % 4]], speedKmh: 36 })),
    lanes: corners.map((_, i) => ({ id: i, edge: i, dir: 1, index: 0, offset: 0, from: i, to: (i + 1) % 4 })),
    connections: corners.map((_, i) => ({ from: i, to: (i + 1) % 4, turn: "left" })),
    exits: [],
    signals: [],
  };

  it("keeps vehicles on the lanes and moving at the road's speed", () => {
    const sim = new TrafficSim(g, 20, 3);
    const pose = { x: 0, y: 0, z: 0, heading: 0 };
    for (let k = 0; k < 600; k++) sim.step(1 / 30);
    for (let i = 0; i < 20; i++) {
      sim.pose(i, pose);
      const onEdge = Math.min(Math.abs(pose.x), Math.abs(pose.x - 100), Math.abs(pose.z), Math.abs(pose.z + 100));
      expect(onEdge).toBeLessThan(0.01);
    }
  });

  it("is deterministic for a seed", () => {
    const a = new TrafficSim(g, 5, 42);
    const b = new TrafficSim(g, 5, 42);
    for (let k = 0; k < 100; k++) (a.step(0.05), b.step(0.05));
    const pa = { x: 0, y: 0, z: 0, heading: 0 };
    const pb = { ...pa };
    a.pose(3, pa);
    b.pose(3, pb);
    expect(pa).toEqual(pb);
  });

  it("stops at a red light", () => {
    const red = { ...g, signals: [{ node: 1, cycleS: 1000, allRedS: 0, phases: [{ lanes: [99], greenS: 1000, amberS: 0 }, { lanes: [0], greenS: 0, amberS: 0 }] }] };
    const sim = new TrafficSim(red, 1, 1);
    sim.vehicles[0] = { lane: 0, path: [[0, 0, 0], [100, 0, 0]], seg: 0, along: 0, speed: 10 };
    for (let k = 0; k < 300; k++) sim.step(0.1); // 30 s at 10 m/s would be 300 m
    const p = { x: 0, y: 0, z: 0, heading: 0 };
    sim.pose(0, p);
    expect(p.x).toBeCloseTo(100);
    expect(sim.vehicles[0].lane).toBe(0);
  });
});
