import { describe, expect, it } from "vitest";
import { chatterGap, PHRASES } from "./chatter";

describe("street chatter (P5)", () => {
  it("has a set of non-empty, deduplicated phrases with glosses", () => {
    expect(PHRASES.length).toBeGreaterThanOrEqual(12);
    expect(PHRASES.every((p) => p.text.trim() && p.gloss.trim())).toBe(true);
    expect(new Set(PHRASES.map((p) => p.text)).size).toBe(PHRASES.length);
  });

  it("talks less at night than by day", () => {
    expect(chatterGap(13)).toBeLessThan(chatterGap(3));
    expect(chatterGap(23)).toBe(chatterGap(2));
  });
});
