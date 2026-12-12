import { describe, expect, it } from "vitest";
import type { MapFile } from "../world/cityData";
import { buildCityMap, inside, roadClass } from "./cityMap";

const square = (x: number, z: number, s: number) => [x, z, x + s, z, x + s, z + s, x, z + s];

describe("the city map", () => {
  it("sorts roads into classes for drawing", () => {
    expect(roadClass("primary")).toBe("major");
    expect(roadClass("trunk_link")).toBe("major");
    expect(roadClass("tertiary")).toBe("mid");
    expect(roadClass("residential")).toBe("minor");
    expect(roadClass("service")).toBe("service");
    expect(roadClass(undefined)).toBe("service");
  });

  it("knows how far it is to water and parks, and labels each place once", () => {
    const m: MapFile = {
      version: 1,
      // A lake with an island (even-odd), and a park.
      water: [square(0, 0, 100), square(40, 40, 20)],
      park: [square(300, 0, 50)],
      labels: [
        { name: "Test Lake", kind: "water", x: 50, z: 50 },
        { name: "Test Lake", kind: "water", x: 51, z: 50 },
      ],
    };
    const map = buildCityMap(undefined, m, {
      lines: [],
      stations: [
        { name: "A", line: "x", x: 0, y: 0, z: 0, heading: 0 },
        { name: "A", line: "y", x: 10, y: 0, z: 0, heading: 0 },
      ],
    } as never);
    expect(inside(m.water, 10, 10)).toBe(true);
    expect(inside(m.water, 50, 50)).toBe(false); // on the island
    expect(map.distTo("water", 10, 10)).toBe(0);
    expect(map.distTo("water", 130, 50)).toBeCloseTo(30, 5);
    expect(map.distTo("park", 0, 500, 200)).toBe(200);
    expect(map.labels.filter((l) => l.name === "Test Lake")).toHaveLength(1);
    expect(map.labels.find((l) => l.name === "A Metro")).toMatchObject({ x: 5, z: 0 });
  });
});
