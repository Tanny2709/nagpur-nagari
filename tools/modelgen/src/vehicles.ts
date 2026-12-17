// Procedural vehicle geometry — more realistic Indian vehicle silhouettes using
// LatheGeometry, ExtrudeGeometry and smooth cylinders instead of pure boxes.
// Same vertex attribute system (PAINT / TAIL_LAMP / HEAD_LAMP / ALT / FIXED)
// so the existing vehicleMaterial() shader works unchanged.

import {
  BufferGeometry, BoxGeometry, CylinderGeometry, SphereGeometry,
  Vector2, LatheGeometry, Shape, ExtrudeGeometry, Float32BufferAttribute,
  Color, Matrix4,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Mask values mirroring apps/game/src/world/vehicleModels.ts
const FIXED      = 0;
const HEAD_LAMP  = 0.33;
const TAIL_LAMP  = 0.40;
const ALT        = 0.66;
const PAINT      = 1.0;

const TYRE  = "#1c1c1c";
const GLASS = "#25303a";
const SKIN  = "#8d5a3b";
const DARK  = "#2a2a2e";
const HEAD  = "#fff3c4";
const TAIL  = "#c0201a";

function paintGeo(g: BufferGeometry, hex: string, mask: number): BufferGeometry {
  const c = new Color(hex);
  if (g.getIndex()) {
    const ni = g.toNonIndexed();
    g.dispose();
    g = ni;
  }
  g.deleteAttribute("uv");
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, mask], i * 4);
  g.setAttribute("color", new Float32BufferAttribute(col, 4));
  return g;
}

/** Thin box, base at (x,y,z). */
const bx = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, mask: number) =>
  paintGeo(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), hex, mask);

/** Smooth cylinder, base at (x,y,z). */
const cy = (r1: number, r2: number, h: number, x: number, y: number, z: number, hex: string, mask: number, segs = 12) =>
  paintGeo(new CylinderGeometry(r1, r2, h, segs).translate(x, y + h / 2, z), hex, mask);

/** Wheel disc. */
const wheel = (r: number, t: number, x: number, z: number) =>
  paintGeo(new CylinderGeometry(r, r, t, 14).rotateZ(Math.PI / 2).translate(x, r, z), TYRE, FIXED);

/** Rider figure on a seat. */
function rider(z: number, seatY: number, shirt = ALT): BufferGeometry[] {
  return [
    bx(0.32, 0.50, 0.40, 0, seatY - 0.14, z - 0.04, "#2f3442", FIXED),
    cy(0.10, 0.12, 0.52, 0, seatY + 0.30, z + 0.06, "#ffffff", shirt),
    paintGeo(new SphereGeometry(0.11, 10, 8).translate(0, seatY + 0.86, z), SKIN, FIXED),
    bx(0.21, 0.13, 0.26, 0, seatY + 1.01, z, DARK, FIXED),
  ];
}

function merge(...parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts);
  if (!g) throw new Error("merge returned null");
  parts.forEach((p) => p.dispose());
  g.computeVertexNormals();
  return g;
}

// ── Scooter / motorbike (1.9 m) ───────────────────────────────────────────────
// More realistic fairing shape using an extruded profile.
export function bike(): BufferGeometry {
  // Side-on fairing profile (z = length axis, y = height).
  const profile = new Shape([
    new Vector2(-0.70, 0.27), // front bottom
    new Vector2(-0.75, 0.42),
    new Vector2(-0.70, 0.78), // windscreen top
    new Vector2(-0.52, 0.90), // handlebar height
    new Vector2( 0.00, 0.95), // seat top
    new Vector2( 0.55, 0.88), // tail
    new Vector2( 0.70, 0.60),
    new Vector2( 0.70, 0.27),
    new Vector2(-0.70, 0.27),
  ]);
  const body = paintGeo(
    new ExtrudeGeometry(profile, { depth: 0.30, bevelEnabled: false }).rotateY(Math.PI / 2).translate(0, 0, 0),
    "#ffffff", PAINT,
  );
  return merge(
    wheel(0.27, 0.10, 0, -0.66),
    wheel(0.27, 0.10, 0, 0.66),
    body,
    bx(0.62, 0.05, 0.05, 0, 1.02, -0.56, DARK, FIXED),         // handlebar
    bx(0.16, 0.10, 0.06, 0, 0.90, -0.68, HEAD, HEAD_LAMP),     // headlight
    bx(0.14, 0.06, 0.04, 0, 0.66, 0.68, TAIL, TAIL_LAMP),      // tail light
    ...rider(0.20, 0.89),
  );
}

