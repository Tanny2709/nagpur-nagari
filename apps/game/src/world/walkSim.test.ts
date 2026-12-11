import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RoadGraph } from "./trafficSim";
import { type TrafficView, type WalkGraph, WalkKind, WalkSim, PEOPLE_DRAW_M } from "./walkSim";

// A footpath (0 -> 1), a crossing over road edge 0 at junction 7 (1 -> 2), and a footpath on
// the far side (2 -> 3).
const graph = (signal: boolean): WalkGraph => ({
  version: 1,
  nodes: [[0, 0, 0], [20, 0, 0], [20, 0, -10], [40, 0, -10]],
  links: [
    { a: 0, b: 1, kind: WalkKind.footpath, pts: [[0, 0, 0], [20, 0, 0]] },
    { a: 1, b: 2, kind: WalkKind.crossing, pts: [[20, 0, 0], [20, 0, -10]], edge: 0, node: 7, ...(signal ? { signal } : {}) },
    { a: 2, b: 3, kind: WalkKind.footpath, pts: [[20, 0, -10], [40, 0, -10]] },
  ],
});
// One signal at node 7: lane 0 (road edge 0, into node 7) green for 30 s, then 30 s for lane 1.
const road: RoadGraph = {
  version: 1,
  nodes: [{ id: 7, x: 20, y: 0, z: -5, signal: true }],
  edges: [{ id: 0, pts: [[0, 0, -5], [20, 0, -5]], speedKmh: 30 }],
  lanes: [
    { id: 0, edge: 0, dir: 1, index: 0, offset: 0, from: 6, to: 7 },
    { id: 1, edge: 0, dir: -1, index: 0, offset: 0, from: 7, to: 6 },
  ],
  connections: [],
  exits: [],
  signals: [{ node: 7, cycleS: 64, allRedS: 1, phases: [{ lanes: [0], greenS: 28, amberS: 3 }, { lanes: [1], greenS: 28, amberS: 3 }] }],
};

/** One walker heading for the crossing from the start of the first footpath. */
function walkerAtKerb(signal: boolean) {
  const sim = new WalkSim(graph(signal), road, 1, 3);
  Object.assign(sim.walkers[0], { link: 0, dir: 1, s: 19.5, speed: 1.2, pending: undefined });
  return sim;
}

