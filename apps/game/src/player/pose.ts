// A character pose as a flat array of joint angles (radians) plus the pelvis height, and the
// procedural clips the animator blends: idle, walk, run, jump, fall, land and riding. Made in
// code because the character art isn't here yet (plan D2); a skinned glTF rig can later be
// driven from the same channels, or replace the clips with real animation.
//
// Conventions, in the character's own frame (it faces +z, +x is its left):
// - pitch > 0 swings a limb forward (hips, shoulders) or bends it (knee backwards, elbow forwards)
// - roll > 0 lifts a limb out sideways
// - spine and neck pitch > 0 lean forward; yaw > 0 turns to the character's left

export const enum J {
  /** Pelvis height offset (m) from standing. */
  pelvisY,
  spinePitch,
  spineYaw,
  spineRoll,
  neckPitch,
  neckYaw,
  hipL,
  hipLRoll,
  kneeL,
  footL,
  hipR,
  hipRRoll,
  kneeR,
  footR,
  shoulderL,
  shoulderLRoll,
  elbowL,
  shoulderR,
  shoulderRRoll,
  elbowR,
  COUNT,
}

export type Pose = Float32Array;

export const newPose = (): Pose => new Float32Array(J.COUNT);

/** Body measurements (m): thigh and shin lengths, ankle height, and the hip height they add to. */
export const THIGH = 0.44;
export const SHIN = 0.42;
export const ANKLE = 0.06;
export const HIP_HEIGHT = THIGH + SHIN + ANKLE;
/** Hip joints this far either side of the pelvis centre. */
export const HIP_SPREAD = 0.1;

