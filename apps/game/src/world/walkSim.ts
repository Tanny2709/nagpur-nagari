// Pedestrians on the citygen walk graph (walkgraph.json): along footpaths and street edges,
// round corners, and over crossings, where they wait for the light (people go when the
// traffic on that road has red) or, at junctions without signals, for a gap in the traffic,
// and after a while step out anyway. Vehicles brake for anyone on a crossing (trafficSim
// Observer.blockers).
//
// Like the traffic, only the streets round the player are peopled: walkers who drift too far
// away come back somewhere out of sight.

import { NearPicker } from "./nearPick";
import { mulberry32 } from "../game/math";
import { isGreen, type RoadGraph } from "./trafficSim";

export interface WalkGraph {
  version: 1;
  nodes: [number, number, number][];
  links: { a: number; b: number; kind: number; pts: [number, number, number][]; edge?: number; node?: number; signal?: boolean }[];
}

export const WalkKind = { footpath: 0, corner: 1, crossing: 2, footway: 3, roadside: 4 } as const;

type P3 = [number, number, number];

/** How much of a link's width people spread over, each side of its middle (m). */
const SPREAD: Record<number, number> = { 0: 0.45, 1: 0.3, 2: 0.9, 3: 0.4, 4: 0.15 };
/** How likely a walker is to be put on each kind of link (per metre). */
const SPAWN_WEIGHT: Record<number, number> = { 0: 1, 1: 0, 2: 0, 3: 0.8, 4: 0.6 };
/** Chance of taking a crossing, relative to 1 for any other way on. */
const CROSS_PREFERENCE = 0.35;
const ACTIVE_M = 160;
/** People are drawn out to this distance, fading (shrinking) over the last PEOPLE_FADE_M. */
export const PEOPLE_DRAW_M = 120;
export const PEOPLE_FADE_M = 20;
/** New walkers appear behind the camera at least this far off, or ahead beyond the draw distance. */
const SPAWN_BEHIND_M = 15;
/** A gap in traffic: no moving vehicle this close to the crossing. */
const GAP_M = 22;

export interface Walker {
  link: number;
  dir: 1 | -1;
  s: number;
  speed: number;
  /** -1..1 across the link (scaled by SPREAD). */
  lateral: number;
  /** Seconds waiting at the kerb, and how long this one will wait before going anyway. */
  wait: number;
  patience: number;
  moving: boolean;
  /** Stride phase (radians) for the walk animation. */
  phase: number;
  /** Model variant (0 man, 1 woman). */
  look: number;
  /** Extra sideways step (m, + left) to get round the player; eases back to 0. */
  dodge: number;
  /** Next link chosen while waiting to take it, and its direction. */
  pending?: { link: number; dir: 1 | -1 };
  /** Seconds left lying on the ground after being shoved (P6), then seconds spent fleeing faster. */
  down: number;
  flee: number;
}

export interface WalkObserver {
  x: number;
  z: number;
  fx: number;
  fz: number;
  /** The player on foot or on the scooter: walkers stop short of them and step round. */
  player?: { x: number; z: number };
}

/** Walkers stop this far short of the player, and step aside up to DODGE_M to get round. */
const PLAYER_CLEAR_M = 1.1;
const DODGE_M = 0.75;
const DODGE_SPEED = 1.2;
/** Half-width of the path a walker needs clear: two people's shoulders. */
const PASSING_M = 0.5;

/** What the walkers need to know about the traffic. */
export interface TrafficView {
  /** The traffic's clock, for the signals. */
  time: number;
  /** True when a moving vehicle is within r of (x, z). */
  movingNear(x: number, z: number, r: number): boolean;
}

export class WalkSim {
  readonly walkers: Walker[] = [];
  private cum: number[][];
  private len: number[];
  private at = new Map<number, number[]>(); // node -> links touching it
  private mid: [number, number][];
  private near: NearPicker;
  /** Crossings at signals: the lanes into the junction from the road crossed. */
  private redFor = new Map<number, { sig: RoadGraph["signals"][number]; lanes: number[] }>();
  private rand: () => number;
  private recycleAt = 0;
  private gapCheck = 0;

