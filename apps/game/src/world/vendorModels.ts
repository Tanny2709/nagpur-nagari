// Street vendors' carts and stalls (plan R6 §"Street stalls": real cart models with moving
// parts). These are still built from THREE.js primitives — replace with glTF when art arrives.
// Each faces -z (towards the road), vendor behind at +z, origin on ground at the cart's centre.
// Uses peopleMaterial() — canopy takes instance colour (TOP), vendor shirt aLower (LOWER),
// bulb glows after dusk (LAMP).

import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { arms, cyl, FIXED, head, LAMP, LOWER, part, SKIN, TOP } from "./peopleModels";

const WOOD = "#7a5232";
const STEEL = "#b8bcc0";
const DARK = "#2b2a2c";
const BRASS = "#c8a84a";
const TERRACOTTA = "#c2622a";

function vendor(z: number): BufferGeometry[] {
  return [
    part(0.3, 0.84, 0.16, 0, 0.06, z, DARK, FIXED),
    part(0.38, 0.56, 0.22, 0, 0.88, z, "#ffffff", LOWER),
    ...arms(0.24).map((g) => g.translate(0, 0, z)),
    ...head(false).map((g) => g.translate(0, 0, z)),
  ];
}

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

const wheels = (x: number[]) =>
  x.flatMap((wx) => [-0.45, 0.45].map((wz) =>
    cyl(0.24, 0.05, 0, -0.025, 0, DARK, FIXED, 10).rotateX(Math.PI / 2).translate(wx, 0.24, wz),
  ));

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
  // 0: fruit thela — bicycle wheels, wooden bed piled with seasonal fruit and vegs.
  () => [
    ...wheels([-0.55, 0.55]),
    part(1.7, 0.08, 0.85, 0, 0.72, 0, WOOD, FIXED),
    part(1.7, 0.06, 0.08, 0, 0.74, -0.42, WOOD, FIXED), // front board
    part(1.7, 0.06, 0.08, 0, 0.74, 0.42, WOOD, FIXED),  // back board
    ...heaps(0.8, 1.6, 0.75, ["#f08a1c", "#e8c02a", "#5d9b2f", "#c62828", "#f2b33d", "#8bc34a"]),
    // A scale hanging off the side.
    part(0.04, 0.5, 0.04, 0.9, 1.1, 0, STEEL, FIXED),   // hook arm
    cyl(0.14, 0.04, 0.9, 0.9, 0.08, STEEL, FIXED, 12),   // weighing pan
    ...canopy(1.9, 1.1, 1.95),
    ...vendor(0.75),
  ],

  // 1: chai and snacks cart — painted cabinet, glass case, kettle with blue gas flame.
  () => [
    ...wheels([-0.45, 0.45]),
    part(1.3, 0.55, 0.7, 0, 0.38, 0, "#ffffff", TOP),    // cabinet body
    part(0.8, 0.32, 0.45, -0.2, 0.93, -0.05, "#c9dde6", FIXED), // glass snack case
    // Gas burner and kettle
    part(0.24, 0.06, 0.24, 0.42, 0.93, 0, "#2a2a2a", FIXED),    // burner base
    cyl(0.1, 0.22, 0.42, 0.99, 0, STEEL, FIXED),                 // kettle body
    cyl(0.07, 0.07, 0.42, 1.21, 0, STEEL, FIXED),                // kettle spout base
    part(0.04, 0.06, 0.1, 0.52, 1.17, -0.02, STEEL, FIXED),      // spout
    // Flame (small emissive blue box — LAMP mask gives after-dusk glow)
    part(0.06, 0.06, 0.06, 0.42, 0.95, 0, "#2060ff", LAMP),
    // Steam rising (semi-transparent tall box — visual only)
    part(0.04, 0.3, 0.04, 0.42, 1.25, 0, "#e0e8ef", FIXED),
    // Row of small chai glasses
    ...[-0.3, -0.1, 0.1].map((gx) => cyl(0.045, 0.1, gx, 0.93, 0.28, "#d8c8a0", FIXED, 8)),
    // Samosa tray
    part(0.3, 0.06, 0.2, -0.55, 0.96, 0.05, "#b5753a", FIXED),
    part(0.08, 0.1, 0.1, -0.52, 1.02, 0.05, "#c8782a", FIXED),
    part(0.08, 0.1, 0.1, -0.58, 1.02, 0.1, "#c8782a", FIXED),
    ...canopy(1.5, 1.0, 1.95),
    ...vendor(0.6),
  ],

  // 2: pani puri stall — steel stand, big clay matka (water pot), basket of puris.
  () => [
    part(0.9, 0.78, 0.6, 0, 0, 0, STEEL, FIXED),                  // counter body
    // Matka (clay water pot) — wider at the belly, narrow at top
    cyl(0.26, 0.28, -0.15, 0.78, 0, TERRACOTTA, FIXED, 12),        // bottom half
    cyl(0.18, 0.1, -0.15, 1.06, 0, TERRACOTTA, FIXED, 10),         // neck
    cyl(0.22, 0.04, -0.15, 1.16, 0, TERRACOTTA, FIXED, 12),        // rim
    // Puri basket — shallow disc with a stack of puris inside
    cyl(0.26, 0.08, 0.26, 0.78, 0, BRASS, FIXED, 16),              // brass tray
    // Puri pieces (small flattened spheres = icosahedra, simulated as thin boxes here)
    ...[-1, 0, 1].flatMap((pi) => [-1, 0, 1].map((pj) =>
      part(0.1, 0.03, 0.1, 0.26 + pi * 0.08, 0.86, pj * 0.08, "#d4a84a", FIXED),
    )),
    // Spice jars row
    ...[0.1, 0.25, 0.4].map((jx) => cyl(0.04, 0.12, jx, 0.78, -0.2, "#2a4a2a", FIXED, 8)),
    ...canopy(1.3, 1.1, 1.9, 0.1),
    ...vendor(0.6),
  ],

  // 3: vegetables on a sheet — sitting vendor with hand scale, coconut on the side.
  () => [
    part(1.6, 0.02, 1.0, 0, 0, -0.1, "#3d5f8c", FIXED),
    ...heaps(0.02, 1.4, 0.8, ["#3e8f2f", "#c62828", "#6a3d7a", "#8bc34a", "#e0a030", "#2e7d32"]).map((g) => g.translate(0, 0, -0.1)),
    // Coconut on one side
    cyl(0.14, 0.2, 0.7, 0.14, -0.4, "#6b4a2a", FIXED, 10),
    // Hand scale (simple arm + pan)
    part(0.04, 0.4, 0.04, 0.6, 0.4, -0.4, WOOD, FIXED),
    cyl(0.12, 0.03, 0.6, 0.0, -0.4, STEEL, FIXED, 12),
    ...canopy(1.6, 1.6, 1.7, 0.2),
    ...sittingVendor(0.7),
  ],

  // 4: samosa and poha dhaba — a small roadside setup with a kadhai (wok), steam and jars.
  () => [
    part(1.2, 0.72, 0.65, 0, 0, 0, WOOD, FIXED),   // counter
    // Kadhai (iron wok)
    cyl(0.3, 0.14, 0, 0.72, -0.1, "#1a1a1a", FIXED, 16),  // wok
    part(0.06, 0.06, 0.06, 0, 0.78, -0.1, "#cc4400", LAMP),  // flame glow
    // Stack of samosas
    ...[[0, 0], [0.1, 0.05], [-0.1, 0.03]].map(([sx, sz]) => part(0.1, 0.07, 0.12, 0.3 + sx, 0.75, sz, "#c8782a", FIXED)),
    // Newspaper plates
    part(0.18, 0.01, 0.18, -0.3, 0.72, 0, "#e8e0cc", FIXED),
    part(0.18, 0.01, 0.18, -0.1, 0.72, 0, "#e8e0cc", FIXED),
    // Spice/chutney jars
    ...[0.3, 0.45].map((jz) => cyl(0.05, 0.15, -0.5, 0.72, jz, "#2a2a2a", FIXED, 8)),
    ...canopy(1.4, 1.1, 1.9, 0),
    ...vendor(0.6),
  ],
];

export const VENDOR_KINDS = MODELS.length;

export function vendorGeometry(kind: number): BufferGeometry {
  return mergeGeometries(MODELS[kind % MODELS.length]());
}

export const CANOPIES = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#ef6c00", "#6a1b9a", "#00838f", "#ad1457"];
export const VENDOR_SHIRTS = ["#f2f2ee", "#7aa6d6", "#c9b48a", "#8f2b2b", "#3e6b48", "#e8c46a", "#5a5f69"];
