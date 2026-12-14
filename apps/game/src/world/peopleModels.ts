// Low-poly people built from boxes in code (plan R3: 6 body types + animals as procedural
// placeholders until the people art arrives, plan D2).
//
// Vertex colour alpha mask (same as before):
//   TOP    takes the instance colour (shirt, kurta, blouse)
//   LOWER  takes the per-instance aLower colour (trousers, sari, salwar)
//   SKIN   takes a per-instance skin tone
//   FIXED  keeps its own colour (hair, shoes)
// `limb` attribute drives the walk animation.
//
// Animals (strayDog, cow) use FIXED for everything — no clothing, single colour.

import { type BufferGeometry, BoxGeometry, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial } from "three";
import { nightUniform } from "./sky";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Color } from "three";

export const FIXED = 0;
export const LAMP = 0.15;
export const SKIN = 0.33;
export const LOWER = 0.66;
export const TOP = 1;
export const HIP_Y = 0.9;
export const SHOULDER_Y = 1.42;
const HAIR = "#1b1512";
const SHOE = "#2b2420";
const GREY_HAIR = "#8a8683";
const c = new Color();

export function part(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, mask: number, limb = 0): BufferGeometry {
  return paint(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), hex, mask, limb);
}

export function cyl(r: number, h: number, x: number, y: number, z: number, hex: string, mask: number, segments = 8): BufferGeometry {
  return paint(new CylinderGeometry(r, r, h, segments).translate(x, y + h / 2, z), hex, mask, 0);
}

function paint(g: BufferGeometry, hex: string, mask: number, limb: number): BufferGeometry {
  g.deleteAttribute("uv");
  c.set(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, mask], i * 4);
  g.setAttribute("color", new Float32BufferAttribute(col, 4));
  g.setAttribute("limb", new Float32BufferAttribute(new Float32Array(n).fill(limb), 1));
  return g;
}

export const arms = (sleeve: number) =>
  [1, -1].flatMap((side) => [
    part(0.09, sleeve, 0.1, side * 0.235, SHOULDER_Y - sleeve, 0, "#ffffff", TOP, side * 2),
    part(0.08, 0.58 - sleeve, 0.09, side * 0.235, SHOULDER_Y - 0.58, 0, "#ffffff", SKIN, side * 2),
  ]);

export const head = (long: boolean) => [
  part(0.09, 0.08, 0.09, 0, 1.44, 0, "#ffffff", SKIN),
  part(0.19, 0.23, 0.21, 0, 1.5, 0, "#ffffff", SKIN),
  part(0.21, 0.08, 0.23, 0, 1.69, 0.01, HAIR, FIXED),
  long ? part(0.17, 0.12, 0.07, 0, 1.53, 0.12, HAIR, FIXED) : part(0.2, 0.1, 0.05, 0, 1.6, 0.1, HAIR, FIXED),
];

const greyHead = (long: boolean) => [
  part(0.09, 0.08, 0.09, 0, 1.44, 0, "#ffffff", SKIN),
  part(0.19, 0.23, 0.21, 0, 1.5, 0, "#ffffff", SKIN),
  part(0.21, 0.08, 0.23, 0, 1.69, 0.01, GREY_HAIR, FIXED),
  long ? part(0.17, 0.12, 0.07, 0, 1.53, 0.12, GREY_HAIR, FIXED) : part(0.2, 0.1, 0.05, 0, 1.6, 0.1, GREY_HAIR, FIXED),
];

// ─────────────────────────────────────────────────
// 1. Man in shirt and trousers
// ─────────────────────────────────────────────────
export function man(): BufferGeometry {
  return mergeGeometries([
    ...[1, -1].flatMap((side) => [
      part(0.14, HIP_Y - 0.06, 0.16, side * 0.09, 0.06, 0, "#ffffff", LOWER, side),
      part(0.13, 0.07, 0.24, side * 0.09, 0, -0.03, SHOE, FIXED, side),
    ]),
    part(0.38, 0.56, 0.22, 0, HIP_Y - 0.02, 0, "#ffffff", TOP),
    ...arms(0.26),
    ...head(false),
  ]);
}

// ─────────────────────────────────────────────────
// 2. Woman in kurta / sari
// ─────────────────────────────────────────────────
export function woman(): BufferGeometry {
  return mergeGeometries([
    ...[1, -1].map((side) => part(0.11, 0.07, 0.22, side * 0.08, 0, -0.03, SHOE, FIXED, side)),
    part(0.34, 0.86, 0.26, 0, 0.07, 0, "#ffffff", LOWER),
    part(0.32, 0.52, 0.2, 0, HIP_Y - 0.02, 0, "#ffffff", TOP),
    part(0.1, 0.6, 0.23, 0.1, 0.92, 0.0, "#ffffff", LOWER),
    ...arms(0.14),
    ...head(true),
  ]);
}

