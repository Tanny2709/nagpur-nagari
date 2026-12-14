// Materials for city tiles, by the names citygen writes (tools/citygen/src/mesh.ts).
//
// Surface detail (asphalt grain and patch repairs, footpath pavers, dusty ground) is generated in
// the shader from world position: no texture download, nothing to license, and it is switched
// off on Low quality. Painted and photographed textures can replace it later (ASSET_LICENSES.md).

import { DoubleSide, type Material, MeshStandardMaterial } from "three";
import { QUALITY } from "../quality";
import type { Quality } from "../save";
import { nightUniform, skyUniform } from "./sky";
import { signAtlas } from "./signs";
import { FACADE_FRAGMENT, FACADE_FRAGMENT_DECL, FACADE_VERTEX, FACADE_VERTEX_DECL } from "./facade";

const std = (color: string, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
  new MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, ...extra });

// Height-based fog injection (plan R1 §"Fog that thickens with height"):
// Nagpur's haze sits low — fragments near the ground are foggier than those at roof height.
// Injected into all city materials that have vCityPos (withDetail + withFacade).
const HEIGHT_FOG_FRAG = /* glsl */ `
#ifdef USE_FOG
{
  // Ground-level (y < 25 m) gets up to 40% more fog; above 60 m fog reduces.
  float hFade = clamp(vCityPos.y / 60.0, 0.0, 1.0);
  float hMult = mix(1.4, 0.65, hFade);
  #ifdef FOG_EXP2
    float fogFactor2 = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth * hMult * hMult);
  #else
    float fogFactor2 = smoothstep(fogNear, fogFar / hMult, vFogDepth);
  #endif
  fogFactor2 = clamp(fogFactor2, 0.0, 1.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor2);
}
#endif
`;

const marking = (color: string) => std(color, { roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

type Surface = "asphalt" | "footpath" | "ground" | "grass" | "concrete";

const NOISE = /* glsl */ `
varying vec3 vCityPos;
float cityHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cityNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(cityHash(i), cityHash(i + vec2(1, 0)), u.x), mix(cityHash(i + vec2(0, 1)), cityHash(i + vec2(1, 1)), u.x), u.y);
}
float cityFbm(vec2 p) { return 0.5 * cityNoise(p) + 0.3 * cityNoise(p * 2.03 + 17.0) + 0.2 * cityNoise(p * 4.01 + 41.0); }
`;

/** GLSL computing vec3 tint and float rough (roughness multiplier) from vec2 p (metres). */
const DETAIL: Record<Surface, string> = {
  asphalt: /* glsl */ `
    float grain = mix(0.5, cityNoise(p * 3.0), fine);
    float tone = cityFbm(p / 35.0);
    float patchy = smoothstep(0.62, 0.68, cityFbm(p / 7.0 + 3.0));
    tint = vec3(0.86 + 0.18 * tone + 0.10 * (grain - 0.5)) * mix(1.0, 0.72, patchy);
    rough = mix(1.0, 0.9, patchy);`,
  footpath: /* glsl */ `
    vec2 cell = p / 0.6;
    vec2 g = abs(fract(cell) - 0.5);
    float joint = smoothstep(0.47, 0.5, max(g.x, g.y)) * fine;
    float paver = cityHash(floor(cell));
    float dirt = cityFbm(p / 9.0);
    tint = vec3(0.9 + 0.12 * paver - 0.18 * joint) * (0.88 + 0.2 * dirt);
    rough = 1.0;`,
  ground: /* glsl */ `
    float large = cityFbm(p / 30.0);
    float small = cityFbm(p / 4.0);
    float speck = mix(0.5, cityNoise(p * 2.5), fine);
    vec3 dry = vec3(1.0);
    vec3 scrub = vec3(0.78, 0.84, 0.62);
    tint = mix(dry, scrub, smoothstep(0.55, 0.8, large * 0.7 + small * 0.3)) * (0.9 + 0.15 * small + 0.06 * (speck - 0.5));
    rough = 1.0;`,
  grass: /* glsl */ `
    float n = cityFbm(p / 3.0);
    float bare = smoothstep(0.6, 0.75, cityFbm(p / 11.0 + 5.0));
    tint = mix(vec3(0.85 + 0.3 * n), vec3(1.45, 1.25, 1.05), bare);
    rough = 1.0;`,
  concrete: /* glsl */ `
    float stain = cityFbm(p / 5.0);
    tint = vec3(0.86 + 0.2 * stain);
    rough = 1.0;`,
};

const detailed: MeshStandardMaterial[] = [];

/** How much each surface darkens (soak) and shines (gloss) when wet (weather.ts). */
const WET: Record<Surface, { soak: number; gloss: number; puddles: boolean }> = {
  asphalt: { soak: 1, gloss: 1, puddles: true },
  footpath: { soak: 0.8, gloss: 0.6, puddles: true },
  concrete: { soak: 0.6, gloss: 0.5, puddles: false },
  ground: { soak: 0.6, gloss: 0.15, puddles: true },
  grass: { soak: 0.3, gloss: 0.05, puddles: false },
};

/** Road wetness, 0..1, set each frame from weather.wet (WeatherView.tsx). */
export const wetUniform = { value: 0 };

const f = (v: number) => v.toFixed(2);

// three.js reads material.defines at compile time for every material; its typings only declare
// it on ShaderMaterial.
type WithDefines = { defines?: Record<string, string> };
const definesOf = (m: MeshStandardMaterial) => (m as unknown as WithDefines).defines ?? {};
const setDefines = (m: MeshStandardMaterial, d: Record<string, string>) => {
  (m as unknown as WithDefines).defines = d;
};

function withDetail(m: MeshStandardMaterial, surface: Surface): MeshStandardMaterial {
  setDefines(m, { ...definesOf(m), CITY_DETAIL: "" });
  m.customProgramCacheKey = () => `city-${surface}-${"CITY_DETAIL" in definesOf(m) ? 1 : 0}`;
  const wet = WET[surface];
  m.onBeforeCompile = (shader) => {
    shader.uniforms.cityWet = wetUniform;
    shader.uniforms.citySky = skyUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCityPos;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvCityPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\nuniform float cityWet;\nuniform vec3 citySky;`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        float cityRough = 1.0;
        #ifdef CITY_DETAIL
        {
          vec2 p = vCityPos.xz;
          // Fine detail fades out where a pixel covers more than ~15 cm, so it never shimmers.
          float fine = clamp(1.0 - (length(fwidth(p)) - 0.05) * 8.0, 0.0, 1.0);
          vec3 tint = vec3(1.0);
          float rough = 1.0;
          ${DETAIL[surface]}
          diffuseColor.rgb *= tint;
          cityRough = rough;
        }
        #endif
        // Wet: darker, glossier, and (with detail on) standing water in the dips.
        float cityWetness = cityWet;
        #ifdef CITY_DETAIL
        ${wet.puddles ? "cityWetness *= mix(0.75, 1.6, smoothstep(0.55, 0.7, cityFbm(vCityPos.xz / 6.0 + 9.0)));" : ""}
        #endif
        cityWetness = clamp(cityWetness, 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - 0.45 * ${f(wet.soak)} * cityWetness;`,
      )
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor * cityRough, 0.08, ${f(wet.gloss)} * cityWetness);`)
      // The sky in wet ground, strongest looking along it (Fresnel): no reflection maps needed.
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight += citySky * ${f(wet.gloss * 0.45)} * cityWetness * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);\n#include <opaque_fragment>`,
      )
      .replace("#include <fog_fragment>", HEIGHT_FOG_FRAG);
  };
  detailed.push(m);
  return m;
}

