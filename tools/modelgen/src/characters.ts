// Procedural character body geometry — smooth cylinders and spheres instead of boxes.
// All 6 human types + stray dog, cow, pigeon.
// Vertex attribute system is identical to apps/game/src/world/peopleModels.ts so the
// existing peopleMaterial() shader works without any changes.

import { type BufferGeometry, CylinderGeometry } from "three";
import {
  FIXED, SKIN, LOWER, TOP,
  HIP_Y, SHOULDER_Y,
  cyl, sph, box, merge, head, arms, foot, paint,
} from "./attrs.ts";

const HAIR_DARK = "#1b1512";
const HAIR_GREY = "#8a8683";
const SHOE = "#2b2420";

// ── 1. Man — shirt and trousers ───────────────────────────────────────────────
export function man(): BufferGeometry {
  return merge([
    // Legs: smooth tapered cylinders
    ...[1, -1].flatMap((s) => [
      cyl(0.065, 0.075, HIP_Y - 0.06, s * 0.09, 0.06, 0, "#ffffff", LOWER, s, 8),
      foot(s * 0.09),
    ]),
    // Torso: slightly wider at hips
    cyl(0.14, 0.17, 0.56, 0, HIP_Y - 0.02, 0, "#ffffff", TOP, 0, 10),
    ...arms(0.26),
    ...head(false),
  ]);
}

// ── 2. Woman — kurta/sari ─────────────────────────────────────────────────────
export function woman(): BufferGeometry {
  return merge([
    ...[1, -1].map((s) => foot(s * 0.08)),
    // Long skirt/sari — wider, doesn't swing
    cyl(0.12, 0.15, 0.86, 0, 0.07, 0, "#ffffff", LOWER, 0, 10),
    // Dupatta / pallu hanging over shoulder
    cyl(0.038, 0.032, 0.60, 0.1, 0.92, 0.0, "#ffffff", LOWER, 0, 6),
    // Torso
    cyl(0.13, 0.15, 0.52, 0, HIP_Y - 0.02, 0, "#ffffff", TOP, 0, 10),
    ...arms(0.14),
    ...head(true),
  ]);
}

// ── 3. Older man — kurta-pyjama, slight stoop ─────────────────────────────────
export function olderMan(): BufferGeometry {
  const hY = HIP_Y - 0.05;
  const sY = 1.36;
  return merge([
    ...[1, -1].flatMap((s) => [
      cyl(0.062, 0.070, hY - 0.05, s * 0.09, 0.05, 0, "#ffffff", LOWER, s, 8),
      foot(s * 0.09),
    ]),
    // Kurta — wider, slight forward tilt handled by z offset
    cyl(0.14, 0.17, 0.52, 0, hY, 0.02, "#ffffff", TOP, 0, 10),
    // Arms — shorter reach (stooped)
    ...[1, -1].flatMap((side) => [
      cyl(0.036, 0.042, 0.22, side * 0.23, sY - 0.22, 0.02, "#ffffff", TOP, side * 2, 8),
      cyl(0.030, 0.036, 0.36, side * 0.23, sY - 0.58, 0.02, "#ffffff", SKIN, side * 2, 8),
    ]),
    // Stooped head (y translated down, z forward)
    cyl(0.045, 0.048, 0.07, 0, 1.38, 0.03, "#ffffff", SKIN),
    sph(0.108, 0, 1.44, 0.04, "#ffffff", SKIN),
    sph(0.112, 0, 1.52, 0.05, HAIR_GREY, FIXED, 10, 4),
  ]);
}

// ── 4. Older woman — sari, stooped ───────────────────────────────────────────
export function olderWoman(): BufferGeometry {
  return merge([
    ...[1, -1].map((s) => foot(s * 0.08)),
    cyl(0.11, 0.14, 0.84, 0, 0.07, 0.03, "#ffffff", LOWER, 0, 10),
    cyl(0.035, 0.030, 0.55, 0.09, 0.92, 0.03, "#ffffff", LOWER, 0, 6),
    cyl(0.13, 0.145, 0.50, 0, HIP_Y - 0.03, 0.03, "#ffffff", TOP, 0, 10),
    ...[1, -1].flatMap((side) => [
      cyl(0.034, 0.040, 0.14, side * 0.22, 1.36 - 0.14, 0.03, "#ffffff", TOP, side * 2, 8),
      cyl(0.028, 0.034, 0.40, side * 0.22, 1.36 - 0.54, 0.03, "#ffffff", SKIN, side * 2, 8),
    ]),
    cyl(0.042, 0.045, 0.07, 0, 1.36, 0.04, "#ffffff", SKIN),
    sph(0.105, 0, 1.42, 0.05, "#ffffff", SKIN),
    sph(0.110, 0, 1.49, 0.06, HAIR_GREY, FIXED, 10, 4),
  ]);
}

// ── 5. Teen — school uniform, slightly taller ─────────────────────────────────
const SCHOOL_SHIRT = "#e8e8e8";
const SCHOOL_TROUSER = "#1e3a6a";

