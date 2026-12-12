import { beforeEach, describe, expect, it } from "vitest";
import type { RoadGraph } from "../world/trafficSim";
import { buildCityMap } from "../map/cityMap";
import { FpsGovernor, pickQuality } from "../autoQuality";
import { newGame, parseSave, parseSettings } from "../save";
import { useGame } from "../store";
import { makeSpots } from "./activities";
import { markdownRow, summarize } from "./bench";
import { foodEaten, photoTaken, reward, setupChallenge, stepChallenge, type Run } from "./challenges";
import { BALLS, ballAt, delivery, PITCH_M, play, runsFor } from "./cricket";
import { kiteOffset, MAX_LINE, newKite, segDist, stepKite, stepPech } from "./kite";
import { mulberry32 } from "./math";
import { bump, coins, earn, has, record, spend, stat, unlock } from "./progress";
import { ITEMS, owns } from "./shop";

/** An n × n grid of two-way residential streets `gap` m apart, from (0, 0) east (+x) and south (+z). */
function grid(n: number, gap: number): RoadGraph {
  const nodes = [...Array(n * n).keys()].map((id) => ({ id, x: (id % n) * gap, y: 0, z: Math.floor(id / n) * gap, signal: false }));
  const edges: RoadGraph["edges"] = [];
  const lanes: RoadGraph["lanes"] = [];
  const link = (a: number, b: number) => {
    const id = edges.length;
    edges.push({
      id,
      from: a,
      to: b,
      highway: "residential",
      pts: [
        [nodes[a].x, 0, nodes[a].z],
        [nodes[b].x, 0, nodes[b].z],
      ],
      speedKmh: 30,
    } as RoadGraph["edges"][number]);
    lanes.push({ id: lanes.length, edge: id, dir: 1, index: 0, offset: 1.75, from: a, to: b });
    lanes.push({ id: lanes.length, edge: id, dir: -1, index: 0, offset: -1.75, from: b, to: a });
  };
  for (let i = 0; i < n * n; i++) {
    if (i % n < n - 1) link(i, i + 1);
    if (i < n * (n - 1)) link(i, i + n);
  }
  return { version: 1, nodes, edges, lanes, connections: [], exits: [], signals: [] };
}

const square = (x: number, z: number, s: number) => [x, z, x + s, z, x + s, z + s, x, z + s];

describe("gully cricket", () => {
  const rand = mulberry32(1);
  it("bowls from the far end, pitches the ball, and reaches the batter on time", () => {
    const d = delivery(rand);
    expect(ballAt(d, 0)).toMatchObject({ along: PITCH_M, y: 2 });
    const tb = (PITCH_M - d.length) / d.speed;
    expect(ballAt(d, tb).y).toBeLessThan(0.05); // the bounce
    expect(ballAt(d, d.time).along).toBeCloseTo(0, 5);
  });

  it("bowls you out if you leave a straight one, and lets a wide one go", () => {
    const straight = { speed: 15, length: 4, line: 0, time: PITCH_M / 15 };
    expect(ballAt(straight, straight.time).y).toBeLessThan(0.75);
    expect(play(straight, undefined, 0, false, rand)).toMatchObject({ kind: "out", how: "bowled" });
    expect(play({ ...straight, line: 0.3 }, undefined, 0, false, rand).kind).toBe("dot");
    expect(play(straight, straight.time + 0.3, 0, false, rand).kind).toBe("out"); // far too late
  });

  it("scores from a well-timed shot, more for a better one", () => {
    const d = { speed: 15, length: 4, line: 0.15, time: PITCH_M / 15 };
    const good = play(d, d.time, 0.5, false, rand);
    const edgy = play(d, d.time + 0.1, 0.5, false, rand);
    expect(good.kind).toBe("runs");
    if (good.kind === "runs" && edgy.kind === "runs") expect(good.distance).toBeGreaterThan(edgy.distance);
    expect([runsFor(5), runsFor(12), runsFor(25), runsFor(40)]).toEqual([0, 1, 2, 4]);
    expect(BALLS).toBe(12);
  });

  it("a well-timed lofted drive clears the field for six", () => {
    // Straight (aim 0, perfect timing) carries about 64 m, well past the fielder 14 m out.
    const d = { speed: 15, length: 4, line: 0.15, time: PITCH_M / 15 };
    const o = play(d, d.time, 0, true, () => 0.9);
    expect(o).toMatchObject({ kind: "runs", runs: 6 });
    // Mistimed and lofted to the leg side (aim 0.8): drops near the fielder at 0.75 rad, 20 m.
    const half = play(d, d.time + 0.1, 0.8 + 0.4 / 0.95, true, () => 0.9);
    expect(half.kind === "out" || half.kind === "runs").toBe(true);
  });
});

