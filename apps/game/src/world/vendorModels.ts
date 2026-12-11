// Street vendors' carts and stalls with their vendor, built from boxes in code (placeholders
// until the props art, plan D2). Each faces -z (towards the road), the vendor behind at +z,
// origin on the ground at the cart's centre. Uses peopleMaterial(): the canopy takes the
// instance colour (TOP), the vendor's shirt aLower (LOWER), the bulb glows after dusk (LAMP).

import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { arms, cyl, FIXED, head, LAMP, LOWER, part, SKIN, TOP } from "./peopleModels";

const WOOD = "#7a5232";
const STEEL = "#b8bcc0";
const DARK = "#2b2a2c";

/** The vendor standing behind the stall, in a shirt (LOWER mask) and dark trousers. */
function vendor(z: number): BufferGeometry[] {
  return [
    part(0.3, 0.84, 0.16, 0, 0.06, z, DARK, FIXED),
    part(0.38, 0.56, 0.22, 0, 0.88, z, "#ffffff", LOWER),
    ...arms(0.24).map((g) => g.translate(0, 0, z)),
    ...head(false).map((g) => g.translate(0, 0, z)),
  ];
}

/** Someone sitting cross-legged on the ground behind their wares. */
function sittingVendor(z: number): BufferGeometry[] {
  return [
    part(0.5, 0.18, 0.4, 0, 0, z, DARK, FIXED),
    part(0.36, 0.5, 0.22, 0, 0.18, z, "#ffffff", LOWER),
    ...head(true).map((g) => g.translate(0, -0.78, z)),
  ];
}

const canopy = (w: number, d: number, y: number, z = 0) => [
  part(w, 0.04, d, 0, y, z, "#ffffff", TOP),
  part(0.04, y, 0.04, -w / 2 + 0.1, 0, z + d / 2 - 0.1, WOOD, FIXED),
  part(0.04, y, 0.04, w / 2 - 0.1, 0, z + d / 2 - 0.1, WOOD, FIXED),
  part(0.12, 0.12, 0.12, 0, y - 0.14, z, "#fff3c4", LAMP),
];

/** Pairs of wheels at each x, axles across the cart (along z). */
const wheels = (x: number[]) => x.flatMap((wx) => [-0.45, 0.45].map((wz) => cyl(0.24, 0.05, 0, -0.025, 0, DARK, FIXED, 10).rotateX(Math.PI / 2).translate(wx, 0.24, wz)));

/** Heaps of produce on a surface at height y. */
function heaps(y: number, w: number, d: number, colours: string[]): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const nx = 4, nz = 2;
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++) {
      const c = colours[(i * 3 + k * 5) % colours.length];
      out.push(part(w / nx - 0.04, 0.12 + 0.06 * ((i + k) % 2), d / nz - 0.06, -w / 2 + (i + 0.5) * (w / nx), y, -d / 2 + (k + 0.5) * (d / nz), c, FIXED));
    }
  return out;
}

const MODELS: (() => BufferGeometry[])[] = [
  // 0: fruit cart (thela): bicycle wheels, a wooden bed piled with fruit.
  () => [
    ...wheels([-0.55, 0.55]),
    part(1.7, 0.08, 0.85, 0, 0.72, 0, WOOD, FIXED),
    ...heaps(0.8, 1.6, 0.75, ["#f08a1c", "#e8c02a", "#5d9b2f", "#c62828", "#f2b33d"]),
    ...canopy(1.9, 1.1, 1.95),
    ...vendor(0.75),
  ],
  // 1: chai and snacks cart: a painted cabinet, a glass case, a kettle on a stove.
  () => [
    ...wheels([-0.45, 0.45]),
    part(1.3, 0.55, 0.7, 0, 0.38, 0, "#ffffff", TOP),
    part(0.8, 0.32, 0.45, -0.2, 0.93, -0.05, "#c9dde6", FIXED),
    part(0.3, 0.08, 0.3, 0.42, 0.93, 0, DARK, FIXED),
    cyl(0.1, 0.2, 0.42, 1.01, 0, STEEL, FIXED),
    ...canopy(1.5, 1.0, 1.95),
    ...vendor(0.6),
  ],
  // 2: pani puri stall: a steel stand, a big pot, a basket of puris.
  () => [
    part(0.9, 0.78, 0.6, 0, 0, 0, STEEL, FIXED),
    cyl(0.28, 0.24, -0.15, 0.78, 0, STEEL, FIXED, 12),
    part(0.32, 0.14, 0.32, 0.26, 0.78, 0, "#d9a441", FIXED),
    ...canopy(1.3, 1.1, 1.9, 0.1),
    ...vendor(0.6),
  ],
  // 3: vegetables spread on a sheet, the seller sitting behind them under an umbrella.
  () => [
    part(1.6, 0.02, 1.0, 0, 0, -0.1, "#3d5f8c", FIXED),
    ...heaps(0.02, 1.4, 0.8, ["#3e8f2f", "#c62828", "#6a3d7a", "#8bc34a", "#e0a030", "#2e7d32"]).map((g) => g.translate(0, 0, -0.1)),
    ...canopy(1.6, 1.6, 1.7, 0.2),
    ...sittingVendor(0.7),
  ],
];

export const VENDOR_KINDS = MODELS.length;

export function vendorGeometry(kind: number): BufferGeometry {
  return mergeGeometries(MODELS[kind]());
}

/** Canopy and cabinet colours (instance colours): bright tarpaulins and painted carts. */
export const CANOPIES = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#ef6c00", "#6a1b9a", "#00838f", "#ad1457"];
/** Vendors' shirts. */
export const VENDOR_SHIRTS = ["#f2f2ee", "#7aa6d6", "#c9b48a", "#8f2b2b", "#3e6b48", "#e8c46a", "#5a5f69"];
