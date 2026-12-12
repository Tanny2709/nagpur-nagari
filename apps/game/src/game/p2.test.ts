import { describe, expect, it } from "vitest";
import { buildIndex, foodNear, nearestShop, shopMenu, shopName } from "./shopsData";
import { SHOP_CATEGORIES } from "../world/signs";

const CAT = (c: string) => (SHOP_CATEGORIES as readonly string[]).indexOf(c);

describe("shops (P4)", () => {
  // [x, z, cat, variant] per shop.
  const flat = [10, 0, CAT("restaurant"), 0, 100, 0, CAT("clothing"), 1, 12, 2, CAT("tea-snacks"), 2, 9999, 9999, CAT("auto"), 0];
  const idx = buildIndex(flat);

  it("indexes shops, flags food places, and names them from the sign atlas", () => {
    expect(idx.list).toHaveLength(4);
    expect(idx.list[0]).toMatchObject({ x: 10, z: 0, food: true });
    expect(idx.list[1].food).toBe(false); // clothing
    expect(idx.list[0].name).toBe(shopName(CAT("restaurant"), 0));
  });

  it("finds the nearest shop within reach across grid cells", () => {
    const n = nearestShop(idx, 11, 1, 7);
    expect(n?.cat).toBe(CAT("restaurant"));
    // Two food shops near the origin: the closer one wins.
    expect(nearestShop(idx, 12, 2, 7)?.cat).toBe(CAT("tea-snacks"));
    expect(nearestShop(idx, 500, 500, 7)).toBeUndefined();
  });

  it("lists food places near a point, nearest first", () => {
    const f = foodNear(idx, 0, 0, 50, 5);
    expect(f.map((s) => s.cat)).toEqual([CAT("restaurant"), CAT("tea-snacks")]);
  });

  it("gives a food menu for eateries and a wardrobe menu for clothing/auto", () => {
    expect(shopMenu(CAT("restaurant")).every((b) => b.kind === "food")).toBe(true);
    expect(shopMenu(CAT("clothing")).every((b) => b.kind === "wear")).toBe(true);
    expect(shopMenu(CAT("auto")).every((b) => b.kind === "wear")).toBe(true);
    expect(shopMenu(CAT("bank")).length).toBeGreaterThan(0); // general store fallback
  });
});

import { fareFor, pathLength, ridePath, sharedLine, stationsOf } from "./metroTransport";

describe("metro transport (P3)", () => {
  const metro = {
    lines: [
      { name: "Orange", colour: "#f07f1b", tracks: [[0, 6, 0, 0, 6, 100, 0, 6, 200, 0, 6, 300], [0, 6, 300, 0, 6, 0]] },
      { name: "Aqua", colour: "#1fb3c4", tracks: [[-100, 6, 150, 0, 6, 150, 100, 6, 150], []] },
    ],
    stations: [
      { name: "North", line: "Orange", x: 0, y: 6, z: 0, heading: 0 },
      { name: "Centre", line: "Orange", x: 0, y: 6, z: 150, heading: 0 },
      { name: "Centre", line: "Aqua", x: 2, y: 6, z: 150, heading: 0 }, // interchange
      { name: "South", line: "Orange", x: 0, y: 6, z: 300, heading: 0 },
      { name: "East", line: "Aqua", x: 100, y: 6, z: 150, heading: 0 },
    ],
  } as never;

  it("makes one station per name and marks interchanges", () => {
    const sts = stationsOf(metro);
    expect(sts.map((s) => s.name)).toEqual(["Centre", "East", "North", "South"]);
    const centre = sts.find((s) => s.name === "Centre")!;
    expect(centre.lines.sort()).toEqual(["Aqua", "Orange"]);
  });

  it("charges a base fare plus distance, both ways the same", () => {
    const sts = stationsOf(metro);
    const north = sts.find((s) => s.name === "North")!;
    const south = sts.find((s) => s.name === "South")!;
    expect(fareFor(north, south)).toBe(fareFor(south, north));
    expect(fareFor(north, south)).toBeGreaterThanOrEqual(10);
    expect(fareFor(north, sts.find((s) => s.name === "Centre")!)).toBeLessThanOrEqual(fareFor(north, south));
  });

  it("rides along a shared line's track, and glides direct otherwise", () => {
    const sts = stationsOf(metro);
    const north = sts.find((s) => s.name === "North")!;
    const south = sts.find((s) => s.name === "South")!;
    expect(sharedLine(north, south)).toBe("Orange");
    const path = ridePath(metro, north, south);
    expect(path.length).toBeGreaterThan(2); // follows the track through Centre
    expect(pathLength(path)).toBeCloseTo(300, 0);
    // East (Aqua only) and North (Orange only) share no line: a direct 2-point glide.
    const east = sts.find((s) => s.name === "East")!;
    expect(sharedLine(north, east)).toBeUndefined();
    expect(ridePath(metro, north, east).length).toBe(2);
  });
});

