// Low-poly traffic vehicles built from boxes and cylinders in code: placeholders until the
// vehicle art (plan D2) arrives, with the right sizes so the traffic AI's gaps look right.
// Each model faces -z with its origin on the ground at its centre.
//
// Vertex colours carry a mask in alpha that vehicleMaterial() reads:
//   PAINT  takes the instance colour (bodywork)
//   ALT    takes a second colour derived from it (riders' shirts, a tempo's load)
//   LAMP   glows after dusk (head and tail lights)
//   FIXED  keeps its own colour (tyres, glass, skin, seats)

import { type BufferGeometry, BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VehicleKind } from "./trafficSim";
import { nightUniform } from "./sky";

export const FIXED = 0;
/** Headlight mask (white/yellow glow, night-only). */
export const LAMP = 0.33;
export const HEAD_LAMP = 0.33;
/** Tail-light mask (red glow, night + braking). */
export const TAIL_LAMP = 0.4;
export const ALT = 0.66;
export const PAINT = 1;

export const TYRE = "#1c1c1c";
export const GLASS = "#25303a";
const SKIN = "#8d5a3b";
export const DARK = "#2a2a2e";
export const HEAD = "#fff3c4";
export const TAIL = "#c0201a";
const c = new Color();

export function paint(g: BufferGeometry, hex: string, mask: number): BufferGeometry {
  c.set(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, mask], i * 4);
  g.setAttribute("color", new Float32BufferAttribute(col, 4));
  return g;
}

/** Box of width w (x), height h (y) and length l (z), its base at height y. */
export const box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: string, mask = FIXED) =>
  paint(new BoxGeometry(w, h, l).translate(x, y + h / 2, z), hex, mask);

/** Wheel of radius r and width t, axle across the vehicle at (x, r, z). */
export const wheel = (r: number, t: number, x: number, z: number) => paint(new CylinderGeometry(r, r, t, 10).rotateZ(Math.PI / 2).translate(x, r, z), TYRE, FIXED);

function rider(z: number, seatY: number, shirt = ALT): BufferGeometry[] {
  return [
    box(0.34, 0.5, 0.42, 0, seatY - 0.15, z - 0.05, "#2f3442"), // legs
    box(0.4, 0.55, 0.26, 0, seatY + 0.3, z + 0.05, "#ffffff", shirt), // torso
    box(0.2, 0.22, 0.2, 0, seatY + 0.86, z, SKIN), // head
    box(0.24, 0.12, 0.25, 0, seatY + 1.02, z, DARK), // helmet or hair
  ];
}

