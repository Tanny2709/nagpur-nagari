// Handling. Speed comes from throttle and brake; direction from steering, through one of two
// models:
//
// Two-wheelers: an inverted pendulum about the tyres' contact line. Gravity tips the bike over;
// steering into the lean pushes the wheels back under it. The "rider" picks a steering angle to
// reach the lean the stick asks for, so to lean right it first steers left: counter-steering
// comes out of the physics rather than being faked. The turn follows from the steering. Below
// walking pace it steers directly, feet down.
//
// Four-wheelers (cars, autos): a bicycle model with a grip limit: past it the front washes
// wide (understeer). The body rolls and pitches on springs with the acceleration.

import type { DriveSpec } from "./specs";

const G = 9.81;

export interface DriveInput {
  /** -1..1, + throttle, - brake (and reverse once stopped). */
  throttle: number;
  /** -1..1, + right. */
  steer: number;
}

/** Below this (m/s) two-wheelers steer directly, feet down. */
export const BALANCE_FROM = 3;

export class Dynamics {
  /** m/s along the heading (- backwards). */
  speed = 0;
  /** rad/s, + turning right (the heading decreases). */
  yawRate = 0;
  /** Front wheel steer angle (rad, + right). */
  steerAngle = 0;
  /** Two-wheelers' lean (rad, + to the right), and its rate. */
  lean = 0;
  leanRate = 0;
  /** Four-wheelers' body roll (+ right side down) and pitch (+ nose up), with rates. */
  roll = 0;
  rollRate = 0;
  pitch = 0;
  pitchRate = 0;
  /** Accelerations this step (m/s²): along and across (+ to the right). */
  accel = 0;
  lateral = 0;

  /** Share of dry grip the tyres have (wet roads: weather.ts). */
  grip = 1;

  constructor(readonly spec: DriveSpec) {}

  /** Largest lean the rider will take at speed v (rad): less when the road is slippery. */
  maxLean(v: number) {
    return Math.atan(this.grip * Math.tan(Math.min(0.55, 0.08 + 0.045 * v)));
  }

  /** Steering lock at speed v: less at speed, as a real rider or driver would. */
  steerLimit(v: number) {
    return this.spec.maxSteer / (1 + v / (this.spec.twoWheeler ? 4 : 12));
  }

  step(dt: number, inp: DriveInput) {
    const s = this.spec;
    // --- along: throttle tapers towards top speed; braking, then reverse once stopped ---
    const before = this.speed;
    if (inp.throttle > 0) {
      const room = Math.max(0, 1 - this.speed / s.topSpeed);
      this.speed += (this.speed < 0 ? s.brake : s.accel * (0.35 + 0.65 * room)) * inp.throttle * dt;
      this.speed = Math.min(this.speed, s.topSpeed);
    } else if (inp.throttle < 0) {
      if (this.speed > 0.3) this.speed = Math.max(0, this.speed + s.brake * inp.throttle * dt);
      else this.speed = Math.max(-s.reverseSpeed, this.speed + 2 * inp.throttle * dt);
    } else {
      // Rolling resistance and engine braking.
      const drag = 0.6 + 0.04 * Math.abs(this.speed);
      this.speed = Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - drag * dt);
    }
    this.accel = (this.speed - before) / Math.max(dt, 1e-4);

    if (s.twoWheeler) this.balance(dt, inp.steer);
    else this.carSteer(dt, inp.steer);
    this.lateral = this.speed * this.yawRate;
    // Squat under power, dive under braking, on the suspension.
    [this.pitch, this.pitchRate] = this.spring(this.pitch, this.pitchRate, (this.accel / G) * s.pitch, dt);
  }

  private balance(dt: number, stick: number) {
    const s = this.spec;
    const v = Math.abs(this.speed);
    const L = s.wheelbase, h = s.cgHeight;
    if (v < BALANCE_FROM) {
      // Walking pace: steer straight from the stick, lean only as much as the turn needs.
      const want = stick * this.steerLimit(v);
      this.steerAngle += clamp(want - this.steerAngle, -3 * dt, 3 * dt);
      const settle = Math.atan((v * v * Math.tan(this.steerAngle)) / (G * L));
      const k = 1 - Math.exp(-dt * 6);
      this.leanRate = ((this.lean + (settle - this.lean) * k) - this.lean) / Math.max(dt, 1e-4);
      this.lean += (settle - this.lean) * k;
    } else {
      // Small steps keep the pendulum stable at any frame rate.
      const n = Math.max(1, Math.ceil(dt / 0.004));
      const h2 = dt / n;
      const target = stick * this.maxLean(v);
      // Rider gains scheduled with speed for a settle of about a third of a second.
      const w = 9, zeta = 0.85;
      const K = (v * v) / (h * L);
      const kp = (w * w) / K, kd = (2 * zeta * w) / K;
      const limit = this.steerLimit(v);
      for (let i = 0; i < n; i++) {
        const hold = Math.atan((G * L * Math.tan(this.lean)) / (v * v));
        const steer = clamp(hold + kp * (this.lean - target) + kd * this.leanRate, -limit, limit);
        this.steerAngle = steer;
        const acc = (G / h) * Math.sin(this.lean) - ((v * v) / (h * L)) * Math.tan(steer) * Math.cos(this.lean);
        this.leanRate += acc * h2;
        this.lean = clamp(this.lean + this.leanRate * h2, -0.9, 0.9);
      }
    }
    this.yawRate = (this.speed * Math.tan(this.steerAngle)) / L;
  }

  private carSteer(dt: number, stick: number) {
    const s = this.spec;
    const v = Math.abs(this.speed);
    const want = stick * this.steerLimit(v);
    this.steerAngle += clamp(want - this.steerAngle, -2.5 * dt, 2.5 * dt);
    let yaw = (this.speed * Math.tan(this.steerAngle)) / s.wheelbase;
    // Past the tyres' grip the front washes wide: the turn tightens no further.
    const lat = Math.abs(this.speed * yaw);
    const grip = s.grip * this.grip;
    if (lat > grip) yaw *= grip / lat;
    this.yawRate = yaw;
    // The body rolls away from the turn on its springs.
    [this.roll, this.rollRate] = this.spring(this.roll, this.rollRate, ((-this.speed * yaw) / G) * s.roll, dt);
  }

  /** One step of a damped spring towards target; returns [value, rate]. Sub-stepped for stiff springs. */
  private spring(x: number, rate: number, target: number, dt: number): [number, number] {
    const s = this.spec;
    const n = Math.max(1, Math.ceil(dt / 0.01));
    for (let i = 0; i < n; i++) {
      rate += (s.spring * (target - x) - s.damping * rate) * (dt / n);
      x += rate * (dt / n);
    }
    return [x, rate];
  }
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}