// ─────────────────────────────────────────────────
// 3. Older man — kurta-pyjama, slight stoop, grey hair
// ─────────────────────────────────────────────────
function olderMan(): BufferGeometry {
  const hY = HIP_Y - 0.05;
  const sY = 1.36;
  return mergeGeometries([
    ...[1, -1].flatMap((side) => [
      part(0.14, hY - 0.05, 0.15, side * 0.09, 0.05, 0, "#ffffff", LOWER, side),
      part(0.13, 0.07, 0.22, side * 0.09, 0, -0.03, SHOE, FIXED, side),
    ]),
    part(0.4, 0.52, 0.22, 0, hY, 0.02, "#ffffff", TOP),   // kurta (wider, slight forward lean)
    ...[1, -1].flatMap((side) => [
      part(0.09, 0.22, 0.1, side * 0.23, sY - 0.22, 0.02, "#ffffff", TOP, side * 2),
      part(0.08, 0.36, 0.09, side * 0.23, sY - 0.58, 0.02, "#ffffff", SKIN, side * 2),
    ]),
    // head with slight stoop (y translated down a touch, z forward)
    part(0.09, 0.08, 0.09, 0, 1.38, 0.03, "#ffffff", SKIN),
    part(0.19, 0.22, 0.21, 0, 1.44, 0.04, "#ffffff", SKIN),
    part(0.21, 0.08, 0.23, 0, 1.63, 0.05, GREY_HAIR, FIXED),
    part(0.19, 0.08, 0.05, 0, 1.54, 0.12, GREY_HAIR, FIXED),
  ]);
}

// ─────────────────────────────────────────────────
// 4. Older woman — sari, slight stoop, grey hair
// ─────────────────────────────────────────────────
function olderWoman(): BufferGeometry {
  return mergeGeometries([
    ...[1, -1].map((side) => part(0.11, 0.07, 0.22, side * 0.08, 0, -0.02, SHOE, FIXED, side)),
    part(0.33, 0.84, 0.25, 0, 0.07, 0.03, "#ffffff", LOWER),
    part(0.31, 0.5, 0.2, 0, HIP_Y - 0.03, 0.03, "#ffffff", TOP),
    part(0.08, 0.55, 0.22, 0.09, 0.92, 0.03, "#ffffff", LOWER),
    ...[1, -1].flatMap((side) => [
      part(0.08, 0.14, 0.09, side * 0.22, 1.36 - 0.14, 0.03, "#ffffff", TOP, side * 2),
      part(0.07, 0.4, 0.08, side * 0.22, 1.36 - 0.54, 0.03, "#ffffff", SKIN, side * 2),
    ]),
    part(0.09, 0.07, 0.09, 0, 1.36, 0.04, "#ffffff", SKIN),
    part(0.18, 0.21, 0.2, 0, 1.42, 0.05, "#ffffff", SKIN),
    part(0.2, 0.08, 0.22, 0, 1.6, 0.06, GREY_HAIR, FIXED),
    part(0.17, 0.11, 0.07, 0, 1.44, 0.14, GREY_HAIR, FIXED),
  ]);
}

// ─────────────────────────────────────────────────
// 5. Teen / student — slightly taller, school uniform
// ─────────────────────────────────────────────────
const SCHOOL_SHIRT = "#e8e8e8";
const SCHOOL_TROUSER = "#1e3a6a";

function teen(): BufferGeometry {
  const scale = 1.06;
  const hY = HIP_Y * scale;
  const sY = SHOULDER_Y * scale;
  return mergeGeometries([
    ...[1, -1].flatMap((side) => [
      part(0.14, hY - 0.06, 0.16, side * 0.09, 0.06, 0, SCHOOL_TROUSER, FIXED, side),
      part(0.12, 0.07, 0.22, side * 0.09, 0, -0.03, SHOE, FIXED, side),
    ]),
    part(0.38, 0.56, 0.22, 0, hY - 0.02, 0, SCHOOL_SHIRT, FIXED),
    ...[1, -1].flatMap((side) => [
      part(0.09, 0.26, 0.1, side * 0.235, sY - 0.26, 0, SCHOOL_SHIRT, FIXED, side * 2),
      part(0.08, 0.6 - 0.26, 0.09, side * 0.235, sY - 0.6, 0, "#ffffff", SKIN, side * 2),
    ]),
    part(0.09, 0.08, 0.09, 0, sY - 0.06, 0, "#ffffff", SKIN),
    part(0.19, 0.24, 0.21, 0, sY, 0, "#ffffff", SKIN),
    part(0.22, 0.09, 0.24, 0, sY + 0.19, 0.01, HAIR, FIXED),
    part(0.2, 0.09, 0.05, 0, sY + 0.1, 0.1, HAIR, FIXED),
  ]);
}

