// Low-poly people built from boxes in code: placeholders until the people art (plan D2, M3 art
// track) arrives. Each model stands on the origin facing -z, about 1.65 m tall.
//
// Vertex colour alpha is a mask peopleMaterial() reads:
//   TOP    takes the instance colour (shirt, kurta, blouse)
//   LOWER  takes the per-instance aLower colour (trousers, sari, salwar, dupatta)
//   SKIN   takes a per-instance skin tone
//   FIXED  keeps its own colour (hair, shoes)
// and the `limb` attribute says what swings when walking: legs ±1 (from the hip), arms ±2 (from
// the shoulder), in opposite phase, by sin(aWalk.x) * aWalk.y.

import { type BufferGeometry, BoxGeometry, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial } from "three";
import { nightUniform } from "./sky";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Color } from "three";

export const FIXED = 0;
/** Glows after dusk (a vendor's bulb). */
export const LAMP = 0.15;
export const SKIN = 0.33;
export const LOWER = 0.66;
export const TOP = 1;
export const HIP_Y = 0.9;
export const SHOULDER_Y = 1.42;
const HAIR = "#1b1512";
const SHOE = "#2b2420";
const c = new Color();

/** Box w x h x d with its base centre at (x, y, z). */
export function part(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, mask: number, limb = 0): BufferGeometry {
  return paint(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), hex, mask, limb);
}

/** Upright cylinder of radius r and height h, its base centre at (x, y, z). */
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
  part(0.09, 0.08, 0.09, 0, 1.44, 0, "#ffffff", SKIN), // neck
  part(0.19, 0.23, 0.21, 0, 1.5, 0, "#ffffff", SKIN),
  part(0.21, 0.08, 0.23, 0, 1.69, 0.01, HAIR, FIXED),
  long ? part(0.17, 0.12, 0.07, 0, 1.53, 0.12, HAIR, FIXED) : part(0.2, 0.1, 0.05, 0, 1.6, 0.1, HAIR, FIXED), // bun, or the back of short hair
];

/** Man in shirt and trousers. */
function man(): BufferGeometry {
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

/** Woman in a kurta or sari: a long lower garment that doesn't swing, a dupatta over a shoulder. */
function woman(): BufferGeometry {
  return mergeGeometries([
    ...[1, -1].map((side) => part(0.11, 0.07, 0.22, side * 0.08, 0, -0.03, SHOE, FIXED, side)),
    part(0.34, 0.86, 0.26, 0, 0.07, 0, "#ffffff", LOWER), // sari or salwar
    part(0.32, 0.52, 0.2, 0, HIP_Y - 0.02, 0, "#ffffff", TOP),
    part(0.1, 0.6, 0.23, 0.1, 0.92, 0.0, "#ffffff", LOWER), // dupatta or pallu over the shoulder
    ...arms(0.14),
    ...head(true),
  ]);
}

export const PEOPLE_MODELS = [man, woman];

/** Clothes (sRGB hex). TODO-VERIFY: reference photos from Sitabuldi for the mix. */
export const TOPS = [
  ["#f2f2ee", "#7aa6d6", "#2f4f86", "#c9b48a", "#8f2b2b", "#3e6b48", "#d8d2c4", "#5a5f69", "#e8c46a"], // men
  ["#c2185b", "#ff8f00", "#7b1fa2", "#00897b", "#f4e2c4", "#d84315", "#3949ab", "#e8b4c8", "#fbc02d"], // women
];
export const LOWERS = [
  ["#2f3442", "#1f2a44", "#5b5146", "#3a3a3a", "#8a7d6b", "#22313f"],
  ["#c2185b", "#1565c0", "#f57f17", "#2e7d32", "#6a1b9a", "#f5f0e6", "#ad1457", "#ffb300"],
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