  constructor(
    private g: WalkGraph,
    road: RoadGraph | undefined,
    count: number,
    seed = 2,
  ) {
    this.rand = mulberry32(seed);
    this.cum = g.links.map((l) => cumulative(l.pts));
    this.len = this.cum.map((c) => c[c.length - 1]);
    this.mid = g.links.map((l) => {
      const p = l.pts[Math.floor(l.pts.length / 2)];
      return [p[0], p[2]];
    });
    this.near = new NearPicker(this.mid);
    g.links.forEach((l, i) => {
      for (const n of [l.a, l.b]) {
        const list = this.at.get(n) ?? [];
        list.push(i);
        this.at.set(n, list);
      }
    });
    if (road) {
      const sigAt = new Map(road.signals.map((s) => [s.node, s]));
      g.links.forEach((l, i) => {
        if (l.kind !== WalkKind.crossing || !l.signal || l.node === undefined || l.edge === undefined) return;
        const sig = sigAt.get(l.node);
        if (!sig) return;
        // Lanes into the junction from the road crossed, held by the light. A one-way road
        // leaving the junction has none: people there take a gap in what turns into it.
        const lanes = road.lanes
          .filter((ln) => ln.edge === l.edge && ln.to === l.node && sig.phases.some((ph) => ph.lanes.includes(ln.id)))
          .map((ln) => ln.id);
        if (lanes.length) this.redFor.set(i, { sig, lanes });
      });
    }
    for (let i = 0; i < count; i++) {
      const w = this.spawn(undefined);
      if (w) this.walkers.push(w);
    }
  }

  /** A walker on a random footpath (out of the observer's sight, if one is given). */
  private spawn(obs: WalkObserver | undefined, hidden = true): Walker | undefined {
    for (let attempt = 0; attempt < 40; attempt++) {
      // Near the observer when there is one (most of a big city is far off), else anywhere.
      const link = (obs && attempt < 35 ? this.near.pick(obs.x, obs.z, ACTIVE_M, this.rand) : undefined) ?? Math.floor(this.rand() * this.g.links.length);
      const kind = this.g.links[link].kind;
      if (this.rand() * 1.0001 > (SPAWN_WEIGHT[kind] ?? 0)) continue;
      if (this.len[link] < 2) continue;
      if (obs) {
        // Quick reject on the link's middle, before placing anyone on it.
        const [x, z] = this.mid[link];
        if (Math.hypot(x - obs.x, z - obs.z) > ACTIVE_M + this.len[link] / 2 && attempt < 35) continue;
      }
      const w: Walker = {
        link,
        dir: this.rand() < 0.5 ? 1 : -1,
        s: this.rand() * this.len[link],
        speed: 1.05 + 0.45 * this.rand(),
        lateral: this.rand() * 2 - 1,
        wait: 0,
        patience: 0,
        moving: true,
        phase: this.rand() * Math.PI * 2,
        look: this.rand() < 0.45 ? 1 : 0,
        dodge: 0,
        down: 0,
        flee: 0,
      };
      if (obs && hidden) {
        // Never in sight: someone appearing from nothing on screen would give the game away.
        const p = this.scratch;
        this.poseOf(w, p);
        const dx = p.x - obs.x, dz = p.z - obs.z, d = Math.hypot(dx, dz);
        const behind = (dx * obs.fx + dz * obs.fz) / (d || 1) < -0.2;
        if (behind ? d < SPAWN_BEHIND_M : d < PEOPLE_DRAW_M + 5) continue;
        if (d > ACTIVE_M && attempt < 35) continue;
      }
      return w;
    }
    return undefined;
  }