// ─────────────────────────────────────────────────
// 6. Child — small, shorts/frock
// ─────────────────────────────────────────────────
function child(): BufferGeometry {
  const sc = 0.72;
  const hY = HIP_Y * sc;
  const sY = SHOULDER_Y * sc;
  return mergeGeometries([
    ...[1, -1].flatMap((side) => [
      part(0.11, hY - 0.05, 0.14, side * 0.08, 0.05, 0, "#ffffff", LOWER, side),
      part(0.11, 0.06, 0.2, side * 0.08, 0, -0.02, SHOE, FIXED, side),
    ]),
    part(0.32, 0.46, 0.2, 0, hY - 0.02, 0, "#ffffff", TOP),
    ...[1, -1].flatMap((side) => [
      part(0.08, 0.2, 0.09, side * 0.2, sY - 0.2, 0, "#ffffff", TOP, side * 2),
      part(0.07, 0.38 - 0.2, 0.08, side * 0.2, sY - 0.38, 0, "#ffffff", SKIN, side * 2),
    ]),
    part(0.08, 0.07, 0.09, 0, sY - 0.05, 0, "#ffffff", SKIN),
    part(0.17, 0.21, 0.19, 0, sY, 0, "#ffffff", SKIN),
    part(0.19, 0.08, 0.21, 0, sY + 0.17, 0.01, HAIR, FIXED),
    part(0.18, 0.09, 0.05, 0, sY + 0.09, 0.1, HAIR, FIXED),
  ]);
}

// ─────────────────────────────────────────────────
// Animals (box-based, all FIXED colour)
// ─────────────────────────────────────────────────

/** Stray dog — 4-legged, tail, floppy ears. Faces -z, stands on origin. */
export function strayDog(): BufferGeometry {
  const DOG = "#b8956a";
  const DARK_DOG = "#7a5a3a";
  const legs = [-0.18, 0.18].flatMap((x) =>
    [-0.22, 0.22].map((z) => part(0.1, 0.32, 0.1, x, 0, z, DOG, FIXED)),
  );
  return mergeGeometries([
    ...legs,
    part(0.44, 0.3, 0.6, 0, 0.32, 0, DOG, FIXED),          // body
    part(0.26, 0.26, 0.28, 0, 0.42, -0.4, DOG, FIXED),      // head
    part(0.08, 0.14, 0.08, -0.1, 0.4, -0.52, DARK_DOG, FIXED), // left ear (floppy)
    part(0.08, 0.14, 0.08, 0.1, 0.4, -0.52, DARK_DOG, FIXED),  // right ear
    part(0.07, 0.07, 0.3, 0, 0.56, 0.35, DOG, FIXED),          // tail (raised)
  ]);
}

/** Cow / bullock — larger, horns, sitting on a divider. */
export function cow(): BufferGeometry {
  const COW = "#d4cab8";
  const DARK = "#5a5048";
  return mergeGeometries([
    // Body sitting (haunches lower)
    part(0.9, 0.7, 1.4, 0, 0.6, 0, COW, FIXED),
    part(0.5, 0.5, 0.52, 0, 0.75, -0.8, COW, FIXED),  // neck + head
    part(0.6, 0.35, 0.56, 0, 0.5, -0.98, COW, FIXED),  // muzzle area
    // Horns
    part(0.1, 0.06, 0.32, -0.2, 1.3, -0.76, "#e8e0c8", FIXED),
    part(0.1, 0.06, 0.32, 0.2, 1.3, -0.76, "#e8e0c8", FIXED),
    // Ears
    part(0.08, 0.2, 0.08, -0.3, 1.2, -0.8, COW, FIXED),
    part(0.08, 0.2, 0.08, 0.3, 1.2, -0.8, COW, FIXED),
    // Legs (sitting posture, short)
    ...[-0.3, 0.3].flatMap((x) => [-0.4, 0.4].map((z) => part(0.18, 0.5, 0.18, x, 0, z, DARK, FIXED))),
    // Tail
    part(0.06, 0.06, 0.4, 0.3, 0.9, 0.78, DARK, FIXED),
  ]);
}