const MODELS: Record<VehicleKind, () => BufferGeometry[]> = {
  // Scooter or motorbike with rider, 1.9 m.
  bike: () => [
    wheel(0.27, 0.1, 0, -0.66),
    wheel(0.27, 0.1, 0, 0.66),
    box(0.3, 0.22, 1.1, 0, 0.27, 0.05, "#ffffff", PAINT), // floor and body
    box(0.36, 0.62, 0.16, 0, 0.3, -0.58, "#ffffff", PAINT), // front apron
    box(0.32, 0.3, 0.55, 0, 0.49, 0.38, "#ffffff", PAINT), // rear body
    box(0.3, 0.1, 0.6, 0, 0.79, 0.3, DARK), // seat
    box(0.62, 0.05, 0.05, 0, 1.02, -0.56, DARK), // handlebar
    box(0.16, 0.1, 0.06, 0, 0.9, -0.67, HEAD, HEAD_LAMP),
    box(0.14, 0.06, 0.04, 0, 0.66, 0.68, TAIL, TAIL_LAMP),
    ...rider(0.2, 0.89),
  ],
  // Bicycle with rider, 1.8 m.
  cycle: () => [
    wheel(0.33, 0.05, 0, -0.55),
    wheel(0.33, 0.05, 0, 0.55),
    box(0.05, 0.05, 1.0, 0, 0.55, 0, DARK), // frame
    box(0.05, 0.45, 0.05, 0, 0.35, 0.15, DARK),
    box(0.5, 0.04, 0.04, 0, 1.0, -0.45, DARK),
    box(0.18, 0.06, 0.26, 0, 0.9, 0.2, DARK), // saddle
    ...rider(0.15, 0.96),
  ],
  // Auto-rickshaw, 2.7 m: three wheels, painted lower body, fabric canopy.
  auto: () => [
    wheel(0.24, 0.12, 0, -1.05),
    wheel(0.24, 0.12, -0.6, 0.85),
    wheel(0.24, 0.12, 0.6, 0.85),
    box(1.3, 0.62, 2.2, 0, 0.3, 0.2, "#ffffff", PAINT),
    box(0.5, 0.55, 0.45, 0, 0.3, -1.0, "#ffffff", PAINT), // nose
    box(1.36, 0.08, 2.4, 0, 1.68, 0.1, "#ffffff", PAINT), // canopy roof
    box(1.36, 0.75, 0.9, 0, 0.92, 0.75, DARK), // canopy back
    box(1.2, 0.6, 0.05, 0, 1.05, -0.95, GLASS), // windscreen
    box(0.06, 0.75, 0.06, -0.64, 0.92, -0.95, DARK),
    box(0.06, 0.75, 0.06, 0.64, 0.92, -0.95, DARK),
    box(0.18, 0.12, 0.05, 0, 0.62, -1.24, HEAD, HEAD_LAMP),
    box(1.0, 0.08, 0.04, 0, 0.6, 1.31, TAIL, TAIL_LAMP),
    ...rider(-0.3, 0.92),
  ],
  // Hatchback or small sedan, 4.1 m.
  car: () => [
    wheel(0.31, 0.2, -0.78, -1.3),
    wheel(0.31, 0.2, 0.78, -1.3),
    wheel(0.31, 0.2, -0.78, 1.3),
    wheel(0.31, 0.2, 0.78, 1.3),
    box(1.75, 0.62, 4.1, 0, 0.3, 0, "#ffffff", PAINT),
    box(1.6, 0.46, 2.1, 0, 0.92, 0.25, GLASS), // windows
    box(1.62, 0.08, 2.0, 0, 1.38, 0.3, "#ffffff", PAINT), // roof
    box(0.3, 0.12, 0.05, -0.6, 0.68, -2.05, HEAD, HEAD_LAMP),
    box(0.3, 0.12, 0.05, 0.6, 0.68, -2.05, HEAD, HEAD_LAMP),
    box(0.3, 0.1, 0.05, -0.65, 0.72, 2.05, TAIL, TAIL_LAMP),
    box(0.3, 0.1, 0.05, 0.65, 0.72, 2.05, TAIL, TAIL_LAMP),
  ],
  // City bus, 10.5 m, invented livery (paint colour).
  bus: () => [
    wheel(0.5, 0.3, -1.1, -3.4),
    wheel(0.5, 0.3, 1.1, -3.4),
    wheel(0.5, 0.3, -1.1, 3.4),
    wheel(0.5, 0.3, 1.1, 3.4),
    box(2.5, 1.45, 10.5, 0, 0.35, 0, "#ffffff", PAINT),
    box(2.52, 0.9, 10.1, 0, 1.8, 0.1, GLASS), // window band
    box(2.5, 0.4, 10.5, 0, 2.7, 0, "#f1ead8"), // cream roof band
    box(2.3, 1.0, 0.05, 0, 1.75, -5.26, GLASS), // windscreen
    box(0.35, 0.18, 0.05, -0.9, 0.75, -5.26, HEAD, HEAD_LAMP),
    box(0.35, 0.18, 0.05, 0.9, 0.75, -5.26, HEAD, HEAD_LAMP),
    box(0.3, 0.2, 0.05, -1.0, 0.9, 5.26, TAIL, TAIL_LAMP),
    box(0.3, 0.2, 0.05, 1.0, 0.9, 5.26, TAIL, TAIL_LAMP),
  ],
  // Tempo or mini-truck, 5.2 m: painted cab, open cargo bed with a load.
  tempo: () => [
    wheel(0.38, 0.25, -0.85, -1.7),
    wheel(0.38, 0.25, 0.85, -1.7),
    wheel(0.38, 0.25, -0.85, 1.6),
    wheel(0.38, 0.25, 0.85, 1.6),
    box(2.0, 1.75, 1.6, 0, 0.35, -1.8, "#ffffff", PAINT), // cab
    box(1.8, 0.6, 0.05, 0, 1.3, -2.62, GLASS),
    box(2.0, 0.15, 3.4, 0, 0.7, 0.8, DARK), // bed
    box(2.0, 0.55, 0.06, 0, 0.85, 2.47, "#ffffff", PAINT), // tailgate
    box(1.85, 0.9, 3.0, 0, 0.85, 0.8, "#ffffff", ALT), // load under a tarpaulin
    box(0.3, 0.15, 0.05, -0.7, 0.62, -2.62, HEAD, HEAD_LAMP),
    box(0.3, 0.15, 0.05, 0.7, 0.62, -2.62, HEAD, HEAD_LAMP),
    box(0.25, 0.12, 0.05, -0.85, 0.55, 2.52, TAIL, TAIL_LAMP),
    box(0.25, 0.12, 0.05, 0.85, 0.55, 2.52, TAIL, TAIL_LAMP),
  ],
};