  /** True when the walker may step onto crossing `link` now. */
  private mayCross(w: Walker, link: number, traffic: TrafficView | undefined): boolean {
    const red = this.redFor.get(link);
    if (red && traffic) {
      // Wait for red for the traffic, though one in five gives up after a long wait.
      if (red.lanes.every((ln) => !isGreen(red.sig, ln, traffic.time))) return true;
      return w.wait > w.patience * 3;
    }
    if (!traffic || w.wait > w.patience) return true;
    if (this.gapCheck > 0) return false; // checked a moment ago
    const [x, z] = this.mid[link];
    return !traffic.movingNear(x, z, GAP_M);
  }

  private choose(w: Walker, node: number): { link: number; dir: 1 | -1 } {
    const options = (this.at.get(node) ?? []).filter((i) => i !== w.link);
    if (!options.length) return { link: w.link, dir: w.dir === 1 ? -1 : 1 }; // dead end: turn back
    let total = 0;
    const weights = options.map((i) => (total += this.g.links[i].kind === WalkKind.crossing ? CROSS_PREFERENCE : 1));
    const r = this.rand() * total;
    const link = options[weights.findIndex((c) => r < c)] ?? options[0];
    return { link, dir: this.g.links[link].a === node ? 1 : -1 };
  }

  private placed = false;

  step(dt: number, obs?: WalkObserver, traffic?: TrafficView) {
    this.gapCheck -= dt;
    // First step with an observer: everyone to the streets round them (the city just appeared,
    // so nobody sees them arrive).
    if (obs && !this.placed) {
      this.placed = true;
      for (let i = 0; i < this.walkers.length; i++) {
        const fresh = this.spawn(obs, false);
        if (fresh) this.walkers[i] = { ...fresh, look: this.walkers[i].look };
      }
    }
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      // Shoved over (P6): lie still, then get up and hurry off for a few seconds.
      if (w.down > 0) {
        w.down -= dt;
        w.moving = false;
        if (w.down <= 0) w.flee = 3.5;
        continue;
      }
      if (w.flee > 0) w.flee -= dt;
      if (w.pending) {
        // At the kerb, waiting to cross.
        w.wait += dt;
        if (!this.mayCross(w, w.pending.link, traffic)) {
          w.moving = false;
          continue;
        }
        this.enter(w, w.pending.link, w.pending.dir);
      }
      const side = obs?.player ? this.inTheWay(i, obs.player) : 0;
      if (side) {
        // Someone in the way: pause, and step aside, away from them.
        w.moving = false;
        w.dodge = Math.max(-DODGE_M, Math.min(DODGE_M, w.dodge - side * DODGE_SPEED * dt));
        continue;
      }
      if (w.dodge) w.dodge = Math.sign(w.dodge) * Math.max(0, Math.abs(w.dodge) - 0.25 * dt);
      w.moving = true;
      const pace = (this.g.links[w.link].kind === WalkKind.crossing ? 1.25 : 1) * (w.flee > 0 ? 1.9 : 1);
      w.s += w.dir * w.speed * pace * dt;
      w.phase += w.speed * pace * dt * 5.2;
      const len = this.len[w.link];
      if (w.s >= 0 && w.s <= len) continue;
      // End of the link: on to the next.
      const l = this.g.links[w.link];
      const node = w.dir === 1 ? l.b : l.a;
      const next = this.choose(w, node);
      if (this.g.links[next.link].kind === WalkKind.crossing && next.link !== w.link) {
        w.s = Math.max(0, Math.min(len, w.s));
        w.pending = next;
        w.wait = 0;
        w.patience = 6 + 10 * this.rand();
        w.moving = false;
        continue;
      }
      this.enter(w, next.link, next.dir);
    }
    if (this.gapCheck <= 0) this.gapCheck = 0.25;