/** Pigeon — tiny, grey, wings folded. Scale ×0.4 when instanced. */
export function pigeon(): BufferGeometry {
  const GREY = "#9a9a9a";
  const WING = "#7a7a7a";
  return mergeGeometries([
    part(0.14, 0.14, 0.26, 0, 0.14, 0, GREY, FIXED),   // body
    part(0.1, 0.1, 0.12, 0, 0.2, -0.16, GREY, FIXED),  // head
    part(0.3, 0.06, 0.2, -0.22, 0.2, 0, WING, FIXED),  // left wing
    part(0.3, 0.06, 0.2, 0.22, 0.2, 0, WING, FIXED),   // right wing
    part(0.04, 0.12, 0.04, 0, 0, -0.14, "#c08060", FIXED),  // feet (combined)
  ]);
}

export const PEOPLE_MODELS = [man, woman, olderMan, olderWoman, teen, child];

/** Per-model tops palette. Each row is shuffled randomly per instance. */
export const TOPS = [
  // 0 man
  ["#f2f2ee", "#7aa6d6", "#2f4f86", "#c9b48a", "#8f2b2b", "#3e6b48", "#d8d2c4", "#5a5f69", "#e8c46a"],
  // 1 woman
  ["#c2185b", "#ff8f00", "#7b1fa2", "#00897b", "#f4e2c4", "#d84315", "#3949ab", "#e8b4c8", "#fbc02d"],
  // 2 older man — muted, mostly white/pastel kurtas
  ["#f5f1ea", "#dfe8d4", "#e8e0d0", "#c9b48a", "#d4c8b2", "#f0ece4"],
  // 3 older woman — classic sari/salwar
  ["#c2185b", "#7b1fa2", "#00897b", "#d84315", "#bf8f2a", "#1565c0", "#6a1b9a"],
  // 4 teen — school uniform (white shirt, so TOPS is overridden as FIXED)
  ["#e8e8e8"],
  // 5 child — bright colours
  ["#e53935", "#1e88e5", "#43a047", "#fb8c00", "#8e24aa", "#00acc1"],
];

export const LOWERS = [
  // 0 man
  ["#2f3442", "#1f2a44", "#5b5146", "#3a3a3a", "#8a7d6b", "#22313f"],
  // 1 woman
  ["#c2185b", "#1565c0", "#f57f17", "#2e7d32", "#6a1b9a", "#f5f0e6", "#ad1457", "#ffb300"],
  // 2 older man — white/off-white pyjama
  ["#f0eee6", "#e8e4dc", "#dddad2", "#f5f2ea"],
  // 3 older woman
  ["#c2185b", "#1565c0", "#f57f17", "#2e7d32", "#f5f0e6"],
  // 4 teen — school trousers (FIXED, so LOWERS not used)
  ["#1e3a6a"],
  // 5 child
  ["#1e88e5", "#43a047", "#fb8c00", "#e53935", "#8e24aa"],
];

export function peopleMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.cityNight = nightUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "varying float vMask;\nuniform float cityNight;\nvoid main() {")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n  if (vMask > 0.08 && vMask < 0.2) totalEmissiveRadiance += diffuseColor.rgb * (0.1 + 3.0 * cityNight);",
      );
    shader.vertexShader = shader.vertexShader
      .replace(
        "void main() {",
        /* glsl */ `attribute float limb;
        attribute vec2 aWalk;
        attribute float aSkin;
        attribute vec3 aLower;
        varying float vMask;
        void main() {`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        float al = abs(limb);
        if (al > 0.5) {
          float pivot = al > 1.5 ? ${SHOULDER_Y.toFixed(2)} : ${HIP_Y.toFixed(2)};
          float ang = sin(aWalk.x) * aWalk.y * sign(limb) * (al > 1.5 ? -0.45 : 0.5);
          float cs = cos(ang), sn = sin(ang);
          float py = transformed.y - pivot, pz = transformed.z;
          transformed.y = pivot + py * cs - pz * sn;
          transformed.z = py * sn + pz * cs;
        }`,
      )
      .replace(
        "#include <color_vertex>",
        /* glsl */ `
        vColor = vec4(color.rgb, 1.0);
        vMask = color.a;
        vec3 skin = mix(vec3(0.36, 0.15, 0.07), vec3(0.11, 0.045, 0.02), aSkin);
        if (vMask > 0.83) {
          #ifdef USE_INSTANCING_COLOR
            vColor.rgb *= instanceColor.rgb;
          #endif
        } else if (vMask > 0.5) vColor.rgb *= aLower;
        else if (vMask > 0.2) vColor.rgb = skin;`,
      );
  };
  m.customProgramCacheKey = () => "city-people";
  return m;
}
