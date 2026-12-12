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
