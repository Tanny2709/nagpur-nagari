import { describe, expect, it } from "vitest";
import { SHOP_NAMES, SIGN_COLUMNS, SIGN_ROWS } from "./signs";

describe("shop sign names", () => {
  it("fill the atlas exactly, with no repeats", () => {
    expect(SHOP_NAMES).toHaveLength(SIGN_COLUMNS * SIGN_ROWS);
    expect(new Set(SHOP_NAMES).size).toBe(SHOP_NAMES.length);
  });

  it("are half Marathi (Devanagari) and half English", () => {
    const devanagari = SHOP_NAMES.filter((n) => /[ऀ-ॿ]/.test(n));
    expect(devanagari).toHaveLength(SHOP_NAMES.length / 2);
  });
});
