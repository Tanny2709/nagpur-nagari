// Vertex attribute helpers for the Nagpur Nagari people+vehicle shader.
// Must stay in sync with apps/game/src/world/peopleModels.ts and vehicleModels.ts.
//
// Vertex colour RGBA alpha = mask:
//   FIXED 0    — keeps its own colour
//   LAMP  0.15 — glows at night (vendor bulb)
//   SKIN  0.33 — takes per-instance skin tone
//   LOWER 0.66 — takes per-instance lower garment colour
//   TOP   1.0  — takes the instance colour (shirt / body paint)
//
// `limb` attribute drives swing in the vertex shader:
//   0        stationary
//   ±1       leg swing (pivot at HIP_Y)
//   ±2       arm swing (pivot at SHOULDER_Y)

import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  SphereGeometry,
  BoxGeometry,
  Float32BufferAttribute,
  type Vector3Tuple,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const FIXED = 0;
export const LAMP = 0.15;
export const SKIN = 0.33;
export const LOWER = 0.66;
export const TOP = 1.0;

export const HIP_Y = 0.90;
export const SHOULDER_Y = 1.42;

const _c = new Color();

/** Paint all vertices of g with hex colour and mask (alpha channel). */
export function paint(g: BufferGeometry, hex: string, mask: number, limb = 0): BufferGeometry {
  _c.set(hex);
  // Normalise to non-indexed so mergeGeometries can combine any mix of geometry types.
  if (g.getIndex()) {
    const ni = g.toNonIndexed();
    g.dispose();
    g = ni;
  }
  g.deleteAttribute("uv");
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 4);
  const lmb = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    col.set([_c.r, _c.g, _c.b, mask], i * 4);
    lmb[i] = limb;
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 4));
  g.setAttribute("limb", new Float32BufferAttribute(lmb, 1));
  return g;
}

/** Smooth cylinder, base-centre at (x, y, z). */
export function cyl(
  rTop: number, rBot: number, h: number,
  x: number, y: number, z: number,
  hex: string, mask: number, limb = 0, segs = 10,
): BufferGeometry {
  const g = new CylinderGeometry(rTop, rBot, h, segs).translate(x, y + h / 2, z);
  return paint(g, hex, mask, limb);
}

/** Smooth sphere, bottom at (x, y, z). */
export function sph(
  r: number, x: number, y: number, z: number,
  hex: string, mask: number, wSegs = 12, hSegs = 8,
): BufferGeometry {
  const g = new SphereGeometry(r, wSegs, hSegs).translate(x, y + r, z);
  return paint(g, hex, mask, 0);
}

/** Flat box, base-centre at (x, y, z). */
export function box(
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  hex: string, mask: number, limb = 0,
): BufferGeometry {
  const g = new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  return paint(g, hex, mask, limb);
}

/** Merge an array of geometry parts, assert non-null. */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts);
  if (!g) throw new Error("mergeGeometries returned null");
  parts.forEach((p) => p.dispose());
  g.computeVertexNormals();
  return g;
}

// ── Standard body parts shared across body types ─────────────────────────────

const HAIR_DARK = "#1b1512";
const HAIR_GREY = "#8a8683";
const SHOE_DARK = "#2b2420";

/** Smooth rounded head (man-short or woman-long hair). */
export function head(longHair: boolean, grey = false): BufferGeometry[] {
  const hair = grey ? HAIR_GREY : HAIR_DARK;
  const scale = longHair ? 0.95 : 1;
  return [
    cyl(0.045, 0.05, 0.08, 0, 1.44, 0, "#ffffff", SKIN),         // neck
    sph(0.11, 0, 1.50, 0, "#ffffff", SKIN),                      // head sphere
    // Hair cap — slightly larger hemisphere on top
    ...(longHair
      ? [
          sph(0.115, 0, 1.59, 0, hair, FIXED, 10, 5),
          cyl(0.055, 0.03, 0.14, 0, 1.49, 0.11, hair, FIXED, 0, 8), // bun
        ]
      : [
          sph(0.115 * scale, 0, 1.60, 0, hair, FIXED, 10, 4),   // short cap
        ]),
  ];
}

/** Smooth arm pair (sleeve = fraction of upper arm covered by clothing). */
export function arms(sleeve: number): BufferGeometry[] {
  return [1, -1].flatMap((side) => [
    cyl(0.038, 0.044, sleeve, side * 0.235, SHOULDER_Y - sleeve, 0, "#ffffff", TOP, side * 2, 8),
    cyl(0.032, 0.038, 0.58 - sleeve, side * 0.235, SHOULDER_Y - 0.58, 0, "#ffffff", SKIN, side * 2, 8),
    sph(0.038, side * 0.235 - 0.015, SHOULDER_Y - 0.60, 0, "#ffffff", SKIN, 8, 6), // wrist ball
  ]);
}

/** Foot shape (small rounded wedge). */
export function foot(x: number): BufferGeometry {
  return box(0.09, 0.07, 0.22, x, 0, -0.03, SHOE_DARK, FIXED);
}
