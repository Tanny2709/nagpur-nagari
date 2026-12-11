import { describe, expect, it } from "vitest";
import { type CityTile, DROP_MARGIN_M, LOAD_MARGIN_M, plan, tileDistance } from "./World";

const SIZE = 250;
// A 40 × 40 grid of tiles: 10 km square round the origin.
const tiles: CityTile[] = [];
for (let j = -20; j < 20; j++) for (let i = -20; i < 20; i++) tiles.push({ id: `${i}_${j}`, i, j, url: "", bytes: 0, triangles: 0 });

describe("tile streaming", () => {
  it("measures to a tile's square, with z running south", () => {
    // Tile (0, 0) is x 0..250 and north 0..250, so z -250..0.
    expect(tileDistance({ i: 0, j: 0 }, SIZE, 100, -100)).toBe(0);
    expect(tileDistance({ i: 0, j: 0 }, SIZE, 100, 50)).toBe(50);
    expect(tileDistance({ i: 0, j: 0 }, SIZE, -30, -290)).toBeCloseTo(50);
  });

  it("fetches what the fog reaches, nearest first, and drops only what's well beyond it", () => {
    const at = { x: 0, z: 0 };
    const reach = 600;
    const { load, drop } = plan(tiles, SIZE, at, at, reach, () => false);
    expect(drop).toEqual([]);
    for (const t of load) expect(tileDistance(t, SIZE, 0, 0)).toBeLessThan(reach + LOAD_MARGIN_M);
    const d = load.map((t) => tileDistance(t, SIZE, 0, 0));
    expect(d).toEqual([...d].sort((a, b) => a - b));
    expect(d[0]).toBe(0);

    // Everything loaded; the player drives 2 km east: what's now far behind goes.
    const have = new Set(load.map((t) => t.id));
    const moved = plan(tiles, SIZE, { x: 2000, z: 0 }, { x: 2000, z: 0 }, reach, (id) => have.has(id));
    expect(moved.drop.length).toBeGreaterThan(0);
    for (const id of moved.drop) {
      const [i, j] = id.split("_").map(Number);
      expect(tileDistance({ i, j }, SIZE, 2000, 0)).toBeGreaterThan(reach + DROP_MARGIN_M);
    }
    // Between the two margins, a tile is neither fetched nor dropped (no flicker at the edge).
    const edge = plan(tiles, SIZE, { x: 200, z: 0 }, { x: 200, z: 0 }, reach, (id) => have.has(id));
    expect(edge.drop).toEqual([]);
  });

  it("reaches further ahead of a moving player than behind", () => {
    const at = { x: 0, z: 0 };
    const ahead = plan(tiles, SIZE, at, { x: 250, z: 0 }, 600, () => false).load;
    expect(ahead.some((t) => tileDistance(t, SIZE, 0, 0) > 800)).toBe(true);
    expect(ahead.every((t) => t.i * SIZE > -1100)).toBe(true);
  });
});

describe("props by tile", () => {
  it("puts each prop on its tile, and keeps wires that cross a tile edge", async () => {
    const { splitByTile } = await import("./Props");
    const cells = splitByTile({
      trees: [10, -10, 1, 0, 260, -10, 1, 0],
      lamps: [],
      // Three poles: two on tile 0_0, one on tile 1_0 (x 250..500); wires 0-1 and 1-2.
      poles: [10, -20, 0, 200, -20, 0, 300, -20, 0],
      wires: [0, 1, 1, 2],
    });
    const a = cells.get("0_0")!.data,
      b = cells.get("1_0")!.data;
    expect(a.trees).toEqual([10, -10, 1, 0]);
    expect(b.trees).toEqual([260, -10, 1, 0]);
    // Tile 0_0 has both its own poles, plus a copy of the far one for the wire across the edge.
    expect(a.poles.length / 3).toBe(3);
    expect(a.wires).toEqual([0, 1, 1, 2]);
    expect(a.poles.slice(6)).toEqual([300, -20, 0]);
    expect(b.poles).toEqual([300, -20, 0]);
    expect(b.wires).toEqual([]);
  });
});

describe("picking near the player", () => {
  it("only picks items near the point, and each of them about equally often", async () => {
    const { NearPicker } = await import("./nearPick");
    // A 10 km line of points every 10 m.
    const pts = Array.from({ length: 1000 }, (_, i) => [i * 10, 0] as const);
    const near = new NearPicker(pts);
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const counts = new Map<number, number>();
    for (let k = 0; k < 20000; k++) {
      const i = near.pick(5000, 0, 300, rand)!;
      // Within the radius plus a cell.
      expect(Math.abs(pts[i][0] - 5000)).toBeLessThan(300 + 100);
      counts.set(i, (counts.get(i) ?? 0) + 1);
    }
    const c = [...counts.values()];
    expect(Math.max(...c) / Math.min(...c)).toBeLessThan(2);
    expect(near.pick(-5000, 0, 300, rand)).toBeUndefined();
  });
});

describe("the HUD's place name", () => {
  it("names the neighbourhood OSM maps nearby, and only the city where it maps none", async () => {
    const { placeName } = await import("./tiles");
    const places = [
      { name: "Dharampeth", x: -1896, z: 976 },
      { name: "Ramdaspeth", x: -592, z: 1462 },
    ];
    expect(placeName(-1800, 900, places)).toBe("Dharampeth");
    expect(placeName(-600, 1400, places)).toBe("Ramdaspeth");
    expect(placeName(0, 0, places)).toBe("Nagpur");
  });
});