    // A few a frame: walkers far from the observer come back nearer, out of sight.
    if (obs && this.walkers.length) {
      for (let k = 0; k < 4; k++) {
        this.recycleAt = (this.recycleAt + 1) % this.walkers.length;
        const w = this.walkers[this.recycleAt];
        const [x, z] = this.mid[w.link];
        if (Math.hypot(x - obs.x, z - obs.z) < ACTIVE_M + 30) continue;
        const fresh = this.spawn(obs);
        if (fresh) this.walkers[this.recycleAt] = { ...fresh, look: w.look }; // the slot keeps its model
      }
    }
  }

  private scratch = { x: 0, y: 0, z: 0, heading: 0 };

  /**
   * When the player stands just ahead of walker i in its path: +1 if they are to the walker's
   * left (so it steps right), -1 if to its right; else 0.
   */
  private inTheWay(i: number, player: { x: number; z: number }): number {
    const p = this.scratch;
    this.pose(i, p);
    const dx = player.x - p.x, dz = player.z - p.z;
    if (Math.abs(dx) > 3 || Math.abs(dz) > 3) return 0;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    const ahead = dx * fx + dz * fz;
    // Left of travel (fx, fz) is (fz, -fx).
    const left = dx * fz - dz * fx;
    if (ahead <= 0 || ahead > PLAYER_CLEAR_M + 0.5 || Math.abs(left) > PASSING_M) return 0;
    return left >= 0 ? 1 : -1;
  }

  private enter(w: Walker, link: number, dir: 1 | -1) {
    w.link = link;
    w.dir = dir;
    w.s = dir === 1 ? 0 : this.len[link];
    w.pending = undefined;
    w.wait = 0;
  }

  /** Position on the ground and heading (radians about +y, 0 = facing -z) of walker i. */
  pose(i: number, out: { x: number; y: number; z: number; heading: number }) {
    this.poseOf(this.walkers[i], out);
  }

  /**
   * Shove over the nearest standing walker ahead of (x, z) facing (fx, fz), within `range` m and a
   * loose cone (P6, non-lethal). Returns their ground position, or undefined if nobody's there.
   */
  knockNear(x: number, z: number, fx: number, fz: number, range: number): { x: number; y: number; z: number } | undefined {
    const p = this.scratch;
    let best = -1;
    let bestD = range;
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if (w.down > 0) continue;
      this.pose(i, p);
      const dx = p.x - x,
        dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d > bestD || d < 0.1) continue;
      if ((dx * fx + dz * fz) / d < 0.3) continue; // roughly in front
      best = i;
      bestD = d;
    }
    if (best < 0) return undefined;
    this.walkers[best].down = 2.8 + this.rand();
    this.walkers[best].flee = 0;
    const out = { x: 0, y: 0, z: 0, heading: 0 };
    this.pose(best, out);
    return out;
  }

  private poseOf(w: Walker, out: { x: number; y: number; z: number; heading: number }) {
    const pts = this.g.links[w.link].pts;
    const cum = this.cum[w.link];
    const s = Math.max(0, Math.min(this.len[w.link], w.s));
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const a = pts[k], b = pts[k + 1];
    const seg = cum[k + 1] - cum[k] || 1;
    const t = (s - cum[k]) / seg;
    let dx = (b[0] - a[0]) / seg, dz = (b[2] - a[2]) / seg;
    if (w.dir === -1) [dx, dz] = [-dx, -dz];
    // Keep to the walker's side of the way (left of travel is (dz, -dx)).
    const off = w.lateral * (SPREAD[this.g.links[w.link].kind] ?? 0.3) + w.dodge;
    out.x = a[0] + (b[0] - a[0]) * t + dz * off;
    out.y = a[1] + (b[1] - a[1]) * t;
    out.z = a[2] + (b[2] - a[2]) * t - dx * off;
    out.heading = Math.atan2(-dx, -dz);
  }

  /** Writes [x, z] pairs of everyone on a crossing (for the traffic to brake for). */
  crossingNow(out: number[]) {
    out.length = 0;
    const p = { x: 0, y: 0, z: 0, heading: 0 };
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      if (w.pending || this.g.links[w.link].kind !== WalkKind.crossing) continue;
      this.pose(i, p);
      out.push(p.x, p.z);
    }
  }
}

function cumulative(pts: P3[]): number[] {
  const c = [0];
  for (let k = 1; k < pts.length; k++) c.push(c[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]));
  return c;
}