describe("WalkSim", () => {
  it("waits at a signalled crossing while the road has green, and crosses on red", () => {
    const sim = walkerAtKerb(true);
    const traffic: TrafficView = { time: 0, movingNear: () => false };
    for (let k = 0; k < 20 * 20; k++) {
      traffic.time += 0.05;
      sim.step(0.05, undefined, traffic);
    }
    // Lane 0 is green for the first 28 s: still on the near footpath, waiting.
    expect(sim.walkers[0].link).toBe(0);
    expect(sim.walkers[0].moving).toBe(false);
    for (let k = 0; k < 20 * 20; k++) {
      traffic.time += 0.05;
      sim.step(0.05, undefined, traffic);
    }
    expect(sim.walkers[0].link).not.toBe(0);
  });

  it("takes a gap in the traffic where there is no signal", () => {
    const sim = walkerAtKerb(false);
    let busy = true;
    const traffic: TrafficView = { time: 0, movingNear: () => busy };
    for (let k = 0; k < 40; k++) sim.step(0.05, undefined, traffic);
    expect(sim.walkers[0].link).toBe(0);
    busy = false;
    for (let k = 0; k < 40; k++) sim.step(0.05, undefined, traffic);
    expect(sim.walkers[0].link).toBe(1);
  });

  it("steps out anyway after a while, as people do", () => {
    const sim = walkerAtKerb(false);
    const traffic: TrafficView = { time: 0, movingNear: () => true };
    for (let k = 0; k < 20 * 20; k++) sim.step(0.05, undefined, traffic);
    expect(sim.walkers[0].link).not.toBe(0);
  });

  it("stops short of the player and steps round them", () => {
    const sim = walkerAtKerb(false);
    const obs = { x: 0, z: 0, fx: 1, fz: 0, player: { x: 8, z: 0.1 } };
    sim.step(0.05, obs); // the first step places everyone round the observer
    Object.assign(sim.walkers[0], { link: 0, dir: 1, s: 2, lateral: 0, dodge: 0, pending: undefined });
    const p = { x: 0, y: 0, z: 0, heading: 0 };
    let closest = Number.POSITIVE_INFINITY;
    for (let k = 0; k < 20 * 12 && sim.walkers[0].link === 0; k++) {
      sim.step(0.05, obs);
      sim.pose(0, p);
      closest = Math.min(closest, Math.hypot(p.x - 8, p.z - 0.1));
    }
    expect(closest).toBeGreaterThan(0.45); // never walked into them
    expect(sim.walkers[0].link !== 0 || sim.walkers[0].s > 9).toBe(true); // and got past
  });

  it("reports people on crossings for the traffic to brake for", () => {
    const sim = walkerAtKerb(false);
    Object.assign(sim.walkers[0], { link: 1, dir: 1, s: 5 });
    const out: number[] = [];
    sim.crossingNow(out);
    expect(out.length).toBe(2);
    expect(out[0]).toBeCloseTo(20, 0);
    expect(out[1]).toBeCloseTo(-5, 0);
  });

  it("keeps walkers on the real M1 walk graph for 2 minutes", () => {
    const g = JSON.parse(readFileSync(new URL("../../public/city/m1/walkgraph.json", import.meta.url), "utf8")) as WalkGraph;
    const road = JSON.parse(readFileSync(new URL("../../public/city/m1/roadgraph.json", import.meta.url), "utf8")) as RoadGraph;
    const sim = new WalkSim(g, road, 200, 5);
    // Crossings at signalled junctions are tied to their lights, except over one-way roads
    // leaving the junction (nothing there waits at the light).
    const signalled = g.links.filter((l) => l.signal);
    const oneWayOut = signalled.filter((l) => !road.lanes.some((ln) => ln.edge === l.edge && ln.to === l.node)).length;
    expect(signalled.length).toBeGreaterThan(20);
    expect((sim as unknown as { redFor: Map<number, unknown> }).redFor.size).toBe(signalled.length - oneWayOut);
    const obs = { x: 0, z: 0, fx: 0, fz: -1 };
    const p = { x: 0, y: 0, z: 0, heading: 0 };
    for (let k = 0; k < 120 * 20; k++) sim.step(0.05, obs);
    let near = 0;
    for (let i = 0; i < sim.walkers.length; i++) {
      sim.pose(i, p);
      expect(Number.isFinite(p.x + p.y + p.z + p.heading)).toBe(true);
      if (Math.hypot(p.x, p.z) < 250) near++;
    }
    // Recycling keeps the people round the observer.
    expect(near).toBeGreaterThan(150);
  });

  it("never brings anyone in where the camera can see them", () => {
    const g = JSON.parse(readFileSync(new URL("../../public/city/m1/walkgraph.json", import.meta.url), "utf8")) as WalkGraph;
    const road = JSON.parse(readFileSync(new URL("../../public/city/m1/roadgraph.json", import.meta.url), "utf8")) as RoadGraph;
    const sim = new WalkSim(g, road, 200, 6);
    // The camera walks south down the middle of the area, looking where it goes.
    const obs = { x: 0, z: -400, fx: 0, fz: 1 };
    sim.step(0.05, obs); // the first step places everyone round the observer (before the game shows)
    const p = { x: 0, y: 0, z: 0, heading: 0 };
    let fresh = 0, shown = 0;
    for (let k = 0; k < 90 * 20; k++) {
      obs.z += 1.5 * 0.05;
      const before = [...sim.walkers];
      sim.step(0.05, obs);
      for (let i = 0; i < sim.walkers.length; i++) {
        if (sim.walkers[i] === before[i]) continue;
        fresh++;
        sim.pose(i, p);
        const dx = p.x - obs.x, dz = p.z - obs.z, d = Math.hypot(dx, dz);
        const ahead = (dx * obs.fx + dz * obs.fz) / d;
        // In front (within 100 degrees of the view direction) only past the draw distance.
        if (ahead > -0.2 && d < PEOPLE_DRAW_M) shown++;
      }
    }
    expect(fresh).toBeGreaterThan(20);
    expect(shown).toBe(0);
    let drawn = 0;
    for (let i = 0; i < sim.walkers.length; i++) {
      sim.pose(i, p);
      if (Math.hypot(p.x - obs.x, p.z - obs.z) < PEOPLE_DRAW_M) drawn++;
    }
    expect(drawn).toBeGreaterThan(80); // and the streets round the player stay busy
  });
});
