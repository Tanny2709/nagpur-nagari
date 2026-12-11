import { describe, expect, it } from "vitest";
import { formatClock, skyAt } from "./sky";

describe("time of day", () => {
  it("is day at noon and night at midnight", () => {
    expect(skyAt(12).night).toBe(0);
    expect(skyAt(0).night).toBe(1);
    expect(skyAt(12).sun).toBeGreaterThan(skyAt(0).sun);
  });

  it("darkens through the evening and wraps smoothly at midnight", () => {
    const evening = [16, 17.5, 18.5, 19.5, 20.5].map((h) => skyAt(h).night);
    for (let i = 1; i < evening.length; i++) expect(evening[i]).toBeGreaterThanOrEqual(evening[i - 1]);
    expect(skyAt(23.999).sky.getHex()).toBe(skyAt(0).sky.getHex());
    expect(skyAt(-1).night).toBe(skyAt(23).night);
    expect(skyAt(25).night).toBe(skyAt(1).night);
  });

  it("puts the sun up in the east in the morning and overhead at noon", () => {
    expect(skyAt(8).sunDir.x).toBeGreaterThan(0);
    expect(skyAt(16).sunDir.x).toBeLessThan(0);
    expect(skyAt(12).sunDir.y).toBeGreaterThan(0.9);
  });

  it("formats the clock", () => {
    expect(formatClock(16.5)).toBe("16:30");
    expect(formatClock(0.05)).toBe("00:03");
    expect(formatClock(24.25)).toBe("00:15");
  });
});