describe("kite flying", () => {
  it("climbs when pulled, pays out line when let go, and sinks at the edge of the wind", () => {
    const k = newKite();
    const el = k.el;
    for (let i = 0; i < 60; i++) stepKite(k, true, 0, 1 / 30);
    expect(k.el).toBeGreaterThan(el);
    const line = k.line;
    for (let i = 0; i < 60; i++) stepKite(k, false, 0, 1 / 30);
    expect(k.line).toBeGreaterThan(line);
    const edge = { az: 1.1, el: 0.2, line: 50 };
    let up = true;
    for (let i = 0; i < 300 && up; i++) up = stepKite(edge, false, 1, 1 / 30);
    expect(up).toBe(false);
    expect(kiteOffset({ az: 0, el: Math.PI / 2, line: 40 }).y).toBeCloseTo(40, 5);
  });

  it("cuts a weak rival's line by pulling, and loses to a strong one by not", () => {
    const rand = mulberry32(3);
    let res: string | undefined;
    const weak = { balance: 0, strength: 0 };
    for (let i = 0; i < 600 && !res; i++) res = stepPech(weak, true, MAX_LINE, 1 / 30, rand);
    expect(res).toBe("cut");
    res = undefined;
    const strong = { balance: 0, strength: 1 };
    for (let i = 0; i < 600 && !res; i++) res = stepPech(strong, false, 30, 1 / 30, rand);
    expect(res).toBe("lost");
    expect(segDist([0, 1, 0], [-1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 6);
    expect(segDist([3, 0, 0], [-1, 0, 0], [1, 0, 0])).toBeCloseTo(2, 6);
  });
});

describe("places to play", () => {
  it("puts kites in parks and cricket on a side street near them, never under the Metro", () => {
    const map = buildCityMap(grid(8, 100), { version: 1, water: [], park: [square(220, 220, 160)], labels: [{ name: "Test Garden", kind: "park", x: 300, z: 300 }] }, undefined);
    const spots = makeSpots(map);
    const kite = spots.find((s) => s.kind === "kite" && s.name === "Test Garden")!;
    expect(kite).toMatchObject({ x: 300, z: 300 });
    const cricket = spots.find((s) => s.name === "near Test Garden")!;
    expect(Math.hypot(cricket.x - 300, cricket.z - 300)).toBeLessThan(110);
    expect(spots.some((s) => s.name === "near Zero Mile")).toBe(true);

    const metro = buildCityMap(grid(8, 100), { version: 1, water: [], park: [square(220, 220, 160)], labels: [] }, {
      lines: [{ colour: "#f60", tracks: [[300, 0, 0, 300, 0, 700]] }],
      stations: [],
    } as never);
    for (const s of makeSpots(metro)) expect(Math.abs(s.x - 300)).toBeGreaterThanOrEqual(30);
  });
});

describe("challenges", () => {
  const map = buildCityMap(
    grid(25, 100),
    {
      version: 1,
      water: [square(1900, 1900, 200)],
      park: [],
      labels: [
        { name: "Far Lake", kind: "water", x: 2000, z: 2000 },
        { name: "Near Park", kind: "park", x: 600, z: 500 },
      ],
    },
    undefined,
  );
  const rand = () => 0.5;
  const run = (r: Run | string) => {
    if (typeof r === "string") throw new Error(r);
    return r;
  };

  it("races to a place far enough away, with a par time and a limit", () => {
    const r = run(setupChallenge("trial", map, 10, 0, rand));
    expect(r.targets[0].name).toBe("Far Lake");
    expect(r.par).toBeGreaterThan(300); // about 4 km at 9 m/s
    expect(r.limit).toBeGreaterThan(r.par!);
    expect(stepChallenge(r, 10, 0, 100)).toEqual([]);
    expect(stepChallenge(r, 2000, 2010, 1)).toEqual([{ kind: "reached", index: 0 }, { kind: "won" }]);
    expect(reward(r).coins).toBe(60); // 101 s: under par
    const late = run(setupChallenge("trial", map, 10, 0, rand));
    expect(stepChallenge(late, 10, 0, late.limit! + 1)).toEqual([{ kind: "failed", why: "Out of time" }]);
  });

  it("lays six checkpoints along the road, to be ridden through in order", () => {
    const r = run(setupChallenge("checkpoints", map, 0, 0, rand));
    expect(r.targets).toHaveLength(6);
    const last = r.targets[5];
    expect(stepChallenge(r, last.x, last.z, 1)).toEqual([]); // not the next one yet
    for (const t of r.targets.slice(0, 5)) stepChallenge(r, t.x, t.z, 1);
    expect(stepChallenge(r, last.x, last.z, 1).at(-1)).toEqual({ kind: "won" });
  });

  it("times the chai only from the pickup", () => {
    const r = run(setupChallenge("chai", map, 0, 0, rand, { x: 100, z: 0 }));
    stepChallenge(r, 0, 0, 500);
    expect(r.state).toBe("running");
    expect(r.t).toBe(0);
    stepChallenge(r, 100, 2, 1);
    stepChallenge(r, 0, 0, 5);
    expect(r.t).toBe(5);
    expect(typeof setupChallenge("chai", map, 0, 0, rand)).toBe("string"); // no cart
  });

  it("ticks sights off with photos taken near them, and the food trail with three different foods", () => {
    const r = run(setupChallenge("sights", map, 0, 0, rand));
    expect(r.targets.map((t) => t.name)).toContain("Zero Mile");
    expect(photoTaken(r, 5000, 5000)).toEqual([]);
    for (const t of r.targets) photoTaken(r, t.x, t.z);
    expect(r.state).toBe("won");

    const f = run(setupChallenge("food", map, 0, 0, rand));
    foodEaten(f, "chai");
    foodEaten(f, "chai");
    foodEaten(f, "samosa");
    expect(f.state).toBe("running");
    expect(foodEaten(f, "santra")).toEqual([{ kind: "won" }]);
    expect(reward(f).coins).toBe(30);
  });
});

describe("auto quality", () => {
  it("picks Low for weak GPUs and small phones, High for strong laptops", () => {
    expect(pickQuality({ touch: true, gpu: "mali-g52 mc2", memoryGB: 4, cores: 8 })).toBe("low");
    expect(pickQuality({ touch: true, gpu: "adreno (tm) 618", memoryGB: 2, cores: 8 })).toBe("low");
    expect(pickQuality({ touch: true, gpu: "adreno (tm) 642l", memoryGB: 8, cores: 8 })).toBe("medium");
    expect(pickQuality({ touch: false, gpu: "angle (apple, angle metal renderer: apple m2, unspecified version)" })).toBe("high");
    expect(pickQuality({ touch: false, gpu: "angle (intel, intel(r) uhd graphics 620 direct3d11)", memoryGB: 8 })).toBe("medium");
    expect(pickQuality({ touch: false, gpu: "google swiftshader" })).toBe("low");
  });

  it("steps down a level after seconds of low fps, then lets it settle", () => {
    const g = new FpsGovernor();
    const feed = (fps: number, q: "low" | "medium" | "high", n: number) => {
      for (let i = 0; i < n; i++) {
        const r = g.sample(fps, q);
        if (r) return r;
      }
    };
    expect(feed(55, "high", 60)).toBeUndefined();
    expect(feed(18, "high", 30)).toBe("medium");
    expect(feed(18, "medium", 10)).toBeUndefined(); // settling
    expect(feed(18, "medium", 30)).toBe("low");
    expect(feed(10, "low", 60)).toBeUndefined();
  });
});

describe("benchmark numbers", () => {
  it("sums frame times into fps, lows and hitches", () => {
    const frames = [...Array(98).fill(16), 60, 100];
    const s = summarize(frames);
    expect(s.frames).toBe(100);
    expect(s.medianFps).toBeCloseTo(62.5, 1);
    expect(s.low1Fps).toBeCloseTo(16.7, 1); // the 99th percentile frame is 60 ms
    expect(s.over50).toBe(2);
    expect(summarize([]).frames).toBe(0);
    const row = markdownRow(
      { date: "x", device: { ua: "", gpu: "gpu", screen: "", touch: false }, quality: "medium", area: "m1", loadS: 4.2, stops: [], overall: { ...s, calls: 250, triangles: 380_000 } },
      "Laptop",
    );
    expect(row).toContain("| Laptop | gpu | medium |");
    expect(row).toContain("380k");
  });
});

describe("coins, unlocks and the save", () => {
  beforeEach(() => useGame.setState({ game: newGame(0), saves: undefined }));

  it("earns, spends only what there is, unlocks once, keeps the best score", () => {
    expect(coins()).toBe(50);
    earn(20);
    expect(spend(100)).toBe(false);
    expect(spend(70)).toBe(true);
    expect(coins()).toBe(0);
    unlock("x");
    unlock("x");
    expect(useGame.getState().game!.unlocks).toEqual(["x"]);
    expect(has("x")).toBe(true);
    expect(record("cricket", 12)).toBe(true);
    expect(record("cricket", 8)).toBe(false);
    expect(record("trial:a", 90, "lower")).toBe(true);
    expect(record("trial:a", 95, "lower")).toBe(false);
    bump("ate:chai");
    bump("ate:chai");
    expect([stat("cricket"), stat("trial:a"), stat("ate:chai")]).toEqual([12, 90, 2]);
  });

  it("reads M8 saves and older ones, and settings with and without Auto", () => {
    const old = { ...newGame(0) } as Record<string, unknown>;
    delete old.stats;
    delete old.equipped;
    expect(parseSave(old)).toMatchObject({ stats: {}, equipped: {} });
    expect(parseSave({ ...newGame(0), stats: { a: 1, b: "x" }, equipped: { shirt: "#fff", n: 3 } })).toMatchObject({ stats: { a: 1 }, equipped: { shirt: "#fff" } });
    expect(parseSettings({ quality: "low", sound: true })).toMatchObject({ quality: "low", auto: false }); // chosen before M8
    expect(parseSettings({ quality: "low", sound: true, auto: true }).auto).toBe(true);
    expect(parseSettings(undefined).auto).toBe(true);
  });

  it("sells shirts and paint, and keeps the earned ones for those who earned them", () => {
    const jersey = ITEMS.find((i) => i.id === "shirt-jersey")!;
    const white = ITEMS.find((i) => i.id === "shirt-white")!;
    expect(owns(jersey, [])).toBe(false);
    expect(owns(jersey, ["gully-legend"])).toBe(true);
    expect(owns(white, [])).toBe(false);
    expect(owns(white, ["shirt-white"])).toBe(true);
    expect(owns(ITEMS[0], [])).toBe(true);
  });
});

describe("the edge of the city", () => {
  it("knows how far the edge is and holds the player inside it", async () => {
    const { edgeDistance, keepInside, EDGE_MARGIN_M } = await import("../world/tiles");
    const b = { minX: -100, maxX: 100, minZ: -50, maxZ: 50 };
    expect(edgeDistance(0, 0, b)).toBe(50);
    expect(edgeDistance(0, 60, b)).toBe(-10);
    expect(edgeDistance(0, 0, undefined)).toBe(Infinity);
    expect(keepInside(0, 0, b)).toBeUndefined();
    expect(keepInside(0, 45, b)).toEqual({ x: 0, z: 50 - EDGE_MARGIN_M });
    expect(keepInside(-200, -200, b)).toEqual({ x: -100 + EDGE_MARGIN_M, z: -50 + EDGE_MARGIN_M });
  });
});
