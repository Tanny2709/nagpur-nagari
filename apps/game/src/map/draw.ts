// Draws the city map on a 2D canvas, for both the minimap (centred on the player, turned with
// the camera) and the pause map (north up, panned and zoomed). Road paths are built once per
// cell and class, and only the cells in view are drawn.

import { allLabels, type CityMap, MAP_CELL_M, ROAD_CLASSES, type RoadClass } from "./cityMap";
import type { Route } from "./route";

export interface MapView {
  /** Centre of the view, game metres. */
  x: number;
  z: number;
  /** Pixels per metre. */
  scale: number;
  /** Turn of the map (radians, clockwise on screen); 0 is north up. */
  rot: number;
  /** Canvas size in CSS pixels. */
  w: number;
  h: number;
}

export const MAP_COLOURS = {
  ground: "#2a2c2f",
  park: "#33492f",
  water: "#2c5470",
  /** Not orange: that's the Metro's Orange Line. */
  route: "#e040fb",
  player: "#ffffff",
};

const ROAD_STYLE: Record<RoadClass, { colour: string; widthM: number; minPx: number; minScale: number }> = {
  service: { colour: "#44484d", widthM: 5, minPx: 1, minScale: 0.35 },
  minor: { colour: "#666b71", widthM: 8, minPx: 1.2, minScale: 0.12 },
  mid: { colour: "#a2a6ab", widthM: 12, minPx: 1.8, minScale: 0 },
  major: { colour: "#e0b25a", widthM: 16, minPx: 2.4, minScale: 0 },
};

const paths = new WeakMap<CityMap, { cells: Map<string, Partial<Record<RoadClass, Path2D>>>; water?: Path2D; park?: Path2D; metro?: Path2D[] }>();

function cache(map: CityMap) {
  let c = paths.get(map);
  if (!c) paths.set(map, (c = { cells: new Map() }));
  return c;
}

function ringsPath(rings: number[][]) {
  const p = new Path2D();
  for (const r of rings) {
    p.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
    p.closePath();
  }
  return p;
}

function linesPath(lines: number[][]) {
  const p = new Path2D();
  for (const l of lines) {
    p.moveTo(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
  }
  return p;
}

/** Map position (game x, z) of a point on the canvas. */
export function toWorld(v: MapView, px: number, py: number): [number, number] {
  const dx = (px - v.w / 2) / v.scale;
  const dy = (py - v.h / 2) / v.scale;
  const c = Math.cos(-v.rot),
    s = Math.sin(-v.rot);
  return [v.x + dx * c - dy * s, v.z + dx * s + dy * c];
}

/** Canvas position of a game point. */
export function toScreen(v: MapView, x: number, z: number): [number, number] {
  const dx = (x - v.x) * v.scale;
  const dy = (z - v.z) * v.scale;
  const c = Math.cos(v.rot),
    s = Math.sin(v.rot);
  return [v.w / 2 + dx * c - dy * s, v.h / 2 + dx * s + dy * c];
}

export interface DrawOptions {
  route?: Route;
  /** How far along the route the player is (m): the part behind isn't drawn. */
  routeFrom?: number;
  target?: { x: number; z: number };
  player?: { x: number; z: number; heading: number };
  labels?: boolean;
}

export function drawMap(ctx: CanvasRenderingContext2D, map: CityMap, v: MapView, o: DrawOptions = {}) {
  const c = cache(map);
  ctx.save();
  ctx.fillStyle = MAP_COLOURS.ground;
  ctx.fillRect(0, 0, v.w, v.h);

  // World transform: metres in, pixels out.
  ctx.translate(v.w / 2, v.h / 2);
  ctx.rotate(v.rot);
  ctx.scale(v.scale, v.scale);
  ctx.translate(-v.x, -v.z);

  c.park ??= ringsPath(map.park);
  c.water ??= ringsPath(map.water);
  ctx.fillStyle = MAP_COLOURS.park;
  ctx.fill(c.park, "evenodd");
  ctx.fillStyle = MAP_COLOURS.water;
  ctx.fill(c.water, "evenodd");

  // Cells within the view's circumcircle (plus one, for roads whose middle is just outside).
  const reach = Math.hypot(v.w, v.h) / 2 / v.scale;
  const [i0, i1] = [Math.floor((v.x - reach) / MAP_CELL_M) - 1, Math.floor((v.x + reach) / MAP_CELL_M) + 1];
  const [j0, j1] = [Math.floor((v.z - reach) / MAP_CELL_M) - 1, Math.floor((v.z + reach) / MAP_CELL_M) + 1];
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const cls of ROAD_CLASSES) {
    const st = ROAD_STYLE[cls];
    if (v.scale < st.minScale) continue;
    ctx.strokeStyle = st.colour;
    ctx.lineWidth = Math.max(st.widthM, st.minPx / v.scale);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const key = `${i},${j}`;
        const cell = map.cells.get(key);
        if (!cell || !cell[cls].length) continue;
        let byClass = c.cells.get(key);
        if (!byClass) c.cells.set(key, (byClass = {}));
        const p = (byClass[cls] ??= linesPath(cell[cls]));
        ctx.stroke(p);
      }
  }

  c.metro ??= map.metro.map((m) => linesPath([m.pts]));
  ctx.lineWidth = Math.max(3, 2.5 / v.scale);
  map.metro.forEach((m, k) => {
    ctx.strokeStyle = m.colour;
    ctx.stroke(c.metro![k]);
  });

  if (o.route) {
    const p = new Path2D();
    const pts = o.route.points;
    const from = o.routeFrom ?? 0;
    let started = false;
    for (let k = 0; k < pts.length; k++) {
      if (k + 1 < pts.length && o.route.along[k + 1] < from) continue;
      if (!started) {
        p.moveTo(pts[k][0], pts[k][1]);
        started = true;
      } else p.lineTo(pts[k][0], pts[k][1]);
    }
    ctx.strokeStyle = "rgb(0 0 0 / 0.5)";
    ctx.lineWidth = Math.max(10, 7 / v.scale);
    ctx.stroke(p);
    ctx.strokeStyle = MAP_COLOURS.route;
    ctx.lineWidth = Math.max(6, 4 / v.scale);
    ctx.stroke(p);
  }
  ctx.restore();

  // Screen-space marks: labels, the waypoint and the player stay the same size at any zoom.
  if (o.labels) drawLabels(ctx, map, v);
  if (o.target) {
    const [x, y] = clampToView(v, ...toScreen(v, o.target.x, o.target.z));
    ctx.fillStyle = MAP_COLOURS.route;
    ctx.strokeStyle = "#1b1410";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y - 14, 7, Math.PI * 0.8, Math.PI * 0.2, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (o.player) {
    const [x, y] = toScreen(v, o.player.x, o.player.z);
    // heading 0 faces +z (south, screen down when north up).
    const a = v.rot - o.player.heading + Math.PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 7);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-6.5, 7);
    ctx.closePath();
    ctx.fillStyle = MAP_COLOURS.player;
    ctx.strokeStyle = "#1b1410";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

