import { describe, expect, it } from "vitest";
import type { XY } from "../geo.ts";
import { area, bufferLines, difference, offset, regionFromRings, union } from "../geom/poly.ts";
import { type Arm, KERB_RADIUS_M, kerbFillet } from "../roads/surfaces.ts";

const dir = (deg: number): XY => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
const arm = (deg: number, hw = 3.5, pts?: XY[]): Arm => {
  const u = dir(deg);
  return { u, hw, len: 100, pts: pts ?? [[0, 0], [u[0] * 100, u[1] * 100]] };
};
const rad = (deg: number) => (deg * Math.PI) / 180;
const reach = (ring: XY[], from: XY) => Math.max(...ring.map((p) => Math.hypot(p[0] - from[0], p[1] - from[1])));
/** Area a 0.3 m opening removes from both roads plus the fillet: hairline wedges and spikes. */
const sliver = (a: Arm, b: Arm, ring: XY[]) => {
  const roads = union(bufferLines([a.pts], a.hw), bufferLines([b.pts], b.hw), regionFromRings([ring]));
  return area(difference(roads, offset(offset(roads, -0.3), 0.3)));
};

describe("kerb fillets", () => {
  it("rounds a right-angle corner with the full kerb radius", () => {
    const ring = kerbFillet(arm(0), arm(90), rad(90))!;
    expect(ring).toBeDefined();
    // The kerbs cross at (3.5, 3.5); a 4 m fillet touches each kerb 4 m from there (its sides
    // tuck 0.1 m into the roads).
    expect(reach(ring, [3.5, 3.5])).toBeGreaterThan(KERB_RADIUS_M - 0.01);
    expect(reach(ring, [3.5, 3.5])).toBeLessThan(KERB_RADIUS_M + 0.11);
  });

  it("keeps a sharp corner's fillet short instead of a long thin spike", () => {
    const ring = kerbFillet(arm(0), arm(30), rad(30))!;
    expect(ring).toBeDefined();
    // a's left kerb (y = 3.5) meets b's right kerb at x = 3.5 / tan(15 degrees).
    const corner: XY = [3.5 / Math.tan(rad(15)), 3.5];
    expect(reach(ring, corner)).toBeLessThanOrEqual(6.15);
  });

  it("follows a curving road's real kerb, leaving no hairline wedge", () => {
    // b leaves at about 60 degrees and bends gently away from a: its 10 m chord points
    // elsewhere than its kerb near the junction.
    const bent: XY[] = [[0, 0]];
    for (let k = 1; k <= 40; k++) {
      const ang = 55 + k * 0.6;
      const prev = bent[k - 1];
      bent.push([prev[0] + dir(ang)[0] * 2.5, prev[1] + dir(ang)[1] * 2.5]);
    }
    const a = arm(0), b = arm(60, 3.5, bent);
    const ring = kerbFillet(a, b, rad(60))!;
    expect(ring).toBeDefined();
    expect(sliver(a, b, ring)).toBeLessThan(0.1);
  });
});
