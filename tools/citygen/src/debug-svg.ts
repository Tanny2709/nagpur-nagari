// Top-down debug overlay: generated surfaces with OSM road centrelines drawn on top in red.
// `pnpm citygen --area m1 --debug` writes data/debug/<area>-overlay.svg.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Area } from "./areas.ts";
import type { BuildResult } from "./build.ts";
import { REPO_ROOT } from "./fetch.ts";
import { type Region, toPolygons } from "./geom/poly.ts";
import { isRaised } from "./roads/network.ts";

export function writeDebugSvg(area: Area, r: BuildResult): string {
  const { minX, maxX, minY, maxY } = area.rect;
  const W = maxX - minX;
  const H = maxY - minY;
  // SVG y grows downward: flip north.
  const P = (x: number, y: number) => `${(x - minX).toFixed(2)},${(maxY - y).toFixed(2)}`;
  const path = (reg: Region) =>
    toPolygons(reg)
      .map((p) => [p.outer, ...p.holes].map((ring) => `M${ring.map(([x, y]) => P(x, y)).join("L")}Z`).join(""))
      .join("");

  const parts: string[] = [];
  parts.push(`<rect width="${W}" height="${H}" fill="#d9ccb0"/>`);
  parts.push(`<path d="${path(r.regions.footpath)}" fill="#b3a691" fill-rule="evenodd"/>`);
  parts.push(`<path d="${path(r.regions.carriageway)}" fill="#3f3d3b" fill-rule="evenodd"/>`);
  parts.push(`<path d="${path(r.regions.median)}" fill="#6c7a4a" fill-rule="evenodd"/>`);
  for (const e of r.net.edges) {
    if (!isRaised(e) || !e.p.drivable) continue;
    parts.push(`<polyline points="${e.pts.map(([x, y]) => P(x, y)).join(" ")}" fill="none" stroke="#8a7fb0" stroke-opacity="0.85" stroke-width="${e.p.width}"/>`);
  }
  // Lane centrelines from the lane graph, forward lanes blue, backward green.
  for (const lane of r.graph.lanes) {
    const e = r.graph.edges[lane.edge];
    const pts = e.pts.map(([x, , z]) => [x, -z] as [number, number]);
    parts.push(`<polyline points="${offset(pts, lane.offset).map(([x, y]) => P(x, y)).join(" ")}" fill="none" stroke="${lane.dir === 1 ? "#4aa3ff" : "#5fd35f"}" stroke-width="0.25" stroke-opacity="0.8"/>`);
  }
  // OSM centrelines (truth) on top.
  for (const e of r.net.edges) {
    parts.push(`<polyline points="${e.pts.map(([x, y]) => P(x, y)).join(" ")}" fill="none" stroke="#ff2d2d" stroke-width="0.35"/>`);
  }
  for (const s of r.graph.signals) {
    const n = r.net.nodes.get(s.node)!;
    parts.push(`<circle cx="${(n.p[0] - minX).toFixed(2)}" cy="${(maxY - n.p[1]).toFixed(2)}" r="3" fill="none" stroke="#ffd400" stroke-width="1"/>`);
  }
  parts.push(`<circle cx="${-minX}" cy="${maxY}" r="4" fill="#ff8c1a"/>`); // origin: Zero Mile

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}">${parts.join("")}</svg>`;
  const dir = join(REPO_ROOT, "data/debug");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${area.id}-overlay.svg`);
  writeFileSync(file, svg);
  return file;
}

function offset(pts: [number, number][], d: number): [number, number][] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / l) * d, p[1] + (dx / l) * d];
  });
}
