// Road markings as thin quads draped on the road surface.
// Left-hand traffic: lanes in the way's direction are on the LEFT of the centreline.

import type { XY } from "../geo.ts";
import { offsetPolyline, pointAt, slicePolyline } from "../geom/poly.ts";
import { type MaterialName, type TileSink, toGame } from "../mesh.ts";
import type { Terrain } from "../terrain.ts";
import { cumulative, type RoadEdge, type RoadNetwork, setbacks } from "./network.ts";
import { liftAt } from "./surfaces.ts";

const LINE_W = 0.15;
const DASH = 3; // metres painted
const GAP = 4.5; // metres gap
const MARK_DY = 0.03; // above the road surface
const ZEBRA_LEN = 3; // along the road
const ZEBRA_STRIPE = 0.5; // across the road
const STOP_LINE_W = 0.4;

/** Lateral offset of the centre of lane k (0 = kerb lane) in a direction; + = left of the way. */
export function laneOffset(e: RoadEdge, dir: 1 | -1, k: number): number {
  const { lanesFwd: nf, lanesBwd: nb, laneWidth: w, median } = e.p;
  if (nb === 0) return (nf / 2 - k - 0.5) * w; // one-way: kerb lane on the left
  const n = dir === 1 ? nf : nb;
  const o = median / 2 + (n - k - 0.5) * w;
  return dir === 1 ? o : -o;
}

/** A junction with traffic signals: tagged at the node or on an approach within 30 m. */
export function isSignalJunction(net: RoadNetwork, nodeId: number): boolean {
  const n = net.nodes.get(nodeId)!;
  const drivable = n.edges.filter((i) => net.edges[i].p.drivable);
  if (drivable.length < 3) return false;
  if (n.signal) return true;
  for (const ei of drivable) {
    const e = net.edges[ei];
    const cum = cumulative(e.pts);
    const ids = e.from === nodeId ? e.nodeIds : [...e.nodeIds].reverse();
    const s = e.from === nodeId ? cum : cum.map((c) => e.length - c).reverse();
    for (let k = 1; k < ids.length; k++) {
      if (s[k] > 30) break;
      const t = net.signalNodes.has(ids[k]);
      if (t) return true;
    }
  }
  return false;
}

export function emitMarkings(sink: TileSink, terrain: Terrain, net: RoadNetwork) {
  for (const e of net.edges) {
    if (!e.p.drivable || e.p.markings === "none") continue;
    const cum = cumulative(e.pts);
    const [sb0, sb1] = setbacks(net, e);
    const s0 = sb0 + 0.5;
    const s1 = e.length - sb1 - 0.5;
    if (s1 - s0 < 2) continue;
    const white: MaterialName = e.p.markings === "faded" ? "marking_faded" : "marking";
    const { lanesFwd: nf, lanesBwd: nb, laneWidth: w, median, width } = e.p;

    const lines: { off: number; dashed: boolean; mat: MaterialName }[] = [];
    if (nb === 0) {
      for (let k = 1; k < nf; k++) lines.push({ off: (nf / 2 - k) * w, dashed: true, mat: white });
    } else {
      if (median === 0) lines.push({ off: 0, dashed: true, mat: white });
      for (let k = 1; k < nf; k++) lines.push({ off: median / 2 + k * w, dashed: true, mat: white });
      for (let k = 1; k < nb; k++) lines.push({ off: -(median / 2 + k * w), dashed: true, mat: white });
    }
    if (e.p.markings === "full") {
      lines.push({ off: width / 2 - 0.3, dashed: false, mat: white });
      lines.push({ off: -(width / 2 - 0.3), dashed: false, mat: white });
    }

    for (const ln of lines) {
      if (ln.dashed) {
        for (let s = s0; s < s1; s += DASH + GAP) stripe(sink, terrain, e, cum, ln.off, s, Math.min(s + DASH, s1), LINE_W, ln.mat);
      } else stripe(sink, terrain, e, cum, ln.off, s0, s1, LINE_W, ln.mat);
    }
  }

  // Zebra crossings and stop lines on every approach to a signalled junction.
  for (const [id] of net.nodes) {
    if (!isSignalJunction(net, id)) continue;
    const n = net.nodes.get(id)!;
    for (const ei of n.edges) {
      const e = net.edges[ei];
      if (!e.p.drivable) continue;
      const cum = cumulative(e.pts);
      const [sb0, sb1] = setbacks(net, e);
      const atStart = e.from === id;
      const sb = atStart ? sb0 : sb1;
      if (e.length < sb + ZEBRA_LEN + 8) continue;
      // Arc length measured from the junction.
      const fromJ = (d: number) => (atStart ? d : e.length - d);
      zebra(sink, terrain, e, cum, fromJ(sb + 1), fromJ(sb + 1 + ZEBRA_LEN));
      // Stop line across the lanes arriving at the junction (left of their travel direction).
      const arrivingDir: 1 | -1 = atStart ? -1 : 1;
      const lanes = arrivingDir === 1 ? e.p.lanesFwd : e.p.lanesBwd;
      if (lanes === 0) continue;
      const offs = Array.from({ length: lanes }, (_, k) => laneOffset(e, arrivingDir, k));
      const lo = Math.min(...offs) - w2(e);
      const hi = Math.max(...offs) + w2(e);
      const sStop = fromJ(sb + 1 + ZEBRA_LEN + 1.5);
      stripe(sink, terrain, e, cum, (lo + hi) / 2, sStop - STOP_LINE_W / 2, sStop + STOP_LINE_W / 2, hi - lo, "marking");
    }
  }

  // Mid-block zebra crossings tagged on a road (highway=crossing).
  for (const e of net.edges) {
    if (!e.p.drivable) continue;
    const cum = cumulative(e.pts);
    for (let k = 1; k < e.nodeIds.length - 1; k++) {
      if (!net.crossingNodes.has(e.nodeIds[k])) continue;
      zebra(sink, terrain, e, cum, cum[k] - ZEBRA_LEN / 2, cum[k] + ZEBRA_LEN / 2);
    }
  }
}

