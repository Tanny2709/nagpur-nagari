import { describe, expect, it } from "vitest";
import { chatterGap } from "./chatter";
import { marathiLine, smartLine } from "./marathi";

describe("street chatter (P5/P5b)", () => {
  it("talks less at night than by day", () => {
    expect(chatterGap(13)).toBeLessThan(chatterGap(3));
    expect(chatterGap(23)).toBe(chatterGap(2));
  });

  it("generates varied, non-empty Vidarbha-Marathi lines (not the same every time)", () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const lines = Array.from({ length: 30 }, () => marathiLine(rand));
    expect(lines.every((l) => l.text.trim() && l.gloss.trim() && (l.voice === "man" || l.voice === "woman"))).toBe(true);
    expect(new Set(lines.map((l) => l.text)).size).toBeGreaterThan(5); // real variety
    expect(smartLine(rand).text.length).toBeGreaterThan(0);
  });
});
