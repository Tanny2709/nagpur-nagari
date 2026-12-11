// The player's animation state machine. Each frame it takes what the body is doing (speed, on
// the ground or not, vertical speed, riding or not), picks a state, and blends the clips in
// pose.ts into one pose, cross-fading from the old pose over a short time on every change.
//
//   locomotion (idle / walk / run by speed) --leaves the ground going up--> jump
//   locomotion --off the ground a moment, or dropping fast--> fall
//   jump --starts coming down--> fall
//   jump / fall --touches down--> land (a crouch scaled by how hard) --> locomotion
//   any --gets on the scooter--> ride --gets off--> locomotion

import { blend, drive, fall, gait, idle, jump, land, newPose, type Pose, ride } from "./pose";

export type AnimState = "locomotion" | "jump" | "fall" | "land" | "ride";

export interface AnimInput {
  /** Horizontal speed over the ground (m/s). */
  speed: number;
  grounded: boolean;
  /** Vertical speed (m/s, + up). */
  vy: number;
  riding: boolean;
  /** Steering -1..1 (+ left), for leaning while riding. */
  steer: number;
  /** True on the frame a jump starts: the jump shows at once, not a frame later. */
  jumped?: boolean;
  /** Seated how: astride (two-wheelers) or in a seat (cars, autos). */
  seat?: "ride" | "drive";
  /** Astride and stopped: 0..1 how far the foot is down. */
  footDown?: number;
}

/** Speeds (m/s) where the gait moves from standing to walking, and from walking to running. */
export const WALK_FROM = 0.15;
export const WALK_FULL = 0.9;
export const RUN_FROM = 3.4;
export const RUN_FULL = 5.6;
/** Off the ground this long (s) before it counts as falling: steps off kerbs don't. */
const FALL_AFTER_S = 0.25;
/** Cross-fade times (s), by the state being entered. */
const FADE_S: Record<AnimState, number> = { locomotion: 0.2, jump: 0.1, fall: 0.25, land: 0.06, ride: 0.25 };
const LAND_S = 0.28;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance (m) covered in one full gait cycle (two steps) at a given speed. */
export function strideLength(speed: number): number {
  return Math.min(3.4, 1.1 + 0.36 * speed);
}

export class Animator {
  state: AnimState = "locomotion";
  /** Time in the current state (s). */
  stateTime = 0;
  /** Gait cycle position (radians), advanced by distance so feet don't slide. */
  phase = 0;
  /** The pose out of the last update. */
  readonly pose = newPose();
  /** How hard the last landing was, 0..1. */
  private impact = 0;
  private airTime = 0;
  /** The vertical speed last seen in the air (the landing frame may already read 0). */
  private lastVy = 0;
  private time = 0;
  private fadeFrom = newPose();
  private fadeT = 1;
  private fadeS = 0.2;
  private a = newPose();
  private b = newPose();
  private target = newPose();

  update(dt: number, inp: AnimInput): Pose {
    this.time += dt;
    this.stateTime += dt;
    this.airTime = inp.grounded ? 0 : this.airTime + dt;
    if (!inp.grounded) this.lastVy = inp.vy;
    this.next(inp);

    const target = this.target;
    switch (this.state) {
      case "ride":
        if (inp.seat === "drive") drive(target, inp.steer, this.time);
        else ride(target, inp.steer, this.time, inp.footDown ?? 0);
        break;
      case "jump":
        jump(target);
        break;
      case "fall":
        fall(target, this.time);
        break;
      case "land": {
        const t = this.stateTime / LAND_S;
        land(target, this.impact * Math.sin(Math.PI * Math.min(1, t * 0.5 + 0.5)));
        break;
      }
      default:
        this.locomotion(target, dt, inp.speed);
    }

    this.fadeT = Math.min(1, this.fadeT + dt / this.fadeS);
    const w = smooth(0, 1, this.fadeT);
    return blend(this.pose, this.fadeFrom, target, w);
  }

  private locomotion(out: Pose, dt: number, speed: number) {
    this.phase = (this.phase + (2 * Math.PI * speed * dt) / strideLength(speed)) % (2 * Math.PI);
    const moving = smooth(WALK_FROM, WALK_FULL, speed);
    const run = smooth(RUN_FROM, RUN_FULL, speed);
    idle(this.a, this.time);
    gait(this.b, this.phase, run);
    blend(out, this.a, this.b, moving);
  }

  private next(inp: AnimInput) {
    const s = this.state;
    if (inp.riding) return s !== "ride" && this.go("ride");
    if (s === "ride") return this.go("locomotion");
    if (inp.jumped && s !== "jump") return this.go("jump");
    if (s === "land") return this.stateTime >= LAND_S && this.go("locomotion");
    if (!inp.grounded) {
      if (s === "locomotion" && inp.vy > 1.5) return this.go("jump");
      if (s === "jump" && inp.vy < 0) return this.go("fall");
      if (s === "locomotion" && (this.airTime > FALL_AFTER_S || inp.vy < -4)) return this.go("fall");
      return;
    }
    // On the ground.
    if (s === "jump" || s === "fall") {
      // A hard landing crouches deeper; a hop off a kerb barely at all.
      this.impact = Math.max(0.25, Math.min(1, -this.lastVy / 9));
      return this.go(this.lastVy < -2.5 || s === "fall" ? "land" : "locomotion");
    }
  }

  private go(state: AnimState) {
    this.fadeFrom.set(this.pose);
    this.fadeT = 0;
    this.fadeS = FADE_S[state];
    this.state = state;
    this.stateTime = 0;
  }
}
