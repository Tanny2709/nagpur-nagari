import { describe, expect, it } from "vitest";
import { deadzone } from "./input";

describe("gamepad stick dead zone", () => {
  it("ignores drift, reaches full tilt early, and keeps the direction", () => {
    expect(deadzone(0.1, -0.08)).toEqual([0, 0]);
    const [x, y] = deadzone(0.97, 0);
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(0);
    const [dx, dy] = deadzone(0.4, 0.4);
    expect(dx).toBeCloseTo(dy);
    expect(Math.hypot(dx, dy)).toBeGreaterThan(0.4);
    expect(Math.hypot(dx, dy)).toBeLessThan(0.6);
  });
});
