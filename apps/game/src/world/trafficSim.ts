// Street traffic on the citygen lane graph (roadgraph.json): left-hand traffic with a Nagpur-style
// mix of two-wheelers, autos, cars, buses, tempos and cycles.
//
// - Car-following: each vehicle accelerates and brakes with the Intelligent Driver Model (IDM)
//   towards the vehicle ahead, a red light's stop line, a blocked junction or the player.
// - Filtering: "ahead" only counts a vehicle that overlaps sideways. Two-wheelers ride off the
//   lane's centre and, when a wider vehicle holds them up, edge to whichever side has room and
//   slip past it, as they do here.
// - Junctions without signals: wait while cross traffic is in the junction box, then nose in
//   after a few seconds anyway.
// - Spawning: vehicles leaving the map come back on a lane out of the player's view, so nothing
//   pops in on screen.

import { NearPicker } from "./nearPick";
import { mulberry32 } from "../game/math";

export interface RoadGraph {
  version: 1;
  nodes: { id: number; x: number; y: number; z: number; signal: boolean }[];
  edges: { id: number; pts: [number, number, number][]; speedKmh: number; highway?: string; laneWidth?: number }[];
  lanes: { id: number; edge: number; dir: 1 | -1; index: number; offset: number; from: number; to: number }[];
  connections: { from: number; to: number; turn: "straight" | "left" | "right" | "uturn" }[];
  exits: number[];
  /** Bus stops: distance s along a kerb lane (absent before M3). */
  stops?: { lane: number; s: number; kind: "bus"; source?: "osm" | "rule" }[];
  signals: { node: number; cycleS: number; allRedS: number; phases: { lanes: number[]; greenS: number; amberS: number }[] }[];
}

type P3 = [number, number, number];

export type VehicleKind = "bike" | "auto" | "car" | "bus" | "tempo" | "cycle";

interface KindSpec {
  /** Share of vehicles. TODO-VERIFY (plan item 10): a rule-of-thumb mix, not a Nagpur count. */
  share: number;
  length: number;
  width: number;
  /** Top speed, m/s: the vehicle never goes faster than this whatever the road allows. */
  maxSpeed: number;
  accel: number;
  brake: number;
  /** Standstill gap (m) and time headway (s). */
  gap: number;
  headway: number;
  /** Kept to main roads (and anything else only when there is no choice). */
  mainRoadsOnly?: boolean;
}

export const KINDS: Record<VehicleKind, KindSpec> = {
  bike: { share: 0.52, length: 1.9, width: 0.8, maxSpeed: 15, accel: 2.6, brake: 3.5, gap: 0.8, headway: 0.7 },
  auto: { share: 0.13, length: 2.7, width: 1.35, maxSpeed: 11, accel: 1.4, brake: 3, gap: 1.2, headway: 0.9 },
  car: { share: 0.23, length: 4.1, width: 1.75, maxSpeed: 16, accel: 2.0, brake: 3.5, gap: 1.8, headway: 1.1 },
  bus: { share: 0.03, length: 10.5, width: 2.5, maxSpeed: 11, accel: 0.9, brake: 2.5, gap: 2.5, headway: 1.5, mainRoadsOnly: true },
  tempo: { share: 0.04, length: 5.2, width: 2.0, maxSpeed: 12, accel: 1.1, brake: 2.8, gap: 2.0, headway: 1.3, mainRoadsOnly: true },
  cycle: { share: 0.05, length: 1.8, width: 0.6, maxSpeed: 4.5, accel: 1.0, brake: 2.5, gap: 0.8, headway: 0.8 },
};
export const KIND_ORDER = Object.keys(KINDS) as VehicleKind[];
const MAIN_ROADS = new Set(["trunk", "primary", "secondary", "tertiary", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]);
const NARROW = new Set<VehicleKind>(["bike", "cycle"]);
/** How far ahead along their route drivers watch for vehicles, merges and red lights. */
const LOOKAHEAD_M = 60;
/** Seconds of closing speed a rider allows for when checking behind before moving over. */
const MIRROR_S = 2;
/** How far past the lane's edge a filtering two-wheeler rides. */
const FILTER_OVER_LINE_M = 0.25;

/** Spawns stay this far from the player, or behind them and half as far. */
const SPAWN_HIDDEN_M = 260;
/**
 * Traffic is kept within this distance of the player (about the Medium fog's reach): vehicles
 * further away are moved to hidden spots nearer, so the streets around the player stay busy.
 */