import { addHeat, setWorshipZones, stars, stepHeat, useHeat, violenceAllowed } from "./streetActions";

describe("street heat (P6)", () => {
  it("turns heat into 0-3 wanted stars", () => {
    expect(stars(0)).toBe(0);
    expect(stars(10)).toBe(1);
    expect(stars(50)).toBe(2);
    expect(stars(100)).toBe(3);
  });

  it("rises on trouble, cools when you lie low, and busts you (coins) at the top", () => {
    useHeat.setState({ heat: 0 });
    addHeat(45);
    expect(useHeat.getState().heat).toBe(45);
    // Lie low: a few seconds with no crime and it cools.
    stepHeat(4, 100, () => {});
    expect(useHeat.getState().heat).toBeLessThan(45);
    // Max out and it busts you, taking coins and resetting.
    addHeat(100);
    let fined = 0;
    stepHeat(0.016, 100, (n) => (fined = n));
    expect(fined).toBeGreaterThan(0);
    expect(useHeat.getState().heat).toBeLessThan(100);
  });

  it("forbids violence near a place of worship (Deekshabhoomi, plus the ones from the map)", () => {
    setWorshipZones(undefined); // back to just Deekshabhoomi
    expect(violenceAllowed(0, 0).ok).toBe(true);
    expect(violenceAllowed(-1425, 2387).ok).toBe(false);
    // Worship points from map.json (flat [x, z, radius]) are honoured too.
    setWorshipZones([500, 500, 40]);
    expect(violenceAllowed(500, 500).ok).toBe(false);
    expect(violenceAllowed(500, 560).ok).toBe(true); // just outside the radius
    expect(violenceAllowed(-1425, 2387).ok).toBe(false); // Deekshabhoomi still protected
    setWorshipZones(undefined);
  });
});

import { callKeyForShop, callKeyForStall, vendorCall } from "./vendorLines";
import { VENDOR_CALLS } from "../world/chatter";

describe("vendor call-outs (P5b)", () => {
  it("maps stalls and shops to the right Vidarbha-Marathi patter", () => {
    expect(callKeyForStall(0)).toBe("fruit");
    expect(callKeyForStall(2)).toBe("panipuri");
    expect(["chai", "snacks"]).toContain(callKeyForStall(1));
    expect(callKeyForShop(CAT("restaurant"))).toBe("restaurant");
    expect(callKeyForShop(CAT("sweets-bakery"))).toBe("sweets");
    expect(callKeyForShop(CAT("bank"))).toBe("store"); // fallback
  });

  it("always returns a real line, even for an unknown key", () => {
    expect(vendorCall("restaurant").text.length).toBeGreaterThan(0);
    expect(vendorCall("nonsense").text.length).toBeGreaterThan(0);
    for (const list of Object.values(VENDOR_CALLS)) expect(list.every((p) => p.text && p.gloss)).toBe(true);
  });
});
