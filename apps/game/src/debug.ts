// Developer switches from the URL, e.g. http://localhost:5173/?debug&traffic=100
//   debug        show the performance panel (also F3 in game)
//   traffic=N    N vehicles in the street traffic instead of the preset's number (0 for none, max 1000)
//   people=N     N pedestrians instead of the preset's number (0 for none, max 1000)
//   at=x,z,b     start on foot at game (x, z), facing compass bearing b degrees (0 north, 90 east)
//   time=H       start the clock at hour H (e.g. 20.5 for 8:30 pm)
//   area=m1      load that citygen area instead of the first built one in config CITY_AREAS
//   quality=Q    play at preset Q (low, medium, high) this time, whatever the saved setting
//   weather=W    keep the weather at W (clear, hazy, cloudy, rain, storm)
//   bench        run the benchmark: starts the game, visits fixed spots, shows a report
//                (clear weather at 17:30 unless weather= or time= say otherwise)

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);

export const DEBUG_AT_START = params.has("debug");
export const BENCH = params.has("bench");
const at = (params.get("at") ?? "").split(",").map(Number);
/** Start position from ?at=, dropped from 40 m so it lands on whatever is there. */
export const START_AT =
  at.length >= 2 && at.slice(0, 2).every(Number.isFinite) ? { x: at[0], y: 40, z: at[1], heading: Math.PI - ((at[2] || 0) * Math.PI) / 180 } : undefined;

const time = Number.parseFloat(params.get("time") ?? "");
export const START_TIME = Number.isFinite(time) ? ((time % 24) + 24) % 24 : BENCH ? 17.5 : undefined;

const traffic = Number.parseInt(params.get("traffic") ?? "", 10);
/** Vehicle count from ?traffic=, overriding the quality preset's. */
export const TRAFFIC_COUNT = Number.isFinite(traffic) ? Math.max(0, Math.min(1000, traffic)) : undefined;
const people = Number.parseInt(params.get("people") ?? "", 10);
/** Pedestrian count from ?people=, overriding the quality preset's. */
export const PEOPLE_COUNT = Number.isFinite(people) ? Math.max(0, Math.min(1000, people)) : undefined;
export const AREA = /^[a-z0-9_-]+$/i.test(params.get("area") ?? "") ? params.get("area")! : undefined;
const quality = params.get("quality");
const w = params.get("weather");
export const WEATHER = w === "clear" || w === "hazy" || w === "cloudy" || w === "rain" || w === "storm" ? w : BENCH ? "clear" : undefined;
export const QUALITY_OVERRIDE = quality === "low" || quality === "medium" || quality === "high" ? quality : undefined;

/**
 * Per-frame budgets for Medium on a mid-range phone (plan R3, R6). CI fails above these
 * (e2e/budget.spec.ts): draw calls and triangles are exact even where frame time isn't.
 */
// R1–R6 additions: PostFX EffectComposer (+2 passes), NearShopInteriors (+4 meshes),
// EscalatorSteps (+2 per station × 24 stations in Phase 2), NextTrainBoard canvas textures,
// 6 body types in Pedestrians, brake-light aBrake attributes, kit-item instanced meshes.
export const BUDGETS = { drawCalls: 450, triangles: 900_000, geometries: 600, textures: 120 };

export interface RenderStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}
