import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isGreen, KINDS, lanePath, type RoadGraph, TrafficSim } from "./trafficSim";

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
  const loop = (extra: Partial<RoadGraph> = {}): RoadGraph => ({
    version: 1,
    nodes: corners.map(([x, y, z], i) => ({ id: i, x, y, z, signal: false })),
    edges: corners.map((p, i) => ({ id: i, pts: [p, corners[(i + 1) % 4]], speedKmh: 36, highway: "primary", laneWidth: 3.5 })),
    lanes: corners.map((_, i) => ({ id: i, edge: i, dir: 1, index: 0, offset: 0, from: i, to: (i + 1) % 4 })),
    connections: corners.map((_, i) => ({ from: i, to: (i + 1) % 4, turn: "left" })),
    exits: [],
    signals: [],
    ...extra,
  });
  const pose = () => ({ x: 0, y: 0, z: 0, heading: 0 });

  it("keeps vehicles within their lane", () => {
    const sim = new TrafficSim(loop(), 20, 3);
    for (let k = 0; k < 600; k++) sim.step(1 / 30);
    const p = pose();
    for (let i = 0; i < sim.vehicles.length; i++) {
      sim.pose(i, p);
      const fromEdge = Math.min(Math.abs(p.x), Math.abs(p.x - 100), Math.abs(p.z), Math.abs(p.z + 100));
      // Within the lane, or just over its line when a two-wheeler filters.
      expect(fromEdge).toBeLessThan(3.5 / 2 + 0.3);
    }
  });

  it("is deterministic for a seed", () => {
    const a = new TrafficSim(loop(), 5, 42);
    const b = new TrafficSim(loop(), 5, 42);
    for (let k = 0; k < 100; k++) (a.step(0.05), b.step(0.05));
    const [pa, pb] = [pose(), pose()];
    a.pose(3, pa);
    b.pose(3, pb);
    expect(pa).toEqual(pb);
  });

  it("never lets vehicles drive through one another", () => {
    const sim = new TrafficSim(loop(), 30, 5);
    for (let k = 0; k < 3000; k++) {
      sim.step(1 / 30);
      if (k % 30) continue;
      for (const a of sim.vehicles)
        for (const b of sim.vehicles) {
          if (a === b || a.lane !== b.lane) continue;
          const sideways = Math.abs(a.lateral - b.lateral) < (KINDS[a.kind].width + KINDS[b.kind].width) / 2;
          if (sideways) expect(Math.abs(a.s - b.s)).toBeGreaterThan((KINDS[a.kind].length + KINDS[b.kind].length) / 2 - 0.3);
        }
    }
  });

  it("stops at a red light, at the stop line", () => {
    const red = loop({ signals: [{ node: 1, cycleS: 1000, allRedS: 0, phases: [{ lanes: [99], greenS: 1000, amberS: 0 }, { lanes: [0], greenS: 0, amberS: 0 }] }] });
    const sim = new TrafficSim(red, 1, 1);
    const v = sim.vehicles[0];
    Object.assign(v, { kind: "car", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s: 5, seg: 0, speed: 10, desired: 10, lateral: 0, lateralGoal: 0 });
    for (let k = 0; k < 300; k++) sim.step(0.1);
    expect(v.lane).toBe(0);
    expect(v.speed).toBeLessThan(0.1);
    expect(v.s).toBeGreaterThan(90);
    expect(v.s).toBeLessThan(100);
  });

  it("brakes for the player standing in the lane", () => {
    const sim = new TrafficSim(loop(), 1, 1);
    const v = sim.vehicles[0];
    Object.assign(v, { kind: "car", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s: 5, seg: 0, speed: 10, desired: 10, lateral: 0, lateralGoal: 0 });
    const obs = { x: 60, z: 0, fx: 1, fz: 0, obstacle: { radius: 0.5 } };
    for (let k = 0; k < 200; k++) sim.step(0.05, obs);
    expect(v.speed).toBeLessThan(0.1);
    expect(v.s).toBeLessThan(60 - KINDS.car.length / 2 - 0.5);
  });

  it("brakes for someone on a crossing ahead", () => {
    const sim = new TrafficSim(loop(), 1, 1);
    const v = sim.vehicles[0];
    Object.assign(v, { kind: "car", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s: 5, seg: 0, speed: 10, desired: 10, lateral: 0, lateralGoal: 0 });
    const obs = { x: 0, z: 50, fx: 1, fz: 0, blockers: [60, 0.5] };
    for (let k = 0; k < 200; k++) sim.step(0.05, obs);
    expect(v.speed).toBeLessThan(0.1);
    expect(v.s).toBeLessThan(60 - KINDS.car.length / 2);
  });

  it("stops a bus at a bus stop, by the kerb, for a while, then moves on", () => {
    const sim = new TrafficSim(loop({ stops: [{ lane: 0, s: 60, kind: "bus" }] }), 1, 1);
    const v = sim.vehicles[0];
    Object.assign(v, { kind: "bus", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s: 5, seg: 0, speed: 8, desired: 10, lateral: 0, lateralGoal: 0 });
    (sim as unknown as { planStop: (v: unknown, start: number) => void }).planStop(v, 0);
    expect(v.stopAt).toBe(60);
    let stoppedFor = 0;
    let where = 0;
    let side = 0;
    for (let k = 0; k < 60 * 20; k++) {
      sim.step(0.05);
      if (v.lane === 0 && v.speed < 0.05) {
        stoppedFor += 0.05;
        where = v.s;
        side = v.lateral;
      }
    }
    expect(stoppedFor).toBeGreaterThan(14);
    expect(stoppedFor).toBeLessThan(30);
    expect(Math.abs(where - 60)).toBeLessThan(1.5);
    expect(side).toBeGreaterThan(0.2); // pulled over to the (left) kerb
    expect(v.lane).not.toBe(0); // and drove on
  });

  describe("honking", () => {
    const car = (s: number, speed: number) => ({ kind: "car", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s, seg: 0, speed, desired: 10, lateral: 0, lateralGoal: 0, stopAt: undefined, dwelling: false, honkIn: 0, stuck: 0, patience: 2 });
    const honksOver = (sim: TrafficSim, seconds: number, obs?: Parameters<TrafficSim["step"]>[1]) => {
      const heard: number[] = [];
      for (let k = 0; k < seconds * 20; k++) {
        sim.step(0.05, obs);
        heard.push(...sim.honks.map((h) => h.vehicle));
      }
      return heard;
    };

    it("honks at the player in the road", () => {
      const sim = new TrafficSim(loop(), 1, 1);
      Object.assign(sim.vehicles[0], car(5, 10));
      expect(honksOver(sim, 6, { x: 50, z: 0, fx: 1, fz: 0, obstacle: { radius: 0.5 } })).toContain(0);
    });

    it("waits quietly in a queue at a red light", () => {
      const signals = [{ node: 1, cycleS: 200, allRedS: 1, phases: [{ lanes: [3], greenS: 150, amberS: 3 }, { lanes: [0], greenS: 40, amberS: 3 }] }];
      const sim = new TrafficSim(loop({ signals }), 3, 1);
      sim.vehicles.forEach((v, i) => Object.assign(v, car(80 - i * 12, 6)));
      expect(honksOver(sim, 60)).toEqual([]);
      expect(sim.vehicles.every((v) => v.speed < 0.1)).toBe(true);
    });

    it("honks at a bus holding it up at a stop", () => {
      const sim = new TrafficSim(loop({ stops: [{ lane: 0, s: 60, kind: "bus" }] }), 2, 1);
      const [bus, behind] = sim.vehicles;
      Object.assign(bus, { ...car(40, 8), kind: "bus" });
      (sim as unknown as { planStop: (v: unknown, start: number) => void }).planStop(bus, 0);
      Object.assign(behind, car(20, 8));
      expect(honksOver(sim, 15)).toContain(1);
    });
  });

  it("lets a two-wheeler filter past a stopped car", () => {
    const sim = new TrafficSim(loop({ signals: [{ node: 1, cycleS: 1000, allRedS: 0, phases: [{ lanes: [99], greenS: 1000, amberS: 0 }, { lanes: [0], greenS: 0, amberS: 0 }] }] }), 2, 1);
    const [car, bike] = sim.vehicles;
    Object.assign(car, { kind: "car", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s: 60, seg: 0, speed: 0, desired: 10, lateral: 0, lateralGoal: 0 });
    Object.assign(bike, { kind: "bike", lane: 0, nextLane: 1, later: [], path: [[0, 0, 0], [100, 0, 0]], cum: [0, 100], s: 30, seg: 0, speed: 8, desired: 10, lateral: 0, lateralGoal: 0, blocked: 0 });
    for (let k = 0; k < 400; k++) sim.step(0.05);
    // The car waits at the red light; the bike has slipped past it to the stop line.
    expect(bike.s).toBeGreaterThan(car.s);
    expect(Math.abs(bike.lateral)).toBeGreaterThan(0.8);
  });

  it("mixes vehicle kinds roughly in their shares", () => {
    // A 4 km loop, with room for everyone.
    const big = loop();
    for (const n of big.nodes) (n.x *= 10), (n.z *= 10);
    for (const e of big.edges) e.pts = e.pts.map(([x, y, z]) => [x * 10, y, z * 10]);
    const sim = new TrafficSim(big, 150, 9);
    expect(sim.vehicles.length).toBeGreaterThan(145);
    const bikes = sim.vehicles.filter((v) => v.kind === "bike").length / sim.vehicles.length;
    expect(bikes).toBeGreaterThan(0.35);
    expect(bikes).toBeLessThan(0.7);
    expect(new Set(sim.vehicles.map((v) => v.kind)).size).toBeGreaterThanOrEqual(5);
  });
});

