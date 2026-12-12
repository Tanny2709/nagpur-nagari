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
}

export const QUALITY: Record<Quality, QualityPreset> = {
  low: { label: "Low (older phones)", dpr: 1, antialias: false, fogFar: 450, surfaceDetail: false, treeStride: 2, traffic: 70, people: 60 },
  medium: { label: "Medium (phones)", dpr: [1, 1.25], antialias: false, fogFar: 600, surfaceDetail: true, treeStride: 1, traffic: 120, people: 120 },
  high: { label: "High (laptops)", dpr: [1, 1.75], antialias: true, fogFar: 750, surfaceDetail: true, treeStride: 1, traffic: 180, people: 200 },
};

export const QUALITY_ORDER: Quality[] = ["low", "medium", "high"];