/** out = a + (b - a) * t, channel by channel. */
export function blend(out: Pose, a: Pose, b: Pose, t: number): Pose {
  for (let i = 0; i < J.COUNT; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}

/** Arms hang a little out from the body, elbows soft. */
function rest(out: Pose) {
  out.fill(0);
  out[J.shoulderLRoll] = out[J.shoulderRRoll] = 0.08;
  out[J.elbowL] = out[J.elbowR] = 0.15;
  return out;
}

/** Standing: breathing and a slow sway. */
export function idle(out: Pose, t: number): Pose {
  rest(out);
  const breath = Math.sin(t * 1.6);
  out[J.spinePitch] = 0.015 * breath;
  out[J.spineRoll] = 0.02 * Math.sin(t * 0.35);
  out[J.pelvisY] = -0.005 + 0.004 * breath;
  out[J.shoulderLRoll] += 0.015 * breath;
  out[J.shoulderRRoll] += 0.015 * breath;
  out[J.hipLRoll] = 0.03;
  out[J.hipRRoll] = 0.03;
  return out;
}

/**
 * One gait cycle at `phase` (radians; the left foot is planted under the body at 0 and π is the
 * right's turn). `run` 0..1 goes from a walk to a run.
 */
export function gait(out: Pose, phase: number, run: number): Pose {
  rest(out);
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const hipAmp = 0.42 + 0.33 * run;
  const kneeAmp = 0.65 + 0.75 * run;
  // Each knee bends as its leg swings through (left swings forward while cos > 0).
  const swing = (k: number) => Math.max(0, k) ** 1.4;
  out[J.hipL] = hipAmp * s;
  out[J.hipR] = -hipAmp * s;
  out[J.kneeL] = 0.08 + 0.12 * run + kneeAmp * swing(c);
  out[J.kneeR] = 0.08 + 0.12 * run + kneeAmp * swing(-c);
  // Toes up as the heel strikes, down as the foot pushes off.
  out[J.footL] = 0.18 * s - 0.1 * swing(c);
  out[J.footR] = -0.18 * s - 0.1 * swing(-c);
  // Arms swing against the legs; elbows bend more at a run.
  const armAmp = 0.35 + 0.25 * run;
  out[J.shoulderL] = -armAmp * s;
  out[J.shoulderR] = armAmp * s;
  out[J.elbowL] = 0.25 + 1.1 * run + 0.15 * Math.max(0, -s);
  out[J.elbowR] = 0.25 + 1.1 * run + 0.15 * Math.max(0, s);
  // Down as the feet pass, up mid-stride: twice a cycle. A run bounces more and leans forward.
  out[J.pelvisY] = -0.03 - 0.03 * run + (0.025 + 0.03 * run) * Math.cos(2 * phase);
  out[J.spinePitch] = 0.04 + 0.16 * run;
  out[J.spineYaw] = -0.1 * s * (1 + run);
  out[J.neckYaw] = 0.07 * s * (1 + run); // the head stays on the path while the shoulders twist
  out[J.neckPitch] = -0.03 - 0.1 * run;
  return out;
}

/** Going up from a jump: knees tucked, arms up. */
export function jump(out: Pose): Pose {
  rest(out);
  out[J.hipL] = 0.7;
  out[J.kneeL] = 1.1;
  out[J.hipR] = 0.15;
  out[J.kneeR] = 0.5;
  out[J.shoulderL] = 0.5;
  out[J.shoulderR] = 0.9;
  out[J.elbowL] = out[J.elbowR] = 0.6;
  out[J.spinePitch] = 0.08;
  return out;
}

/** Falling: legs reaching down, arms out for balance, a slow flail. */
export function fall(out: Pose, t: number): Pose {
  rest(out);
  const w = Math.sin(t * 7);
  out[J.hipL] = 0.25 + 0.1 * w;
  out[J.hipR] = -0.05 - 0.1 * w;
  out[J.kneeL] = 0.45;
  out[J.kneeR] = 0.3;
  out[J.shoulderLRoll] = out[J.shoulderRRoll] = 1.1;
  out[J.shoulderL] = 0.2 * w;
  out[J.shoulderR] = -0.2 * w;
  out[J.elbowL] = out[J.elbowR] = 0.3;
  out[J.spinePitch] = -0.06;
  return out;
}

/** Absorbing a landing: a crouch that `depth` 0..1 scales. */
export function land(out: Pose, depth: number): Pose {
  rest(out);
  out[J.pelvisY] = -0.2 * depth;
  out[J.hipL] = out[J.hipR] = 0.55 * depth;
  out[J.kneeL] = out[J.kneeR] = 1.05 * depth;
  out[J.footL] = out[J.footR] = -0.5 * depth;
  out[J.spinePitch] = 0.25 * depth;
  out[J.shoulderL] = out[J.shoulderR] = 0.35 * depth;
  out[J.elbowL] = out[J.elbowR] = 0.15 + 0.4 * depth;
  return out;
}

/**
 * Sitting astride the scooter, hands on the bars. `steer` -1..1 (right..left) leans the body
 * and turns the head into the turn.
 */
export function ride(out: Pose, steer: number, t: number, footDown = 0): Pose {
  rest(out);
  out[J.pelvisY] = 0; // the seat sets the height (rig.ts)
  // Knees up, feet back on the floorboard (the placeholder scooter's seat is low).
  out[J.hipL] = out[J.hipR] = 1.5;
  out[J.kneeL] = out[J.kneeR] = 1.9;
  out[J.footL] = out[J.footR] = 0.4;
  out[J.hipLRoll] = out[J.hipRRoll] = 0.12;
  // Hands on the bars: the lean tips the shoulders back, so the arms reach further forward.
  out[J.shoulderL] = out[J.shoulderR] = 1.2;
  out[J.elbowL] = out[J.elbowR] = 0.25;
  out[J.shoulderLRoll] = out[J.shoulderRRoll] = 0.12;
  out[J.spinePitch] = 0.2 + 0.01 * Math.sin(t * 9); // road buzz
  out[J.spineRoll] = 0.12 * steer;
  out[J.neckYaw] = 0.25 * steer;
  out[J.neckPitch] = -0.1;
  // Stopped: the left foot comes down to the road.
  if (footDown > 0) {
    const k = footDown;
    out[J.hipL] += (0.3 - out[J.hipL]) * k;
    out[J.kneeL] += (0.12 - out[J.kneeL]) * k;
    out[J.footL] += (0 - out[J.footL]) * k;
    out[J.hipLRoll] += (0.32 - out[J.hipLRoll]) * k;
  }
  return out;
}

/** Sitting upright in a car or an auto, hands on the wheel or bars; turns the head into turns. */
export function drive(out: Pose, steer: number, t: number): Pose {
  rest(out);
  out[J.hipL] = out[J.hipR] = 1.45;
  out[J.kneeL] = out[J.kneeR] = 1.35;
  out[J.footL] = out[J.footR] = 0.1;
  out[J.hipLRoll] = out[J.hipRRoll] = 0.08;
  out[J.shoulderL] = out[J.shoulderR] = 1.0;
  out[J.elbowL] = out[J.elbowR] = 0.85;
  out[J.shoulderLRoll] = out[J.shoulderRRoll] = 0.15;
  // Hands follow the wheel round a little.
  out[J.shoulderL] += 0.15 * steer;
  out[J.shoulderR] -= 0.15 * steer;
  out[J.spinePitch] = 0.02 + 0.005 * Math.sin(t * 7);
  out[J.neckYaw] = 0.3 * steer;
  return out;
}