/** Buildings: storeys, windows and shopfronts from the walls' facade attribute (facade.ts). */
function withFacade(m: MeshStandardMaterial): MeshStandardMaterial {
  setDefines(m, { ...definesOf(m), CITY_DETAIL: "" });
  m.customProgramCacheKey = () => `city-facade-${"CITY_DETAIL" in definesOf(m) ? 1 : 0}`;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.citySigns = { value: signAtlas() };
    shader.uniforms.cityNight = nightUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCityPos;\n${FACADE_VERTEX_DECL}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\nvCityPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n${FACADE_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}\n${FACADE_FRAGMENT_DECL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FACADE_FRAGMENT}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor *= cityRough;")
      .replace("#include <fog_fragment>", HEIGHT_FOG_FRAG);
  };
  detailed.push(m);
  return m;
}

export const CITY_MATERIALS: Record<string, Material> = {
  terrain: withDetail(std("#a8916b"), "ground"),
  asphalt: withDetail(std("#3f3d3b", { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), "asphalt"),
  footpath: withDetail(std("#b3a691"), "footpath"),
  kerb: withDetail(std("#c9c1b1", { side: DoubleSide }), "concrete"),
  median: withDetail(std("#6c7a4a"), "grass"),
  marking: marking("#ecebe4"),
  marking_faded: marking("#a9a59b"),
  marking_yellow: marking("#e2b72c"),
  deck: withDetail(std("#a19c92", { side: DoubleSide }), "asphalt"),
  concrete: withDetail(std("#aaa69d", { side: DoubleSide }), "concrete"),
  park: withDetail(std("#6f8f48"), "grass"),
  water: std("#4d7c96", { roughness: 0.15 }),
  building: withFacade(std("#ffffff", { vertexColors: true, side: DoubleSide })),
};

/** Surface detail costs a little per pixel: off on Low (quality.ts). */
export function setSurfaceDetail(quality: Quality) {
  const on = QUALITY[quality].surfaceDetail;
  for (const m of detailed) {
    const defines = { ...definesOf(m) };
    if ("CITY_DETAIL" in defines === on) continue;
    if (on) defines.CITY_DETAIL = "";
    else delete defines.CITY_DETAIL;
    setDefines(m, defines);
    m.needsUpdate = true;
  }
}

/** Surfaces you can stand or drive on, plus solid things you bump into. Markings, kerb walls,
 * park and water decals are visual only (the ground under them already collides). */
export const SOLID = new Set(["terrain", "asphalt", "footpath", "median", "deck", "concrete", "building"]);
