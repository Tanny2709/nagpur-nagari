// Foot IK and look-at: corrections applied on top of the animated pose.
//
// Foot IK: the clips assume flat ground at the capsule's base. Kerbs, ramps and uneven paving
// aren't flat, so each foot is cast down onto the real ground, the pelvis drops enough for the
// lower foot to reach, and a two-bone solve bends each leg to put its foot on the surface,
// turned to the slope.
//
// Look-at: the head (and a little of the spine) turns towards something worth looking at.

import { ANKLE, HIP_HEIGHT, J, type Pose, SHIN, THIGH } from "./pose";

/** Foot position from the hip (forward, down) in the leg's plane, for hip pitch and knee bend. */
export function legFK(hip: number, knee: number, a = THIGH, b = SHIN): { f: number; d: number } {
  return { f: a * Math.sin(hip) + b * Math.sin(hip - knee), d: a * Math.cos(hip) + b * Math.cos(hip - knee) };
}

/**
 * Two-bone IK in the leg's plane: the hip pitch and knee bend (knee bending backwards only)
 * that put the ankle at (f forward, d down) from the hip. Targets out of reach get the
 * nearest reachable pose: straight towards them, or fully folded.
 */
export function legIK(f: number, d: number, a = THIGH, b = SHIN): { hip: number; knee: number } {
  const L = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, Math.hypot(f, d)));
  const towards = Math.atan2(f, d);
  const knee = Math.PI - Math.acos(clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1));
  const lift = Math.acos(clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1));
  return { hip: towards + lift, knee };
}

/** How far each foot is above the flat ground the animation assumes, in the leg's plane. */
export function animatedFoot(pose: Pose, side: 0 | 1): { f: number; height: number } {
  const hip = pose[side ? J.hipR : J.hipL], knee = pose[side ? J.kneeR : J.kneeL];
  const { f, d } = legFK(hip, knee);
  return { f, height: HIP_HEIGHT + pose[J.pelvisY] - d - ANKLE };
}

export interface FootGround {
  /** Ground height under the foot relative to the capsule's base (m, + up), or undefined if no hit. */
  rise: number | undefined;
  /** Ground slope along the facing direction (rad, + toes up). */
  slope: number;
}

/** Feet don't reach further than this up or down to find the ground. */
export const FOOT_REACH_M = 0.35;

export class FootIK {
  /** Smoothed corrections: pelvis drop and each foot's rise (m). */
  pelvis = 0;
  rise: [number, number] = [0, 0];
  slope: [number, number] = [0, 0];

  /**
   * Bends the legs of `pose` (in place) to stand on the ground found under each foot. weight
   * 0..1 fades the effect (0 in the air or on the scooter).
   */
  apply(pose: Pose, ground: [FootGround, FootGround], weight: number, dt: number): Pose {
    const k = 1 - Math.exp(-dt * 18);
    for (const i of [0, 1] as const) {
      const g = ground[i];
      const want = g.rise === undefined ? 0 : clamp(g.rise, -FOOT_REACH_M, FOOT_REACH_M) * weight;
      this.rise[i] += (want - this.rise[i]) * k;
      this.slope[i] += (clamp(g.slope, -0.5, 0.5) * weight - this.slope[i]) * k;
    }
    // Lower the pelvis so the lower foot can reach down; the higher one bends its knee.
    const drop = Math.min(0, this.rise[0], this.rise[1]);
    this.pelvis += (drop - this.pelvis) * k;
    pose[J.pelvisY] += this.pelvis;
    for (const i of [0, 1] as const) {
      const hipJ = i ? J.hipR : J.hipL, kneeJ = i ? J.kneeR : J.kneeL, footJ = i ? J.footR : J.footL;
      const { f, d } = legFK(pose[hipJ], pose[kneeJ]);
      // The hip moved down by `pelvis`; the foot should end up `rise` higher than animated.
      const dNew = d - (this.rise[i] - this.pelvis);
      const sol = legIK(f, dNew);
      const shinBefore = pose[hipJ] - pose[kneeJ];
      pose[hipJ] = sol.hip;
      pose[kneeJ] = sol.knee;
      // A foot's angle to the world (+ toes up) is the shin's angle plus its own: keep that, then
      // tip it to the slope.
      pose[footJ] += shinBefore - (sol.hip - sol.knee) + this.slope[i];
    }
    return pose;
  }
}

/** Head and neck limits (rad): no owl turns, no staring at the sky. */
export const LOOK_YAW_MAX = 1.15;
export const LOOK_PITCH_MAX = 0.5;
/** Targets further round than this are ignored rather than half-turned to. */
export const LOOK_IGNORE_BEYOND = 1.9;

/**
 * Yaw and pitch (rad) for the head to face a target at (dx, dy, dz) from the head, for a body
 * facing `heading` (rotation.y; 0 faces +z). Undefined when the target is behind.
 */
export function lookAngles(dx: number, dy: number, dz: number, heading: number): { yaw: number; pitch: number } | undefined {
  // Into the body's frame: forward (sin h, cos h), left (cos h, -sin h).
  const fwd = dx * Math.sin(heading) + dz * Math.cos(heading);
  const left = dx * Math.cos(heading) - dz * Math.sin(heading);
  const yaw = Math.atan2(left, fwd);
  if (Math.abs(yaw) > LOOK_IGNORE_BEYOND) return undefined;
  const pitch = -Math.atan2(dy, Math.hypot(fwd, left)); // + looks down (neck pitch leans forward)
  return { yaw: clamp(yaw, -LOOK_YAW_MAX, LOOK_YAW_MAX), pitch: clamp(pitch, -LOOK_PITCH_MAX, LOOK_PITCH_MAX) };
}

export class LookAt {
  yaw = 0;
  pitch = 0;

  /** Turns towards the target angles (or back to straight ahead) and adds them to the pose. */
  apply(pose: Pose, target: { yaw: number; pitch: number } | undefined, dt: number): Pose {
    const k = 1 - Math.exp(-dt * (target ? 6 : 3));
    this.yaw += ((target?.yaw ?? 0) - this.yaw) * k;
    this.pitch += ((target?.pitch ?? 0) - this.pitch) * k;
    // The spine takes a fifth of the turn, the neck the rest.
    pose[J.spineYaw] += this.yaw * 0.2;
    pose[J.neckYaw] += this.yaw * 0.8;
    pose[J.neckPitch] += this.pitch;
    return pose;
  }
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}
