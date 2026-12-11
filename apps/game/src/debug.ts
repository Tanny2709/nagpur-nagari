// Developer switches from the URL, e.g. http://localhost:5173/?debug&traffic=100
//   debug        show the performance panel (also F3 in game)
//   traffic=N    drive N placeholder vehicles on the lane graph (M1 performance test, max 1000)

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);

export const DEBUG_AT_START = params.has("debug");
export const TRAFFIC_COUNT = Math.max(0, Math.min(1000, Number.parseInt(params.get("traffic") ?? "0", 10) || 0));

/**
 * Per-frame budgets for Medium on a mid-range phone (plan R3, R6). CI fails above these
 * (e2e/budget.spec.ts): draw calls and triangles are exact even where frame time isn't.
 */
export const BUDGETS = { drawCalls: 300, triangles: 500_000, geometries: 400, textures: 64 };

export interface RenderStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}