const w2 = (e: RoadEdge) => e.p.laneWidth / 2;

function zebra(sink: TileSink, terrain: Terrain, e: RoadEdge, cum: number[], sa: number, sb: number) {
  const [s0, s1] = sa < sb ? [sa, sb] : [sb, sa];
  const half = e.p.width / 2 - 0.4;
  for (let o = -half + ZEBRA_STRIPE / 2; o <= half; o += ZEBRA_STRIPE * 2) stripe(sink, terrain, e, cum, o, s0, s1, ZEBRA_STRIPE, "marking");
}

/** A painted band along an edge at lateral offset `off`, from s0 to s1, `w` wide. */
function stripe(sink: TileSink, terrain: Terrain, e: RoadEdge, cum: number[], off: number, s0: number, s1: number, w: number, mat: MaterialName) {
  const [a, b] = s0 < s1 ? [s0, s1] : [s1, s0];
  const centre = slicePolyline(e.pts, Math.max(0, a), Math.min(e.length, b));
  if (centre.length < 2) return;
  // Short stripes (zebra, stop lines) are straight; long lines follow the road.
  const line = offsetPolyline(centre, off);
  const L = offsetPolyline(line, w / 2);
  const R = offsetPolyline(line, -w / 2);
  const mid = pointAt(line, 0).p;
  const bld = sink.at(mid, mat);
  if (!bld) return;
  let s = a;
  for (let k = 0; k < line.length - 1; k++) {
    const segLen = Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
    const h0 = height(terrain, e, cum, s, L[k], R[k]);
    const h1 = height(terrain, e, cum, s + segLen, L[k + 1], R[k + 1]);
    const v = [
      bld.vertex(...toGame(L[k][0], L[k][1], h0)),
      bld.vertex(...toGame(R[k][0], R[k][1], h0)),
      bld.vertex(...toGame(R[k + 1][0], R[k + 1][1], h1)),
      bld.vertex(...toGame(L[k + 1][0], L[k + 1][1], h1)),
    ];
    bld.triUp(v[0], v[1], v[2]);
    bld.triUp(v[0], v[2], v[3]);
    s += segLen;
  }
}

function height(terrain: Terrain, e: RoadEdge, cum: number[], s: number, l: XY, r: XY) {
  const mx = (l[0] + r[0]) / 2;
  const my = (l[1] + r[1]) / 2;
  return terrain.roadAt(mx, my) + liftAt(e, s, cum) + MARK_DY;
}