const ACTIVE_M = 420;
/** Junctions without signals: how close cross traffic blocks, and how long anyone waits. */
const JUNCTION_BOX_M = 9;
const JUNCTION_PATIENCE_S = 3.5;

/**
 * A lane's path in game coordinates: the edge centreline shifted sideways by the lane offset
 * (+ = left of the edge's from->to direction), reversed for lanes running the other way.
 */
export function lanePath(edgePts: P3[], offset: number, dir: 1 | -1): P3[] {
  const out = edgePts.map((p, i): P3 => {
    const a = edgePts[Math.max(0, i - 1)];
    const b = edgePts[Math.min(edgePts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    // Game axes: x east, z = -north. Left of travel (dx, dz) is (dz, -dx).
    return [p[0] + (dz / l) * offset, p[1], p[2] - (dx / l) * offset];
  });
  return dir === 1 ? out : out.reverse();
}

/** True when the signal lets this lane go at time t (seconds). Lanes not in any phase always go. */
export function isGreen(sig: RoadGraph["signals"][number], lane: number, t: number): boolean {
  let s = t % sig.cycleS;
  for (const ph of sig.phases) {
    const span = ph.greenS + ph.amberS + sig.allRedS;
    if (s < span) return ph.lanes.includes(lane) ? s < ph.greenS : !sig.phases.some((p) => p.lanes.includes(lane));
    s -= span;
  }
  return !sig.phases.some((p) => p.lanes.includes(lane));
}

/** IDM acceleration for speed v, desired speed v0, gap to the obstacle and closing speed dv. */
export function idm(k: KindSpec, v: number, v0: number, gap: number, dv: number): number {
  const free = 1 - (v / Math.max(v0, 0.1)) ** 4;
  if (!Number.isFinite(gap)) return k.accel * free;
  const want = k.gap + Math.max(0, v * k.headway + (v * dv) / (2 * Math.sqrt(k.accel * k.brake)));
  return k.accel * (free - (want / Math.max(gap, 0.05)) ** 2);
}

export interface Vehicle {
  kind: VehicleKind;
  lane: number;
  /** Where the vehicle is going after this lane, and the lanes after that (planned ahead). */
  nextLane: number | undefined;
  later: number[];
  /** Polyline being driven: the junction crossing into this lane, then the lane. */
  path: P3[];
  /** Cumulative distance at each point of path. */
  cum: number[];
  /** Distance along path, and the segment it is on. */
  s: number;
  seg: number;
  speed: number;
  /** The speed this driver likes on this road. */
  desired: number;
  /** Sideways offset from the lane's centre (+ = left), and where it is easing to. */
  lateral: number;
  lateralGoal: number;
  /** Seconds held up behind something it can't pass (two-wheelers then look for a gap). */
  blocked: number;
  /** Seconds waiting to enter a junction without signals. */
  waiting: number;
  /** Lane it came from, while still crossing a junction (for the junction rule). */
  crossingFrom: number | undefined;
  /** A stop ahead on this lane (bus stop, or an auto dropping someone off): path distance. */
  stopAt: number | undefined;
  /** Seconds it will wait there, and whether it has pulled in. */
  dwellFor: number;
  dwelling: boolean;
  /** Honking: seconds held up, how long this driver puts up with it, rest until the next toot. */
  stuck: number;
  patience: number;
  honkIn: number;
  /** Stopped at a red light, or in the queue behind one (nobody honks at that). */
  queuedAtRed: boolean;
}

/** What a vehicle is braking for. */
const enum Cause {
  none,
  vehicle,
  red,
  junction,
  player,
  person,
  stop,
}

/** A horn sounded this step. */
export interface Honk {
  vehicle: number;
  kind: VehicleKind;
  beeps: number;
  long: boolean;
}

const HONK_REST_S = 6;

/** What the traffic should avoid and hide spawns from: the player and where they are looking. */
export interface Observer {
  x: number;
  z: number;
  /** Unit vector of the camera's view on the ground. */
  fx: number;
  fz: number;
  /** The player as an obstacle (absent when they shouldn't block, e.g. not loaded yet). */
  obstacle?: { radius: number };
  /** [x, z] pairs of people on crossings, braked for like the player. */
  blockers?: number[];
}

/** Radius of a person on a crossing, for braking. */
const PERSON_RADIUS_M = 0.35;
/** Chance an auto pulls over somewhere along a main-road lane it drives. */
const AUTO_STOP_CHANCE = 0.2;

export class TrafficSim {
  readonly vehicles: Vehicle[] = [];
  /** Horns sounded during the last step. */
  readonly honks: Honk[] = [];
  private paths: P3[][];
  private near: NearPicker;
  private laneLen: number[];
  private next = new Map<number, number[]>();
  private signalAt = new Map<number, RoadGraph["signals"][number]>();
  private onLane = new Map<number, Vehicle[]>();
  private incoming = new Map<number, [Vehicle, number][]>();
  private stopsOn = new Map<number, number[]>();
  /** Each vehicle's index this step (for merge priority), and vehicles crossing each junction. */
  private order = new Map<Vehicle, number>();
  private crossing = new Map<number, Vehicle[]>();
  private rand: () => number;
  time = 0;

  constructor(
    private g: RoadGraph,
    count: number,
    seed = 1,
  ) {
    this.rand = mulberry32(seed);
    this.paths = g.lanes.map((l) => lanePath(g.edges[l.edge].pts, l.offset, l.dir));
    this.laneLen = this.paths.map((p) => cumulative(p).at(-1)!);
    this.near = new NearPicker(this.paths.map((p) => [p[p.length >> 1][0], p[p.length >> 1][2]] as const));
    for (const c of g.connections) {
      const list = this.next.get(c.from) ?? [];
      list.push(c.to);
      this.next.set(c.from, list);
    }
    for (const s of g.signals) this.signalAt.set(s.node, s);
    for (const st of g.stops ?? []) {
      const list = this.stopsOn.get(st.lane) ?? [];
      list.push(st.s);
      this.stopsOn.set(st.lane, list.sort((a, b) => a - b));
    }
    // Kinds in proportion, shuffled.
    for (let i = 0; i < count; i++) {
      const kind = this.pickKind();
      const v = this.spawn(kind, undefined);
      if (v) this.vehicles.push(v);
    }
  }

  private pickKind(): VehicleKind {
    let r = this.rand();
    for (const k of KIND_ORDER) {
      r -= KINDS[k].share;
      if (r < 0) return k;
    }
    return "car";
  }

  private isMain(lane: number) {
    const e = this.g.edges[this.g.lanes[lane].edge];
    return e.highway ? MAIN_ROADS.has(e.highway) : e.speedKmh >= 30;
  }

  private laneWidth(lane: number) {
    return this.g.edges[this.g.lanes[lane].edge].laneWidth ?? 3.2;
  }

  /** A new vehicle on a random lane with room, out of the observer's sight if one is given. */
  private spawn(kind: VehicleKind, obs: Observer | undefined): Vehicle | undefined {
    const spec = KINDS[kind];
    for (let attempt = 0; attempt < 60; attempt++) {
      // Near the player when there is one (most of a big city is far off), else anywhere.
      const lane = (obs && attempt < 50 ? this.near.pick(obs.x, obs.z, ACTIVE_M, this.rand) : undefined) ?? Math.floor(this.rand() * this.g.lanes.length);
      if (spec.mainRoadsOnly && !this.isMain(lane) && attempt < 45) continue;
      const path = this.paths[lane];
      const cum = cumulative(path);
      const len = cum[cum.length - 1];
      if (len < spec.length + 4) continue;
      const s = spec.length / 2 + this.rand() * (len - spec.length - 2);
      const v = this.make(kind, lane, path, cum, s);
      const p = { x: 0, y: 0, z: 0, heading: 0 };
      this.poseOf(v, p);
      if (obs) {
        const dx = p.x - obs.x, dz = p.z - obs.z, d = Math.hypot(dx, dz);
        const behind = (dx * obs.fx + dz * obs.fz) / (d || 1) < -0.3;
        if (d > ACTIVE_M && attempt < 50) continue;
        if (d < SPAWN_HIDDEN_M && !(behind && d > SPAWN_HIDDEN_M / 2)) continue;
      }
      // Room on the lane: nothing within a few lengths, and nothing about to turn in close behind.
      const crowded = this.vehicles.some((o) => {
        const room = (spec.length + KINDS[o.kind].length) / 2 + 6;
        if (o.lane === lane) return Math.abs(o.s - s) < room + Math.max(0, o.speed) * (o.s < s ? 2 : 0);
        if (o.nextLane !== lane) return false;
        const at = -(o.cum[o.cum.length - 1] - o.s);
        return s - at < room + o.speed * 2;
      });
      if (crowded) continue;
      return v;
    }
    return undefined;
  }

  private make(kind: VehicleKind, lane: number, path: P3[], cum: number[], s: number): Vehicle {
    const half = this.laneWidth(lane) / 2;
    const edge = this.g.edges[this.g.lanes[lane].edge];
    const isResidential = edge.highway === "residential" || edge.highway === "living_street";
    // Two-wheelers keep to the kerb side. On slow residential roads, ~4% ride the wrong
    // side of the road (plan §"Vehicles: wrong-side rider on service lanes") — purely a
    // lateral offset cosmetic, not a routing change.
    const wrongSide = NARROW.has(kind) && isResidential && this.rand() < 0.04;
    const lateral = NARROW.has(kind)
      ? wrongSide
        ? -(half + 0.5) * (0.5 + 0.4 * this.rand()) // push past the lane centre
        : (this.rand() < 0.7 ? 1 : -1) * (half - 0.5) * (0.5 + 0.5 * this.rand())
      : 0;
    let seg = 0;
    while (seg < cum.length - 2 && cum[seg + 1] < s) seg++;
    const v: Vehicle = {
      kind,
      lane,
      nextLane: undefined,
      later: [],
      path,
      cum,
      s,
      seg,
      speed: 0,
      desired: 0,
      lateral,
      lateralGoal: lateral,
      blocked: 0,
      waiting: 0,
      crossingFrom: undefined,
      stopAt: undefined,
      dwellFor: 0,
      dwelling: false,
      stuck: 0,
      patience: 2 + 4 * this.rand(),
      honkIn: 0,
      queuedAtRed: false,
    };
    this.planStop(v, 0);
    v.desired = this.desiredOn(v, lane);
    v.speed = v.desired * 0.6;
    v.nextLane = this.chooseNext(v, lane);
    this.planAhead(v);
    return v;
  }

  /**
   * Buses stop at the next bus stop on the lane; autos now and then pull over on main roads to
   * drop someone off. `laneStart` is where the lane begins along the vehicle's path.
   */
  private planStop(v: Vehicle, laneStart: number) {
    v.stopAt = undefined;
    v.dwelling = false;
    const laneLen = this.laneLen[v.lane];
    if (v.kind === "bus") {
      const next = this.stopsOn.get(v.lane)?.find((st) => laneStart + st > v.s + 8);
      if (next !== undefined) [v.stopAt, v.dwellFor] = [laneStart + next, 15 + 10 * this.rand()];
    } else if (v.kind === "auto" && laneLen > 70 && this.isMain(v.lane) && this.rand() < AUTO_STOP_CHANCE) {
      const at = laneStart + 25 + this.rand() * (laneLen - 45);
      if (at > v.s + 15) [v.stopAt, v.dwellFor] = [at, 4 + 6 * this.rand()];
    }
  }

  private desiredOn(v: Vehicle, lane: number) {
    const road = this.g.edges[this.g.lanes[lane].edge].speedKmh / 3.6;
    return Math.min(KINDS[v.kind].maxSpeed, road * (0.85 + 0.3 * this.rand()));
  }

  /** Plans lanes ahead until the route reaches LOOKAHEAD_M past this lane (or a map exit). */
  private planAhead(v: Vehicle) {
    if (v.nextLane === undefined) return void (v.later = []);
    let d = this.laneLen[v.nextLane] + v.later.reduce((a, l) => a + this.laneLen[l], 0);
    let last = v.later.at(-1) ?? v.nextLane;
    while (d < LOOKAHEAD_M && v.later.length < 6) {
      const n = this.chooseNext(v, last);
      if (n === undefined) break;
      v.later.push(n);
      d += this.laneLen[n];
      last = n;
    }
  }

  private chooseNext(v: Vehicle, lane: number): number | undefined {
    const options = this.next.get(lane);
    if (!options?.length) return undefined;
    let pool = options;
    if (KINDS[v.kind].mainRoadsOnly) {
      const main = options.filter((o) => this.isMain(o));
      if (main.length) pool = main;
    }
    // Avoid U-turns unless there is nothing else.
    const turns = pool.filter((o) => this.g.lanes[o].edge !== this.g.lanes[lane].edge);
    if (turns.length) pool = turns;
    return pool[Math.floor(this.rand() * pool.length)];
  }

  step(dt: number, obs?: Observer) {
    this.time += dt;
    this.honks.length = 0;
    // Vehicles per lane, nearest the start first; and who is crossing which junction.
    this.onLane.clear();
    this.order.clear();
    this.crossing.clear();
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      this.order.set(v, i);
      const list = this.onLane.get(v.lane);
      if (list) list.push(v);
      else this.onLane.set(v.lane, [v]);
      if (v.crossingFrom !== undefined) {
        const node = this.g.lanes[v.crossingFrom].to;
        const c = this.crossing.get(node);
        if (c) c.push(v);
        else this.crossing.set(node, [v]);
      }
    }
    for (const list of this.onLane.values()) list.sort((a, b) => a.s - b.s);
    // Vehicles whose route reaches a lane within LOOKAHEAD_M, at their distance before its start
    // (negative), so merges are seen in time even across short connecting lanes.
    this.incoming.clear();
    for (const v of this.vehicles) {
      if (v.nextLane === undefined) continue;
      let d = v.cum[v.cum.length - 1] - v.s;
      for (let r = 0; r <= v.later.length; r++) {
        const lane = r === 0 ? v.nextLane : v.later[r - 1];
        if (d > LOOKAHEAD_M) break;
        const list = this.incoming.get(lane);
        if (list) list.push([v, -d]);
        else this.incoming.set(lane, [[v, -d]]);
        d += this.laneLen[lane];
      }
    }

    const pose = { x: 0, y: 0, z: 0, heading: 0 };
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const spec = KINDS[v.kind];
      const len = v.cum[v.cum.length - 1];

      // The nearest thing ahead that overlaps sideways: [gap, its speed, what it is].
      // (Plain loops, no closures or arrays: this runs for every vehicle every frame.)
      let gap = Number.POSITIVE_INFINITY;
      let leadSpeed = 0;
      let wide = false;
      // What it is: a vehicle (and which), a red light, a junction, the player, a person, a stop.
      let cause: Cause = Cause.none;
      let lead: Vehicle | undefined;
      for (const o of this.onLane.get(v.lane)!) {
        if (o === v || o.s <= v.s || !overlapsSideways(v, o)) continue;
        const g = o.s - v.s - (spec.length + KINDS[o.kind].length) / 2;
        if (g < gap) [gap, leadSpeed, wide, cause, lead] = [g, o.speed, !NARROW.has(o.kind), Cause.vehicle, o];
        break;
      }
      // Along the planned route, up to LOOKAHEAD_M: vehicles on the lanes ahead, traffic merging
      // into them, and red lights at the junctions between them.
      const routeLen = v.nextLane === undefined ? 0 : 1 + v.later.length;
      let d = len - v.s;
      for (let r = 0; r < routeLen && d < LOOKAHEAD_M; r++) {
        const lane = r === 0 ? v.nextLane! : v.later[r - 1];
        const from = r === 0 ? v.lane : r === 1 ? v.nextLane! : v.later[r - 2];
        const ahead = this.onLane.get(lane);
        if (ahead)
          for (const o of ahead) {
            if (o === v || !overlapsSideways(v, o)) continue;
            const g = d + o.s - (spec.length + KINDS[o.kind].length) / 2;
            if (g < gap) [gap, leadSpeed, wide, cause, lead] = [g, o.speed, !NARROW.has(o.kind), Cause.vehicle, o];
            break;
          }
        // Merging: others heading into the same lane from another street go first if they are
        // nearer the join (a zip), and are followed like any vehicle ahead.
        const merging = this.incoming.get(lane);
        if (merging)
          for (const [o, at] of merging) {
            if (o === v || o.lane === from || !overlapsSideways(v, o)) continue;
            const theirs = -at;
            if (theirs < d || (theirs === d && this.order.get(o)! < i)) {
              const g = d - theirs - (spec.length + KINDS[o.kind].length) / 2;
              if (g < gap) [gap, leadSpeed, wide, cause, lead] = [g, o.speed, !NARROW.has(o.kind), Cause.vehicle, o];
            }
          }
        const end = d + this.laneLen[lane];
        const sigAhead = r + 1 < routeLen ? this.signalAt.get(this.g.lanes[lane].to) : undefined;
        if (sigAhead && !isGreen(sigAhead, lane, this.time)) {
          const line = end - spec.length / 2 - 0.5;
          if (line > (v.speed * v.speed) / (2 * spec.brake) - 1 && line < gap) [gap, leadSpeed, wide, cause] = [line, 0, true, Cause.red];
        }
        d = end;
      }

      // Stop lines: a red light, or a junction with cross traffic in it.
      const laneTo = this.g.lanes[v.lane].to;
      const toLine = len - v.s - spec.length / 2 - 0.5;
      const sig = this.signalAt.get(laneTo);
      let held = false;
      if (v.nextLane === undefined) {
        // Leaving the map: just drive off.
      } else if (sig) {
        // Amber or red: stop if there is room to, as most do.
        if (!isGreen(sig, v.lane, this.time) && toLine > (v.speed * v.speed) / (2 * spec.brake) - 1) held = true;
        // Junction creep (plan §"Vehicles: creeping into junction before green"):
        // drivers who have waited > 7 s let themselves inch up to the line.
        else if (!isGreen(sig, v.lane, this.time) && v.stuck > 7 && toLine < 1.5)
          [gap, leadSpeed, wide, cause] = [Math.max(0.05, toLine * 0.1), 0.4, false, Cause.red]; // creep forward
      } else if (toLine < 12 && this.crossTrafficAt(laneTo, v)) {
        v.waiting += dt;
        held = v.waiting < JUNCTION_PATIENCE_S;
      }
      if (held && toLine < gap) [gap, leadSpeed, wide, cause] = [Math.max(0.05, toLine), 0, true, sig ? Cause.red : Cause.junction];

      // A stop ahead: ease over to the kerb, pull up at it, wait, move off.
      if (v.stopAt !== undefined) {
        const toStop = v.stopAt - v.s;
        if (v.dwelling) {
          gap = 0.05;
          leadSpeed = 0;
          cause = Cause.stop;
          v.dwellFor -= dt;
          if (v.dwellFor <= 0) [v.stopAt, v.dwelling, v.lateralGoal] = [undefined, false, 0];
        } else if (toStop < spec.gap + 1 && v.speed < 0.4) v.dwelling = true;
        else if (toStop < -3) [v.stopAt, v.lateralGoal] = [undefined, 0]; // ran past it (held up by something)
        else {
          // IDM keeps spec.gap short of an obstacle: put the obstacle that far past the stop.
          if (toStop + spec.gap < gap) [gap, leadSpeed, wide, cause] = [Math.max(0.05, toStop + spec.gap), 0, true, Cause.stop];
          if (toStop < 50) v.lateralGoal = Math.max(0, this.laneWidth(v.lane) / 2 - spec.width / 2 - 0.15);
        }
      }

      // The player, and people on crossings: brake for them when they are in the way ahead.
      const blockers = obs?.blockers;
      if (obs?.obstacle || blockers?.length) {
        this.poseOf(v, pose);
        const gp = obs?.obstacle ? gapTo(pose, spec, obs.x, obs.z, obs.obstacle.radius) : Number.POSITIVE_INFINITY;
        let gb = Number.POSITIVE_INFINITY;
        if (blockers) for (let b = 0; b < blockers.length; b += 2) gb = Math.min(gb, gapTo(pose, spec, blockers[b], blockers[b + 1], PERSON_RADIUS_M));
        if (gp < gap) [gap, leadSpeed, wide, cause] = [Math.max(0.05, gp), 0, true, Cause.player];
        if (gb < gap) [gap, leadSpeed, wide, cause] = [Math.max(0.05, gb), 0, true, Cause.person];
      }

      const a = Math.max(-spec.brake * 2.5, idm(spec, v.speed, v.desired, gap, v.speed - leadSpeed));
      const before = v.speed;
      v.speed = Math.max(0, v.speed + a * dt);
      this.horn(i, v, cause, lead, gap, before, dt);

      // Two-wheelers held up behind something wide look for room on either side of it.
      if (NARROW.has(v.kind)) {
        v.blocked = wide && gap < 8 && v.speed < v.desired * 0.5 ? v.blocked + dt : 0;
        if (v.blocked > 1.2) {
          // Out to the lane's edge and a little over the line, as filtering riders do.
          const edge = this.laneWidth(v.lane) / 2 + FILTER_OVER_LINE_M;
          const options = v.lateral > 0 ? [-edge, edge] : [edge, -edge];
          const goal = options.find((g) => this.sideClear(v, g));
          if (goal !== undefined) v.lateralGoal = goal;
          v.blocked = -2; // give it time to get there
        }
        const step = Math.sign(v.lateralGoal - v.lateral) * Math.min(Math.abs(v.lateralGoal - v.lateral), 0.8 * dt);
        if (step && this.sideClear(v, v.lateral + step)) v.lateral += step;
      } else if (v.lateral !== v.lateralGoal) {
        // Wider vehicles only move over to pull in at a stop, and back out after.
        const step = Math.sign(v.lateralGoal - v.lateral) * Math.min(Math.abs(v.lateralGoal - v.lateral), 0.5 * dt);
        if (this.sideClear(v, v.lateral + step)) v.lateral += step;
      }

      this.advance(i, v.speed * dt, obs);
    }

    // A few vehicles a frame: any beyond the active radius come back nearer, out of sight.
    if (obs && this.vehicles.length) {
      for (let k = 0; k < 4; k++) {
        this.recycleAt = (this.recycleAt + 1) % this.vehicles.length;
        const v = this.vehicles[this.recycleAt];
        this.poseOf(v, pose);
        if (Math.hypot(pose.x - obs.x, pose.z - obs.z) < ACTIVE_M + 30) continue;
        const fresh = this.spawn(v.kind, obs);
        if (fresh) this.vehicles[this.recycleAt] = fresh;
      }
    }
  }
  private recycleAt = 0;

  /**
   * True when moving sideways to `lateral` wouldn't touch anything alongside, or anything coming
   * up behind faster (on this lane, or about to turn into it): a look in the mirror.
   */
  private sideClear(v: Vehicle, lateral: number): boolean {
    const spec = KINDS[v.kind];
    const [lo, hi] = [Math.min(v.lateral, lateral), Math.max(v.lateral, lateral)];
    const check = (o: Vehicle, s: number) => {
      if (o === v) return true;
      const k = KINDS[o.kind];
      const half = (spec.length + k.length) / 2 + 0.5;
      const closing = Math.max(0, o.speed - v.speed) * MIRROR_S;
      if (s > v.s + half || s < v.s - half - closing) return true;
      const reach = (spec.width + k.width) / 2 + 0.15;
      return !(o.lateral + reach > lo && o.lateral - reach < hi);
    };
    for (const o of this.onLane.get(v.lane) ?? []) if (!check(o, o.s)) return false;
    for (const [o, s] of this.incoming.get(v.lane) ?? []) if (!check(o, s)) return false;
    return true;
  }

  /** True when something from another lane is crossing the junction at `node` near `me`. */
  private crossTrafficAt(node: number, me: Vehicle): boolean {
    const n = this.nodeById(node);
    if (!n) return false;
    const p = this.scratch;
    for (const o of this.crossing.get(node) ?? []) {
      if (o === me || o.crossingFrom === undefined || o.crossingFrom === me.lane) continue;
      this.poseOf(o, p);
      if (Math.hypot(p.x - n.x, p.z - n.z) < JUNCTION_BOX_M) return true;
    }
    return false;
  }

  private scratch = { x: 0, y: 0, z: 0, heading: 0 };
  private nodes?: Map<number, RoadGraph["nodes"][number]>;
  private nodeById(id: number) {
    this.nodes ??= new Map(this.g.nodes.map((n) => [n.id, n]));
    return this.nodes.get(id);
  }

  private advance(i: number, move: number, obs?: Observer) {
    const v = this.vehicles[i];
    v.s += move;
    while (v.seg < v.cum.length - 2 && v.cum[v.seg + 1] <= v.s) v.seg++;
    if (v.crossingFrom !== undefined && v.seg >= 1) v.crossingFrom = undefined;
    const len = v.cum[v.cum.length - 1];
    if (v.s < len) return;
    if (v.nextLane === undefined) {
      // Off the map (or a dead end): come back somewhere out of sight.
      const fresh = this.spawn(v.kind, obs);
      if (fresh) this.vehicles[i] = fresh;
      else v.s = len;
      return;
    }
    // Cross the junction in a straight line from here to the next lane's start.
    const from = v.lane;
    const over = v.s - len;
    const end = v.path[v.path.length - 1];
    v.lane = v.nextLane;
    v.path = [end, ...this.paths[v.lane]];
    v.cum = cumulative(v.path);
    v.s = Math.min(over, v.cum[v.cum.length - 1]);
    v.seg = 0;
    v.crossingFrom = from;
    v.waiting = 0;
    this.planStop(v, v.cum[1]);
    v.desired = this.desiredOn(v, v.lane);
    v.nextLane = v.later.shift() ?? this.chooseNext(v, v.lane);
    this.planAhead(v);
    // Keep within the new lane's width.
    const half = this.laneWidth(v.lane) / 2 - 0.45;
    v.lateralGoal = Math.max(-half, Math.min(half, v.lateralGoal));
  }

  private poseOf(v: Vehicle, out: { x: number; y: number; z: number; heading: number }) {
    const a = v.path[v.seg];
    const b = v.path[Math.min(v.seg + 1, v.path.length - 1)];
    const segLen = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const t = Math.max(0, Math.min(1, (v.s - v.cum[v.seg]) / segLen));
    const dx = (b[0] - a[0]) / segLen, dz = (b[2] - a[2]) / segLen;
    // Left of travel (dx, dz) is (dz, -dx).
    out.x = a[0] + (b[0] - a[0]) * t + dz * v.lateral;
    out.y = a[1] + (b[1] - a[1]) * t;
    out.z = a[2] + (b[2] - a[2]) * t - dx * v.lateral;
    out.heading = Math.atan2(-dx, -dz);
  }

  /**
   * Honking. Held up by anything but a red light (or a queue at one, or its own stop) for a
   * second or few, or having to brake for the player: a toot or a few, then a breather.
   */
  private horn(i: number, v: Vehicle, cause: Cause, lead: Vehicle | undefined, gap: number, before: number, dt: number) {
    v.queuedAtRed = cause === Cause.red || (cause === Cause.vehicle && !!lead?.queuedAtRed && gap < 15);
    v.honkIn -= dt;
    const annoyed = cause !== Cause.none && cause !== Cause.red && cause !== Cause.stop && !v.queuedAtRed;
    const slowedBy = gap < 12 && v.speed < Math.max(1, v.desired * 0.3);
    v.stuck = annoyed && slowedBy ? v.stuck + dt : 0;
    const startled = cause === Cause.player && before > 3 && gap < 18;
    if (v.honkIn > 0 || !(startled || v.stuck > v.patience)) return;
    const r = this.rand();
    this.honks.push({ vehicle: i, kind: v.kind, beeps: startled ? 1 + Math.floor(r * 2) : 1 + Math.floor(r * 3), long: r > 0.8 });
    v.honkIn = HONK_REST_S + this.rand() * HONK_REST_S;
    v.stuck = 0;
  }

  /** True when a vehicle doing more than walking pace is within r of (x, z). */
  movingNear(x: number, z: number, r: number): boolean {
    const p = this.scratch;
    for (const v of this.vehicles) {
      if (v.speed < 1.5) continue;
      this.poseOf(v, p);
      if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r && Math.hypot(p.x - x, p.z - z) < r) return true;
    }
    return false;
  }

  /** Writes position (x, y, z) and heading (radians about +y, 0 = facing -z) for vehicle i. */
  pose(i: number, out: { x: number; y: number; z: number; heading: number }) {
    this.poseOf(this.vehicles[i], out);
  }

  /**
   * Snatch the nearest drivable vehicle within `range` of (x, z) that isn't going fast (P6): remove
   * it from the traffic and hand back where it is, which way it faces, and the drive kind. Buses,
   * tempos and cycles can't be taken. Returns undefined if there's nothing to take.
   */
  carjackNear(x: number, z: number, range: number): { x: number; y: number; z: number; heading: number; kind: "car" | "auto" | "motorbike" } | undefined {
    const map: Partial<Record<VehicleKind, "car" | "auto" | "motorbike">> = { car: "car", auto: "auto", bike: "motorbike" };
    const p = this.scratch;
    let best = -1;
    let bestD = range;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!map[v.kind] || v.speed > 14) continue;
      this.poseOf(v, p);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) [best, bestD] = [i, d];
    }
    if (best < 0) return undefined;
    const taken = this.vehicles[best];
    const out = { x: 0, y: 0, z: 0, heading: 0 };
    this.poseOf(taken, out);
    this.vehicles.splice(best, 1);
    return { ...out, kind: map[taken.kind]! };
  }
}

/** Gap to someone of `radius` at (x, z) if they are in this vehicle's path within 40 m. */
function gapTo(pose: { x: number; z: number; heading: number }, spec: KindSpec, x: number, z: number, radius: number): number {
  const fx = -Math.sin(pose.heading), fz = -Math.cos(pose.heading);
  const dx = x - pose.x, dz = z - pose.z;
  const ahead = dx * fx + dz * fz;
  if (ahead <= 0 || ahead > 40) return Number.POSITIVE_INFINITY;
  if (Math.abs(dx * -fz + dz * fx) > spec.width / 2 + radius + 0.3) return Number.POSITIVE_INFINITY;
  return ahead - spec.length / 2 - radius;
}

function overlapsSideways(v: Vehicle, o: Vehicle): boolean {
  return Math.abs(o.lateral - v.lateral) < (KINDS[v.kind].width + KINDS[o.kind].width) / 2 + 0.15;
}

function cumulative(path: P3[]): number[] {
  const cum = [0];
  for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][2] - path[k - 1][2]));
  return cum;
}