// ── Bicycle (1.8 m) ───────────────────────────────────────────────────────────
export function cycle(): BufferGeometry {
  return merge(
    wheel(0.33, 0.05, 0, -0.55),
    wheel(0.33, 0.05, 0, 0.55),
    bx(0.05, 0.05, 1.00, 0, 0.55, 0, DARK, FIXED),
    bx(0.05, 0.45, 0.05, 0, 0.35, 0.15, DARK, FIXED),
    bx(0.50, 0.04, 0.04, 0, 1.00, -0.45, DARK, FIXED),
    bx(0.18, 0.06, 0.26, 0, 0.90, 0.20, DARK, FIXED),
    ...rider(0.15, 0.96),
  );
}

// ── Bajaj-style auto-rickshaw (2.7 m) ─────────────────────────────────────────
// Rounded nose cowl from a lathe profile.
export function auto(): BufferGeometry {
  // Quarter-circle nose cowl (revolution around Y).
  const cowlPts = Array.from({ length: 8 }, (_, k) => {
    const a = (k / 7) * Math.PI * 0.5;
    return new Vector2(Math.sin(a) * 0.65, Math.cos(a) * 0.65);
  });
  const noseRaw = new LatheGeometry(cowlPts, 10, 0, Math.PI).translate(0, 0.30, -1.02);
  const nose = paintGeo(noseRaw, "#ffffff", PAINT);

  return merge(
    wheel(0.24, 0.12, 0, -1.05),
    wheel(0.24, 0.12, -0.60, 0.85),
    wheel(0.24, 0.12,  0.60, 0.85),
    // Lower body — painted
    cy(0.60, 0.65, 0.65, 0, 0.30, 0.20, "#ffffff", PAINT, 10),
    // Canopy (fabric roof)
    bx(1.36, 0.08, 2.40, 0, 1.68, 0.10, "#ffffff", PAINT),
    bx(1.36, 0.75, 0.90, 0, 0.92, 0.75, DARK, FIXED),
    nose,
    bx(1.20, 0.60, 0.05, 0, 1.05, -0.95, GLASS, FIXED),
    bx(0.18, 0.12, 0.05, 0, 0.62, -1.24, HEAD, HEAD_LAMP),
    bx(1.00, 0.08, 0.04, 0, 0.60,  1.31, TAIL, TAIL_LAMP),
    ...rider(-0.30, 0.92),
  );
}

// ── Maruti-800 / hatchback (4.1 m) ────────────────────────────────────────────
// Rounded body using an extruded side profile.
export function car(): BufferGeometry {
  const profile = new Shape([
    new Vector2(-2.05, 0.30),  // front bumper
    new Vector2(-2.05, 0.68),  // bonnet leading edge
    new Vector2(-1.70, 0.80),  // bonnet top
    new Vector2(-1.00, 0.92),  // windscreen base
    new Vector2(-0.70, 1.38),  // windscreen top
    new Vector2( 0.60, 1.38),  // roofline
    new Vector2( 1.20, 1.00),  // rear screen
    new Vector2( 1.80, 0.80),  // boot
    new Vector2( 2.05, 0.60),
    new Vector2( 2.05, 0.30),
    new Vector2(-2.05, 0.30),
  ]);
  const bodyGeo = paintGeo(
    new ExtrudeGeometry(profile, { depth: 1.60, bevelEnabled: false })
      .rotateY(Math.PI / 2).translate(0, 0, 0),
    "#ffffff", PAINT,
  );
  return merge(
    wheel(0.31, 0.20, -0.78, -1.30),
    wheel(0.31, 0.20,  0.78, -1.30),
    wheel(0.31, 0.20, -0.78,  1.30),
    wheel(0.31, 0.20,  0.78,  1.30),
    bodyGeo,
    bx(1.60, 0.46, 2.10, 0, 0.92, 0.25, GLASS, FIXED),
    bx(0.30, 0.12, 0.05, -0.60, 0.68, -2.05, HEAD, HEAD_LAMP),
    bx(0.30, 0.12, 0.05,  0.60, 0.68, -2.05, HEAD, HEAD_LAMP),
    bx(0.30, 0.10, 0.05, -0.65, 0.72,  2.05, TAIL, TAIL_LAMP),
    bx(0.30, 0.10, 0.05,  0.65, 0.72,  2.05, TAIL, TAIL_LAMP),
  );
}