/** Keeps a mark inside the view (the waypoint, when it's off the minimap). */
function clampToView(v: MapView, x: number, y: number): [number, number] {
  const m = 12;
  return [Math.max(m, Math.min(v.w - m, x)), Math.max(m + 14, Math.min(v.h - m, y))];
}

function drawLabels(ctx: CanvasRenderingContext2D, map: CityMap, v: MapView) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const placed: [number, number, number, number][] = [];
  // Bigger things first, so they win when labels would overlap.
  const order = { area: 0, landmark: 1, water: 2, station: 3, park: 4 } as const;
  const labels = allLabels(map).sort((a, b) => order[a.kind] - order[b.kind]);
  for (const l of labels) {
    if ((l.kind === "park" && v.scale < 0.25) || (l.kind === "station" && v.scale < 0.15)) continue;
    const [x, y] = toScreen(v, l.x, l.z);
    if (x < -50 || y < -20 || x > v.w + 50 || y > v.h + 20) continue;
    const text = l.kind === "area" ? l.name.toUpperCase() : l.name;
    ctx.font = l.kind === "area" ? "700 13px system-ui, sans-serif" : l.kind === "landmark" ? "700 12px system-ui, sans-serif" : "italic 12px system-ui, sans-serif";
    const w = ctx.measureText(text).width + 6;
    const box: [number, number, number, number] = [x - w / 2, y - 9, x + w / 2, y + 9];
    if (placed.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) continue;
    placed.push(box);
    if (l.kind === "station" || l.kind === "landmark") {
      ctx.fillStyle = l.kind === "station" ? "#fff" : "#ff8c1a";
      ctx.beginPath();
      ctx.arc(x, y - 12, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgb(0 0 0 / 0.7)";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = l.kind === "water" ? "#9fd0f0" : l.kind === "park" ? "#a8d49a" : l.kind === "area" ? "#f4ead8" : "#fff";
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

/** The camera's facing on the ground (unit x, z), kept by Game.tsx: the minimap turns with it. */
export const cameraDir = { x: 0, z: -1 };
