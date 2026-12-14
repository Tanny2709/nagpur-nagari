// Graphics presets. Medium is the performance target: 30 fps on a mid-range Android phone.
// Auto picks one per device and steps down when it struggles (autoQuality.ts).

import type { Quality } from "./save";

export interface QualityPreset {
  label: string;
  /** Device-pixel-ratio range for the canvas. */
  dpr: number | [number, number];
  antialias: boolean;
  /** Fog end, metres: also how far the city is worth drawing. */
  fogFar: number;
  /** Procedural surface and facade weathering detail (materials.ts). */
  surfaceDetail: boolean;
  /** Share of generated trees drawn: 1 = all, 2 = every other one. */
  treeStride: number;
  /** Vehicles in the street traffic. */
  traffic: number;
  /** People walking the streets. */
  people: number;
  /** Sun casts PCFSoft shadow maps (plan R1). */
  shadows: boolean;
  /** Orthographic shadow camera half-extent in metres (how far shadows reach from the player). */
  shadowDist: number;
  /** Shadow map resolution (each side). */
  shadowMapSize: number;
  /** Post-processing bloom on night lights and signs. */
  bloom: boolean;
  /** Screen-space ambient occlusion (adds corner darkness, costs ~1–2 ms on GPU). */
  ao: boolean;
}

// Agent counts are the biggest frame-rate lever (each vehicle and walker is simulated every frame).
// Kept moderate so the streets feel busy near you without stalling on the large Phase 2 area.
export const QUALITY: Record<Quality, QualityPreset> = {
  low: {
    label: "Low (older phones)", dpr: 1, antialias: false, fogFar: 420,
    surfaceDetail: false, treeStride: 2, traffic: 45, people: 40,
    shadows: false, shadowDist: 0, shadowMapSize: 0, bloom: false, ao: false,
  },
  medium: {
    label: "Medium (phones)", dpr: [1, 1.25], antialias: false, fogFar: 560,
    surfaceDetail: true, treeStride: 1, traffic: 75, people: 75,
    shadows: true, shadowDist: 60, shadowMapSize: 1024, bloom: true, ao: false,
  },
  high: {
    label: "High (laptops)", dpr: [1, 1.5], antialias: true, fogFar: 700,
    surfaceDetail: true, treeStride: 1, traffic: 120, people: 130,
    shadows: true, shadowDist: 120, shadowMapSize: 2048, bloom: true, ao: true,
  },
};

export const QUALITY_ORDER: Quality[] = ["low", "medium", "high"];
