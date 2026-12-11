// Third-person camera on a spring arm. The camera hangs off a pivot above the player's shoulders
// on an arm of a given length, aimed by yaw and pitch. When a wall or building comes between
// them the arm shortens at once (the camera never goes inside anything), and grows back slowly
// once the way is clear. The pivot trails the player a little, so starts and stops feel weighty.
// After a moment without camera input, the camera swings round behind the direction of travel.

export interface ArmCast {
  /** Distance along the ray from (x, y, z) in direction (dx, dy, dz) to the first wall, or undefined. */
  (x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number): number | undefined;
}

export interface ArmInput {
  /** Point to orbit (the player's shoulders). */
  x: number;
  y: number;
  z: number;
  /** Camera yaw and pitch (rad): yaw 0 puts the camera at +z of the pivot, pitch > 0 above it. */
  yaw: number;
  pitch: number;
  /** Arm length wanted (m). */
  length: number;
}

/** Closest the camera gets to the pivot, and how far it stays off walls. */
export const ARM_MIN_M = 0.7;
export const ARM_CLEARANCE_M = 0.3;
/** Rate (1/s) at which the arm grows back once clear; it shortens instantly. */
const ARM_GROW = 2.5;
/** How fast (1/s) the pivot catches the player. */
const PIVOT_FOLLOW = 14;

export class SpringArm {
  /** Current arm length (m), after collisions. */
  length = 0;
  readonly pivot = { x: 0, y: 0, z: 0 };
  readonly position = { x: 0, y: 0, z: 0 };
  private started = false;

  update(inp: ArmInput, dt: number, cast?: ArmCast) {
    const p = this.pivot;
    if (!this.started) {
      Object.assign(p, { x: inp.x, y: inp.y, z: inp.z });
      this.length = inp.length;
      this.started = true;
    } else {
      const k = 1 - Math.exp(-dt * PIVOT_FOLLOW);
      p.x += (inp.x - p.x) * k;
      p.y += (inp.y - p.y) * k;
      p.z += (inp.z - p.z) * k;
    }
    const cp = Math.cos(inp.pitch);
    const dx = Math.sin(inp.yaw) * cp, dy = Math.sin(inp.pitch), dz = Math.cos(inp.yaw) * cp;
    const hit = cast?.(p.x, p.y, p.z, dx, dy, dz, inp.length + ARM_CLEARANCE_M);
    const allowed = hit === undefined ? inp.length : Math.max(ARM_MIN_M, Math.min(inp.length, hit - ARM_CLEARANCE_M));
    // Snap in, ease out.
    this.length = allowed < this.length ? allowed : this.length + (allowed - this.length) * (1 - Math.exp(-dt * ARM_GROW));
    this.position.x = p.x + dx * this.length;
    this.position.y = p.y + dy * this.length;
    this.position.z = p.z + dz * this.length;
    return this.position;
  }
}

/** Seconds without camera input before the camera starts to swing behind the player. */
export const RECENTRE_AFTER_S = 1.2;

/**
 * Eases the camera yaw towards behind the direction of travel (heading + π) once the player
 * moves and hasn't touched the camera for a while. Not when the player heads towards the
 * camera: a sudden 180° swing is worse than seeing their face.
 */
export function recentreYaw(yaw: number, heading: number, speed: number, idleS: number, dt: number, rate: number): number {
  if (idleS < RECENTRE_AFTER_S || speed < 0.8) return yaw;
  const behind = heading + Math.PI;
  const d = Math.atan2(Math.sin(behind - yaw), Math.cos(behind - yaw));
  if (Math.abs(d) > 2.2) return yaw;
  const ramp = Math.min(1, (idleS - RECENTRE_AFTER_S) / 0.8) * Math.min(1, speed / 4);
  return yaw + d * (1 - Math.exp(-dt * rate * ramp));
}