// ── City bus (10.5 m) ─────────────────────────────────────────────────────────
export function bus(): BufferGeometry {
  return merge(
    wheel(0.50, 0.30, -1.1, -3.4),
    wheel(0.50, 0.30,  1.1, -3.4),
    wheel(0.50, 0.30, -1.1,  3.4),
    wheel(0.50, 0.30,  1.1,  3.4),
    // Body with slightly chamfered roof
    bx(2.50, 1.45, 10.50, 0, 0.35, 0, "#ffffff", PAINT),
    bx(2.52, 0.90, 10.10, 0, 1.80, 0.10, GLASS, FIXED),
    bx(2.50, 0.40, 10.50, 0, 2.70, 0, "#f1ead8", FIXED),
    // Rounded corners via thin vertical quarter cylinders
    cy(0.08, 0.08, 1.75, -1.22, 0.35, 5.26, "#ffffff", PAINT, 4),
    cy(0.08, 0.08, 1.75,  1.22, 0.35, 5.26, "#ffffff", PAINT, 4),
    bx(2.30, 1.00, 0.05, 0, 1.75, -5.26, GLASS, FIXED),
    bx(0.35, 0.18, 0.05, -0.90, 0.75, -5.26, HEAD, HEAD_LAMP),
    bx(0.35, 0.18, 0.05,  0.90, 0.75, -5.26, HEAD, HEAD_LAMP),
    bx(0.30, 0.20, 0.05, -1.00, 0.90,  5.26, TAIL, TAIL_LAMP),
    bx(0.30, 0.20, 0.05,  1.00, 0.90,  5.26, TAIL, TAIL_LAMP),
  );
}

// ── Tempo / mini-truck (5.2 m) ────────────────────────────────────────────────
export function tempo(): BufferGeometry {
  return merge(
    wheel(0.38, 0.25, -0.85, -1.70),
    wheel(0.38, 0.25,  0.85, -1.70),
    wheel(0.38, 0.25, -0.85,  1.60),
    wheel(0.38, 0.25,  0.85,  1.60),
    bx(2.00, 1.75, 1.60, 0, 0.35, -1.80, "#ffffff", PAINT),
    bx(1.80, 0.60, 0.05, 0, 1.30, -2.62, GLASS, FIXED),
    bx(2.00, 0.15, 3.40, 0, 0.70,  0.80, DARK, FIXED),
    bx(2.00, 0.55, 0.06, 0, 0.85,  2.47, "#ffffff", PAINT),
    bx(1.85, 0.90, 3.00, 0, 0.85,  0.80, "#ffffff", ALT),
    bx(0.30, 0.15, 0.05, -0.70, 0.62, -2.62, HEAD, HEAD_LAMP),
    bx(0.30, 0.15, 0.05,  0.70, 0.62, -2.62, HEAD, HEAD_LAMP),
    bx(0.25, 0.12, 0.05, -0.85, 0.55,  2.52, TAIL, TAIL_LAMP),
    bx(0.25, 0.12, 0.05,  0.85, 0.55,  2.52, TAIL, TAIL_LAMP),
  );
}

export const VEHICLE_MODELS: Record<string, () => BufferGeometry> = {
  bike, cycle, auto, car, bus, tempo,
};