describe("TrafficSim on the real M1 road graph", () => {
  const g = JSON.parse(readFileSync(new URL("../../public/city/m1/roadgraph.json", import.meta.url), "utf8")) as RoadGraph;

  it("keeps 150 vehicles flowing for 3 minutes without driving through each other", () => {
    const sim = new TrafficSim(g, 150, 11);
    expect(sim.vehicles.length).toBe(150);
    const obs = { x: 0, z: 0, fx: 0, fz: -1 };
    let overlaps = 0;
    let speedSum = 0, samples = 0;
    for (let k = 0; k < 3600; k++) {
      sim.step(0.05, obs);
      if (k % 20) continue;
      for (const v of sim.vehicles) (speedSum += v.speed), samples++;
      const byLane = new Map<number, typeof sim.vehicles>();
      for (const v of sim.vehicles) byLane.set(v.lane, [...(byLane.get(v.lane) ?? []), v]);
      for (const list of byLane.values())
        for (const a of list)
          for (const b of list) {
            if (a === b || a.s > b.s) continue;
            const side = Math.abs(a.lateral - b.lateral) < (KINDS[a.kind].width + KINDS[b.kind].width) / 2;
            if (side && b.s - a.s < (KINDS[a.kind].length + KINDS[b.kind].length) / 2 - 0.3) overlaps++;
          }
    }
    expect(overlaps).toBe(0);
    // Signals and junctions slow things, but the city doesn't lock up: average above 10 km/h.
    expect(speedSum / samples).toBeGreaterThan(10 / 3.6);
    // Still everyone on the map, buses and tempos still on main roads mostly.
    expect(sim.vehicles.length).toBe(150);
  });
});
