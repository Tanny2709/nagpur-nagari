import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SHOP_CATEGORIES, SHOP_NAMES, SHOP_NAMES_BY_CATEGORY, SIGN_COLUMNS, SIGN_ROWS } from "./signs";

describe("shop sign names", () => {
  it("fill the atlas exactly, with no repeats", () => {
    expect(SHOP_NAMES).toHaveLength(SIGN_COLUMNS * SIGN_ROWS);
    expect(new Set(SHOP_NAMES).size).toBe(SHOP_NAMES.length);
  });

  it("are half Marathi (Devanagari) and half English", () => {
    const devanagari = SHOP_NAMES.filter((n) => /[ऀ-ॿ]/.test(n));
    expect(devanagari).toHaveLength(SHOP_NAMES.length / 2);
  });

  it("give every trade a full row, in the order the city data codes them", () => {
    expect(SHOP_CATEGORIES).toHaveLength(SIGN_ROWS);
    for (const c of SHOP_CATEGORIES) expect(SHOP_NAMES_BY_CATEGORY[c]).toHaveLength(SIGN_COLUMNS);
    const manifest = JSON.parse(readFileSync(new URL("../../public/city/m1/manifest.json", import.meta.url), "utf8")) as { shopCategories?: string[] };
    expect(manifest.shopCategories).toEqual([...SHOP_CATEGORIES]);
  });
});