export function vehicleGeometry(kind: VehicleKind): BufferGeometry {
  return mergeGeometries(MODELS[kind]())!;
}

/**
 * One material for every vehicle kind: standard shading with the paint mask above, and lamps
 * that light up with the city at night (nightUniform).
 */
export function vehicleMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.cityNight = nightUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "void main() {",
        /* glsl */ `attribute float aBrake;
        varying float vMask;
        varying float vBrake;
        void main() {`,
      )
      .replace(
        "#include <color_vertex>",
        /* glsl */ `
        vColor = vec4(color.rgb, 1.0);
        vMask = color.a;
        vBrake = aBrake;
        #ifdef USE_INSTANCING_COLOR
          vec3 alt = 0.2 + 0.8 * fract(instanceColor.zxy * 1.7 + 0.31);
          vColor.rgb *= vMask > 0.83 ? instanceColor.rgb : (vMask > 0.5 ? alt : vec3(1.0));
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "void main() {",
        "varying float vMask;\nvarying float vBrake;\nuniform float cityNight;\nvoid main() {",
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        // Headlights: white/yellow glow at night only.
        if (vMask > 0.2 && vMask < 0.37) totalEmissiveRadiance += diffuseColor.rgb * (0.15 + 2.5 * cityNight);
        // Tail / brake lights: red glow at night, brighter when braking.
        if (vMask > 0.37 && vMask < 0.45) totalEmissiveRadiance += diffuseColor.rgb * (0.08 + 1.8 * cityNight + 4.5 * vBrake);`,
      );
  };
  m.customProgramCacheKey = () => "city-vehicle-v2";
  return m;
}

/** Paint colours per kind (instance colours). TODO-VERIFY (plan item 10): Nagpur auto colours. */
export const PAINTS: Record<VehicleKind, string[]> = {
  bike: ["#b22222", "#1d1d1f", "#f0f0ee", "#8a8d91", "#1f4f9e", "#6b1a1a", "#d9a21b", "#2e6b3f"],
  cycle: ["#1d1d1f", "#3a3a40", "#6b1a1a", "#1f4f9e"],
  auto: ["#e8c21a", "#e8c21a", "#2e7d3a"],
  car: ["#f2f2f0", "#f2f2f0", "#f2f2f0", "#b9bcc0", "#7d8186", "#1d1d1f", "#9e1f1f", "#24477e", "#6b4f2a"],
  bus: ["#d8612a", "#2b6cb0"],
  tempo: ["#2b6cb0", "#f2f2f0", "#d9a21b", "#2e7d3a"],
};
