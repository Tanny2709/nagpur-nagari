import { describe, expect, it } from "vitest";
import { approach, lerpAngle, mulberry32 } from "./math";

describe("lerpAngle", () => {
  it("turns the short way across ±π", () => {
    const a = 3.0;
    const b = -3.0; // 0.28 rad away going through π, not 6 rad the long way
    const mid = lerpAngle(a, b, 0.5);
    expect(Math.abs(Math.atan2(Math.sin(mid), Math.cos(mid)))).toBeGreaterThan(3.0);
  });
  it("reaches the target at t = 1", () => {
    const r = lerpAngle(0.2, 1.4, 1);
    expect(r).toBeCloseTo(1.4);
  });
});

describe("approach", () => {
  it("never overshoots", () => {
    expect(approach(0, 1, 5)).toBe(1);
    expect(approach(10, 2, 3)).toBe(7);
    expect(approach(-4, 0, 10)).toBe(0);
  });
});

describe("mulberry32", () => {
  it("gives the same sequence for the same seed and stays in 0..1", () => {
    const a = mulberry32(440001);
    const b = mulberry32(440001);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