export function teen(): BufferGeometry {
  const sc = 1.06;
  const hY = HIP_Y * sc, sY = SHOULDER_Y * sc;
  return merge([
    ...[1, -1].flatMap((s) => [
      cyl(0.062, 0.070, hY - 0.06, s * 0.09, 0.06, 0, SCHOOL_TROUSER, FIXED, s, 8),
      foot(s * 0.09),
    ]),
    cyl(0.13, 0.155, 0.56, 0, hY - 0.02, 0, SCHOOL_SHIRT, FIXED, 0, 10),
    ...[1, -1].flatMap((side) => [
      cyl(0.036, 0.042, 0.26, side * 0.235, sY - 0.26, 0, SCHOOL_SHIRT, FIXED, side * 2, 8),
      cyl(0.030, 0.036, 0.34, side * 0.235, sY - 0.60, 0, "#ffffff", SKIN, side * 2, 8),
    ]),
    cyl(0.044, 0.047, 0.08, 0, sY - 0.06, 0, "#ffffff", SKIN),
    sph(0.112, 0, sY, 0, "#ffffff", SKIN),
    sph(0.116, 0, sY + 0.19, 0.01, HAIR_DARK, FIXED, 10, 4),
  ]);
}

// ── 6. Child — small, bright clothes ─────────────────────────────────────────
export function child(): BufferGeometry {
  const sc = 0.72;
  const hY = HIP_Y * sc, sY = SHOULDER_Y * sc;
  return merge([
    ...[1, -1].flatMap((s) => [
      cyl(0.052, 0.060, hY - 0.05, s * 0.08, 0.05, 0, "#ffffff", LOWER, s, 8),
      foot(s * 0.08),
    ]),
    cyl(0.11, 0.135, 0.46, 0, hY - 0.02, 0, "#ffffff", TOP, 0, 10),
    ...[1, -1].flatMap((side) => [
      cyl(0.030, 0.036, 0.20, side * 0.20, sY - 0.20, 0, "#ffffff", TOP, side * 2, 8),
      cyl(0.025, 0.030, 0.28, side * 0.20, sY - 0.48, 0, "#ffffff", SKIN, side * 2, 8),
    ]),
    cyl(0.038, 0.040, 0.07, 0, sY - 0.05, 0, "#ffffff", SKIN),
    sph(0.096, 0, sY, 0, "#ffffff", SKIN),
    sph(0.100, 0, sY + 0.17, 0.01, HAIR_DARK, FIXED, 10, 4),
  ]);
}

// ── Animals ───────────────────────────────────────────────────────────────────

const DOG_COLOR = "#b8956a";
const DOG_DARK  = "#7a5a3a";

export function strayDog(): BufferGeometry {
  return merge([
    cyl(0.095, 0.10, 0.60, 0, 0.32, 0, DOG_COLOR, FIXED, 0, 10),    // body
    cyl(0.065, 0.055, 0.30, 0, 0.42, -0.42, DOG_COLOR, FIXED, 0, 8), // neck
    sph(0.11, 0, 0.56, -0.52, DOG_COLOR, FIXED, 10, 7),              // head
    ...([-0.1, 0.1] as const).map((ex) =>
      cyl(0.028, 0.025, 0.14, ex, 0.42, -0.52, DOG_DARK, FIXED, 0, 6)), // floppy ears
    ...[-0.18, 0.18].flatMap((x) =>
      [-0.22, 0.22].map((z) =>
        cyl(0.038, 0.042, 0.32, x, 0, z, DOG_COLOR, FIXED, x < 0 ? 1 : -1, 8))), // legs
    cyl(0.025, 0.020, 0.30, 0.3, 0.56, 0.35, DOG_DARK, FIXED, 0, 6), // tail
  ]);
}

export function cow(): BufferGeometry {
  const COW = "#d4cab8", DARK = "#5a5048";
  return merge([
    cyl(0.42, 0.45, 0.70, 0, 0.60, 0, COW, FIXED, 0, 12),   // body
    cyl(0.20, 0.18, 0.50, 0, 0.75, -0.80, COW, FIXED, 0, 10), // neck
    sph(0.26, 0, 0.90, -0.98, COW, FIXED, 12, 8),             // head
    // Horns
    cyl(0.025, 0.012, 0.32, -0.18, 1.30, -0.76, "#e8e0c8", FIXED, 0, 6),
    cyl(0.025, 0.012, 0.32,  0.18, 1.30, -0.76, "#e8e0c8", FIXED, 0, 6),
    // Ears
    sph(0.055, -0.30, 1.20, -0.80, COW, FIXED, 8, 5),
    sph(0.055,  0.30, 1.20, -0.80, COW, FIXED, 8, 5),
    // Legs (sitting posture)
    ...[-0.3, 0.3].flatMap((x) =>
      [-0.4, 0.4].map((z) =>
        cyl(0.075, 0.085, 0.50, x, 0, z, DARK, FIXED, 0, 8))),
    // Tail
    cyl(0.025, 0.020, 0.40, 0.3, 0.9, 0.78, DARK, FIXED, 0, 6),
  ]);
}

export function pigeon(): BufferGeometry {
  const GREY = "#9a9a9a", WING = "#7a7a7a";
  return merge([
    cyl(0.055, 0.065, 0.26, 0, 0.14, 0, GREY, FIXED, 0, 10),
    sph(0.055, 0, 0.26, -0.16, GREY, FIXED, 8, 6),
    box(0.30, 0.055, 0.20, -0.22, 0.20, 0, WING, FIXED),
    box(0.30, 0.055, 0.20,  0.22, 0.20, 0, WING, FIXED),
    box(0.04, 0.12, 0.04, 0, 0, -0.14, "#c08060", FIXED),
  ]);
}

export const CHARACTER_MODELS: Record<string, () => BufferGeometry> = {
  man, woman, olderMan, olderWoman, teen, child,
  strayDog, cow, pigeon,
};
