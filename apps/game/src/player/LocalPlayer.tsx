// The player: a physics body that walks, runs and jumps, and gets on or in any parked vehicle
// (vehicles/) and drives it; the animated body on it (animator.ts → foot IK and look-at in
// ik.ts → rig.ts); and the spring-arm camera.
//
// On foot the body is an upright capsule. In a vehicle it's a box raised off the ground on a
// ball at each wheel, so it rolls up kerbs and can't push its nose through walls. Either way
// the body turns with the heading and its centre sits BODY_UP above the ground.

import { keepInside } from "../world/tiles";
import { toast } from "../game/progress";
import { equipped } from "../game/progress";
import { energy, useActivity } from "../game/activities";
import { useFrame, useThree } from "@react-three/fiber";
import { wetGrip } from "../world/weather";
import { BallCollider, CapsuleCollider, CuboidCollider, RigidBody, type RapierRigidBody, useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { SPAWN, SPEED, type MoveMode } from "../config";
import { DEBUG_AT_START, START_AT } from "../debug";
import { lerpAngle } from "../game/math";
import { consumeInteract, input, pollGamepad, readMove } from "../input";
import { useGame } from "../store";
import { Dynamics } from "../vehicles/dynamics";
import { Engine } from "../vehicles/engine";
import { EngineSound, surfaceOf } from "../vehicles/engineSound";
import { type ParkedVehicle, parked } from "../vehicles/parked";
import { BODY_UP, type DriveKind, type DriveSpec, SPECS } from "../vehicles/specs";
import { VehicleVisual } from "../vehicles/visual";
import { cityColliders, citySurface, groundAt } from "../world/ground";
import { street } from "../world/streetState";
import { Animator, type AnimState } from "./animator";
import { FootIK, type FootGround, LookAt, lookAngles } from "./ik";
import { HIP_SPREAD } from "./pose";
import { Rig } from "./rig";
import { recentreYaw, SpringArm } from "./springArm";

const JUMP_SPEED = 7.5;
/** Walking speeds up and slows down at these rates (m/s²) rather than instantly. */
const WALK_ACCEL = 16;
const WALK_DECEL = 22;
const TURN_RATE = 11;
/** On the ground when the ground is within this of the capsule's base. */
const GROUND_SNAP_M = 0.12;
/** Getting off is only possible below this speed (m/s). */
const GET_OFF_BELOW = 4;
/** Camera arm lengths (m) before zoom, and the field of view. */
const ARM_WALK = 4.2;
const ARM_RUN = 4.9;
const FOV = 60;
/** The camera orbits this far above the body centre: about the shoulders. */
const PIVOT_Y = 0.6;
/** How far (m) the player notices walkers to glance at, and horns to turn to. */
const LOOK_WALKER_M = 6;
const LOOK_HONK_M = 30;
const LOOK_HONK_S = 1.6;

const LOOK = { shirt: "#ff8c1a", trousers: "#2f3640", skin: "#b07a4f", hair: "#1e1a17", shoes: "#4a3426" };
const UP = new Vector3(0, 1, 0);
/** Kerbs a vehicle mounts by itself (m): footpaths are 0.15 above the ground they stand on and medians 0.25 (citygen surfaces.ts), and the road sits a little lower, so kerb faces measure 0.2-0.3 m. */
const MAX_STEP_TWO_WHEELER_M = 0.32;
const MAX_STEP_M = 0.32;
/** How far above the vehicle's base the kerb probe starts. */
const STEP_PROBE_M = 0.5;

/** Where the player is this frame, for the traffic and walkers to react to, the HUD and the debug panel. */
export const playerPose = {
  x: 0,
  /** The body's centre height (m). */
  y: 0,
  z: 0,
  /** Facing (radians): 0 is +z (south), PI is north. */
  heading: Math.PI,
  ready: false,
  anim: "locomotion" as AnimState,
  ik: [0, 0, 0],
  grounded: true,
  arm: 0,
  /** Driving: m/s along the heading, gear (0 for a CVT), what's being driven. */
  speed: 0,
  gear: 0,
  vehicle: undefined as DriveKind | undefined,
  /** How wide the player is for traffic to keep clear of (m). */
  radius: 0.6,
  /** A minigame draws its own figure for the player (gully cricket's batter). */
  hidden: false,
  /** The camera is driven elsewhere this frame (a Metro ride). */
  externalCamera: false,
};
// For tests and the debug tools: the player's state from the browser console, and a way to move
// them (on foot) to (x, z): held there in the air until the ground streams in, then put on it.
let teleportTo: { x: number; z: number; y?: number; fixed?: boolean } | undefined;
if (typeof window !== "undefined" && DEBUG_AT_START) {
  const w = window as unknown as { nagariPlayer: typeof playerPose; nagariTeleport: (x: number, z: number) => void };
  w.nagariPlayer = playerPose;
  w.nagariTeleport = (x, z) => void (teleportTo = { x, z });
}
let lastEdgeNotice = 0;
/** Says why the player can't go on, at most every 8 s. */
function edgeNotice() {
  const now = performance.now();
  if (now - lastEdgeNotice < 8000) return;
  lastEdgeNotice = now;
  toast("That's the edge of the city for now: turn back", 4);
}

/** Debug: ground height at (x, z), set once the physics world exists. */
let debugGround: ((x: number, z: number) => number | undefined) | undefined;
if (typeof window !== "undefined" && DEBUG_AT_START) (window as unknown as { nagariGround: (x: number, z: number) => number | undefined }).nagariGround = (x, z) => debugGround?.(x, z);
/** Moves the player (on foot) to (x, z) next frame: the benchmark's stops. */
export const teleportPlayer = (x: number, z: number) => void (teleportTo = { x, z });
/** Place the player at an exact height (a Metro concourse/platform above the street). */
export const teleportPlayerTo = (x: number, y: number, z: number) => void (teleportTo = { x, y, z, fixed: true });

/** A vehicle to get straight onto (a carjack, P6): consumed next frame by the player. */
let enterRequest: ParkedVehicle | undefined;
export const requestEnter = (v: ParkedVehicle) => void (enterRequest = v);

/** A vehicle being driven, with its handling, engine and sound, and the suspension's state. */
interface Driving {
  from: ParkedVehicle;
  spec: DriveSpec;
  dyn: Dynamics;
  engine: Engine;
  sound: EngineSound;
  /** The ground frame's height (world), its rate, and the road's smoothed pitch and roll. */
  heave: number;
  heaveRate: number;
  groundPitch: number;
  groundRoll: number;
  /** 0..1, a two-wheeler rider's foot down at a standstill. */
  footDown: number;
}

export function LocalPlayer() {
  const spawn = START_AT ?? SPAWN;

  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<Group>(null);
  const [driving, setDriving] = useState<{ kind: DriveKind; paint: string }>();
  const rig = useMemo(() => new Rig(LOOK), []);
  useEffect(() => () => rig.dispose(), [rig]);
  // The shirt bought and put on in the phone's shop.
  const shirt = useGame((s) => s.game?.equipped?.shirt ?? LOOK.shirt);
  const worn = useRef(LOOK.shirt);
  useEffect(() => {
    rig.recolour(worn.current, shirt);
    worn.current = shirt;
  }, [rig, shirt]);
  const vehicle = useMemo(() => (driving ? new VehicleVisual(driving.kind, driving.paint) : undefined), [driving]);
  useEffect(() => () => vehicle?.dispose(), [vehicle]);
  // The rider sits in the vehicle's chassis (leaning with a two-wheeler); on foot, in the body.
  useEffect(() => {
    if (vehicle) {
      vehicle.chassis.add(rig.root);
      rig.root.position.y = BODY_UP;
    } else if (visual.current) {
      visual.current.add(rig.root);
      rig.root.position.y = 0;
    }
  }, [vehicle, rig]);

  const parts = useMemo(() => ({ animator: new Animator(), feet: new FootIK(), look: new LookAt(), arm: new SpringArm() }), []);
  const s = useRef({
    mode: "walk" as MoveMode,
    heading: START_AT?.heading ?? Math.PI, // facing north (-z)
    // Walking velocity (m/s), eased towards what the stick asks for.
    vx: 0,
    vz: 0,
    lastJump: 0,
    nearId: -1,
    fov: FOV,
    // What the head is turned to, re-chosen a few times a second.
    lookTarget: undefined as { x: number; y: number; z: number } | undefined,
    lookPickIn: 0,
    pinned: false,
    drive: undefined as Driving | undefined,
  });
  useEffect(() => () => s.current.drive?.sound.stop(), []);
  const { camera } = useThree();
  const rapierCtx = useRapier();
  debugGround = (x, z) => groundAt(rapierCtx, x, z);
  const q = useMemo(() => new Quaternion(), []);

  useFrame((state, rawDt) => {
    const rb = body.current;
    if (!rb) return;
    const dt = Math.min(rawDt, 0.05);
    const st = s.current;
    const { world, rapier } = rapierCtx;
    const pos = rb.translation();
    const vel = rb.linvel();
    pollGamepad(dt);
    const move = readMove();
    playerPose.x = pos.x;
    playerPose.y = pos.y;
    playerPose.z = pos.z;
    playerPose.heading = st.heading;
    playerPose.ready = true;

    if (teleportTo && !st.drive) {
      // `fixed` lands on an exact height (a Metro concourse/platform, which sit above the street, so
      // the usual "highest ground" probe can't tell the levels apart); otherwise snap to the ground.
      const g = teleportTo.fixed ? undefined : groundAt(rapierCtx, teleportTo.x, teleportTo.z);
      const y = teleportTo.fixed ? teleportTo.y! + BODY_UP + 0.05 : g === undefined ? (teleportTo.y ??= pos.y) : g + BODY_UP + 0.05;
      rb.setTranslation({ x: teleportTo.x, y, z: teleportTo.z }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      [playerPose.x, playerPose.z] = [teleportTo.x, teleportTo.z];
      if (teleportTo.fixed || g !== undefined) teleportTo = undefined;
      return;
    }
    // Fell through the world: put the player back at spawn.
    if (pos.y < -150) {
      rb.setTranslation(spawn, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      return;
    }

    // The edge of the built area: no further (past it there's no ground to stand or ride on).
    const inside = st.mode === "walk" && teleportTo ? undefined : keepInside(pos.x, pos.z);
    if (inside) {
      rb.setTranslation({ x: inside.x, y: pos.y, z: inside.z }, true);
      rb.setLinvel({ x: 0, y: vel.y, z: 0 }, true);
      st.vx = st.vz = 0;
      if (st.drive) st.drive.dyn.speed = 0;
      edgeNotice();
    }

    /**
     * Distance down from (x, y, z) to the city's surface (or, with `any`, to anything but the
     * player), or undefined within `max`.
     */
    const down = (x: number, y: number, z: number, max: number, any = false) => {
      const ray = new rapier.Ray({ x, y, z }, { x: 0, y: -1, z: 0 });
      const hit = world.castRayAndGetNormal(ray, max, true, undefined, undefined, undefined, rb, any ? undefined : (c) => cityColliders.has(c.handle));
      return hit ? { toi: hit.timeOfImpact, n: hit.normal, handle: hit.collider.handle } : undefined;
    };
    const fwdX = Math.sin(st.heading), fwdZ = Math.cos(st.heading);
    /**
     * Kerbs: the wheel balls alone don't roll up a footpath's edge, and the body would butt into
     * it. Just ahead of the leading wheels, look for a flat surface a little higher than the one
     * the vehicle stands on (a footpath, a median); if it's low enough to mount, the upward speed
     * that lifts the vehicle onto it in about a tenth of a second. Walls and anything taller stop it.
     */
    const stepUp = (dv: Driving) => {
      const v = dv.dyn.speed;
      if (Math.abs(v) < 0.3) return 0;
      const sgn = Math.sign(v);
      const spec = dv.spec;
      const reach = spec.body.hz + 0.12 + Math.min(0.6, Math.abs(v) * 0.06);
      const base = pos.y - BODY_UP;
      let rise = 0;
      // Probe at the middle, and for a wide vehicle at each side, of the leading end.
      const sides = spec.twoWheeler ? [0] : [-spec.body.hx * 0.8, 0, spec.body.hx * 0.8];
      for (const off of sides) {
        const x = pos.x + fwdX * reach * sgn + Math.cos(st.heading) * off;
        const z = pos.z + fwdZ * reach * sgn - Math.sin(st.heading) * off;
        const top = base + STEP_PROBE_M;
        const hit = down(x, top, z, STEP_PROBE_M + 0.1);
        if (!hit || hit.toi < 0.02 || hit.n.y < 0.85) continue; // nothing there, a wall, or a slope edge
        rise = Math.max(rise, STEP_PROBE_M - hit.toi);
      }
      const max = spec.twoWheeler ? MAX_STEP_TWO_WHEELER_M : MAX_STEP_M;
      if (rise < 0.05 || rise > max) return 0;
      return (rise + 0.03) / 0.1;
    };
    // Left of the body (+x in its frame) is (cos h, -sin h) in the world.
    const leftX = Math.cos(st.heading), leftZ = -Math.sin(st.heading);

    // --- getting on and off ---
    const near = st.mode === "walk" ? parked.nearest(pos.x, pos.z) : undefined;
    if ((near?.id ?? -1) !== st.nearId) {
      st.nearId = near?.id ?? -1;
      useGame.setState({ near: near && { verb: SPECS[near.kind].verb, noun: SPECS[near.kind].noun, own: near.own } });
    }
    const getOn = (v: ParkedVehicle) => {
      parked.take(v.id);
      const spec = SPECS[v.kind];
      st.drive = {
        from: v,
        spec,
        dyn: new Dynamics(spec),
        engine: new Engine(spec.engine),
        sound: new EngineSound(spec.engine),
        heave: v.y,
        heaveRate: 0,
        groundPitch: 0,
        groundRoll: 0,
        footDown: 1,
      };
      st.mode = "drive";
      st.heading = v.heading;
      st.vx = st.vz = 0;
      rb.setTranslation({ x: v.x, y: v.y + BODY_UP + 0.05, z: v.z }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      input.camYaw = st.heading + Math.PI;
      setDriving({ kind: v.kind, paint: v.paint });
      useGame.setState({ mode: "drive", vehicle: { verb: spec.verb, noun: spec.noun, own: v.own }, near: undefined });
      st.nearId = -1;
    };

    const getOff = (d: Driving) => {
      d.sound.stop();
      const b = d.spec.body;
      // Step out on the left, or the right if a wall's in the way.
      const out = b.hx + 0.6;
      const clear = (side: number) => {
        const ray = new rapier.Ray({ x: pos.x, y: pos.y, z: pos.z }, { x: leftX * side, y: 0, z: leftZ * side });
        return !world.castRay(ray, out + 0.4, true, undefined, undefined, undefined, rb);
      };
      const side = clear(1) || !clear(-1) ? 1 : -1;
      // Your own scooter takes the paint bought while riding it.
      const paint = d.from.own ? (equipped("paint") ?? d.from.paint) : d.from.paint;
      parked.add({ kind: d.from.kind, x: pos.x, z: pos.z, y: pos.y - BODY_UP, heading: st.heading, paint, own: d.from.own });
      rb.setTranslation({ x: pos.x + leftX * out * side, y: pos.y + 0.05, z: pos.z + leftZ * out * side }, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      st.drive = undefined;
      st.mode = "walk";
      setDriving(undefined);
      useGame.setState({ mode: "walk", vehicle: undefined });
    };

    if (!input.frozen && !input.inStation && consumeInteract()) {
      if (st.mode === "walk" && near && Number.isFinite(near.y)) getOn(near);
      else if (st.drive && Math.abs(st.drive.dyn.speed) < GET_OFF_BELOW) getOff(st.drive);
      else if (st.mode === "walk") useActivity.getState().near?.start();
    }
    // A snatched vehicle (P6): get straight on it.
    if (enterRequest && st.mode === "walk" && Number.isFinite(enterRequest.y)) {
      getOn(enterRequest);
      enterRequest = undefined;
    }

    // On the ground: a short ray under the body finds it, and not just after a jump. The
    // centre first; resting on a kerb's edge, the capsule's rim may be what touches.
    const touching = (dx: number, dz: number, extra: number) => !!down(pos.x + dx, pos.y, pos.z + dz, BODY_UP + GROUND_SNAP_M + extra, true);
    let jumped = false;
    const grounded =
      performance.now() / 1000 - st.lastJump > 0.3 &&
      (touching(0, 0, 0) || touching(0.25, 0, 0.06) || touching(-0.25, 0, 0.06) || touching(0, 0.25, 0.06) || touching(0, -0.25, 0.06));

    const d = st.drive;
    if (!d) {
      // Camera-relative movement. Camera forward on the ground is (-sin yaw, -cos yaw).
      const len = Math.hypot(move.forward, move.right);
      let wx = 0;
      let wz = 0;
      if (len > 0.05) {
        const yaw = input.camYaw;
        const dx = (-Math.sin(yaw) * move.forward + Math.cos(yaw) * move.right) / len;
        const dz = (-Math.cos(yaw) * move.forward - Math.sin(yaw) * move.right) / len;
        // Food gives energy: a faster run for a while.
        const speed = (move.run ? SPEED.run * (performance.now() < energy.until ? 1.25 : 1) : SPEED.walk) * Math.min(1, len);
        wx = dx * speed;
        wz = dz * speed;
        st.heading = lerpAngle(st.heading, Math.atan2(dx, dz), 1 - Math.exp(-dt * TURN_RATE));
      }
      // Ease the velocity; in the air there's little control.
      const rate = (wx || wz ? WALK_ACCEL : WALK_DECEL) * (grounded ? 1 : 0.25) * dt;
      const ex = wx - st.vx, ez = wz - st.vz, e = Math.hypot(ex, ez);
      if (e > 0) {
        const step = Math.min(e, rate);
        st.vx += (ex / e) * step;
        st.vz += (ez / e) * step;
      }
      let vy = vel.y;
      if (move.jump && grounded) {
        vy = JUMP_SPEED;
        st.lastJump = performance.now() / 1000;
        jumped = true;
      }
      // Walked into a wall: don't keep pushing at full speed.
      const actual = Math.hypot(vel.x, vel.z), wanted = Math.hypot(st.vx, st.vz);
      if (wanted > actual + 2.5) [st.vx, st.vz] = [(st.vx / wanted) * (actual + 2.5), (st.vz / wanted) * (actual + 2.5)];
      rb.setLinvel({ x: st.vx, y: vy, z: st.vz }, true);
    } else {
      // Ran into something: speed bleeds off to what the body actually managed.
      const actual = Math.hypot(vel.x, vel.z);
      if (Math.abs(d.dyn.speed) > actual + 2) d.dyn.speed = Math.sign(d.dyn.speed) * (actual + 2);
      const throttle = move.throttle > 0 ? move.throttle * d.engine.drive : move.throttle;
      d.dyn.grip = wetGrip();
      d.dyn.step(dt, { throttle, steer: move.right });
      d.engine.update(dt, d.dyn.speed, throttle);
      st.heading -= d.dyn.yawRate * dt;
      rb.setLinvel({ x: Math.sin(st.heading) * d.dyn.speed, y: Math.max(vel.y, stepUp(d)), z: Math.cos(st.heading) * d.dyn.speed }, true);
    }
    rb.setRotation(q.setFromAxisAngle(UP, st.heading), true);

    // Standing still on the ground, pin the body sideways: it has no friction (so it slides along
    // walls), and gravity would otherwise creep it down any slope.
    const still = grounded && Math.hypot(move.forward, move.right) < 0.05 && (d ? Math.abs(d.dyn.speed) < 0.05 && move.throttle === 0 : Math.hypot(st.vx, st.vz) < 0.05);
    if (still !== st.pinned) {
      st.pinned = still;
      rb.setEnabledTranslations(!still, true, !still, true);
    }

    // --- the vehicle: suspension on the road under each wheel, lean or body roll, engine sound ---
    if (d && vehicle) {
      const spec = d.spec;
      const flat = pos.y - BODY_UP;
      const rel = spec.wheels.map((w) => {
        const hit = down(pos.x + leftX * w.x + fwdX * w.z, pos.y + 0.4, pos.z + leftZ * w.x + fwdZ * w.z, BODY_UP + 1.2);
        return hit ? 0.4 + BODY_UP - hit.toi : 0;
      });
      const avg = (pick: (w: DriveSpec["wheels"][number]) => boolean, of: (i: number) => number) => {
        const idx = spec.wheels.map((w, i) => (pick(w) ? i : -1)).filter((i) => i >= 0);
        return idx.length ? idx.reduce((a, i) => a + of(i), 0) / idx.length : 0;
      };
      const zF = avg((w) => w.front, (i) => spec.wheels[i].z), zR = avg((w) => !w.front, (i) => spec.wheels[i].z);
      const pitchG = Math.atan2(avg((w) => w.front, (i) => rel[i]) - avg((w) => !w.front, (i) => rel[i]), zF - zR);
      const lefts = spec.wheels.some((w) => w.x > 0.1) && spec.wheels.some((w) => w.x < -0.1);
      const rollG = lefts ? Math.atan2(avg((w) => w.x > 0.1, (i) => rel[i]) - avg((w) => w.x < -0.1, (i) => rel[i]), avg((w) => w.x > 0.1, (i) => spec.wheels[i].x) - avg((w) => w.x < -0.1, (i) => spec.wheels[i].x)) : 0;
      const mean = rel.reduce((a, b) => a + b, 0) / rel.length;
      const zM = spec.wheels.reduce((a, w) => a + w.z, 0) / spec.wheels.length;
      const k = 1 - Math.exp(-dt * 15);
      d.groundPitch += (pitchG - d.groundPitch) * k;
      d.groundRoll += (rollG - d.groundRoll) * k;
      // The ground frame rides on the springs: bumps and kerbs come through softened.
      const n = Math.max(1, Math.ceil(dt / 0.01));
      for (let i = 0; i < n; i++) {
        d.heaveRate += (spec.spring * (flat + mean - d.heave) - spec.damping * d.heaveRate) * (dt / n);
        d.heave += d.heaveRate * (dt / n);
      }
      d.heave = Math.max(flat + mean - 0.15, Math.min(flat + mean + 0.15, d.heave));
      const drop = spec.wheels.map((w, i) => Math.max(-0.08, Math.min(0.08, rel[i] - (mean + (w.z - zM) * Math.tan(pitchG) + w.x * Math.tan(rollG)))));
      // A two-wheeler at a standstill leans onto the rider's foot.
      const stopped = Math.abs(d.dyn.speed) < 0.6 && move.throttle <= 0.05;
      d.footDown += ((stopped ? 1 : 0) - d.footDown) * (1 - Math.exp(-dt * 6));
      const tilt: [number, number] = spec.twoWheeler ? [d.dyn.pitch, d.dyn.lean - 0.1 * d.footDown] : [d.dyn.pitch, d.dyn.roll];
      vehicle.update(d.heave - flat, d.groundPitch, d.groundRoll, tilt, d.dyn.steerAngle, d.dyn.speed * dt, drop);

      const under = down(pos.x, pos.y, pos.z, BODY_UP + 0.6);
      d.sound.update(d.engine.pulseHz, d.engine.rpm, d.engine.load, d.dyn.speed, surfaceOf(under && citySurface.get(under.handle)), pos.x, pos.y, pos.z);
    }
    playerPose.vehicle = d?.from.kind;
    playerPose.speed = d?.dyn.speed ?? 0;
    playerPose.gear = d?.engine.gear ?? 0;
    playerPose.radius = d ? Math.max(0.6, d.spec.body.hx + 0.3) : 0.6;

    // --- the body: animation, then feet on the ground, then the head ---
    const riding = !!d;
    const ground = Math.hypot(vel.x, vel.z);
    const { animator, feet, look, arm } = parts;
    const pose = animator.update(dt, {
      speed: riding ? 0 : ground,
      grounded,
      vy: vel.y,
      riding,
      steer: riding ? -move.right * Math.min(1, Math.abs(d!.dyn.speed) / 4) : 0,
      jumped,
      seat: d?.spec.pose,
      footDown: d?.spec.twoWheeler ? d.footDown : 0,
    });
    playerPose.anim = animator.state;

    const footWeight = !riding && grounded && (animator.state === "locomotion" || animator.state === "land") ? 1 : 0;
    const sense = (side: 0 | 1): FootGround => {
      if (!footWeight) return { rise: undefined, slope: 0 };
      const sx = side ? -HIP_SPREAD : HIP_SPREAD;
      const hit = down(pos.x + fwdX * 0.05 + leftX * sx, pos.y, pos.z + fwdZ * 0.05 + leftZ * sx, BODY_UP + 0.5);
      if (!hit) return { rise: undefined, slope: 0 };
      return { rise: BODY_UP - hit.toi, slope: Math.atan2(-(hit.n.x * fwdX + hit.n.z * fwdZ), hit.n.y) };
    };
    feet.apply(pose, [sense(0), sense(1)], footWeight, dt);
    playerPose.ik = [feet.pelvis, feet.rise[0], feet.rise[1]];
    playerPose.grounded = grounded;

    // Glance at a horn that just went off, or someone walking past; standing still, look where
    // the camera looks.
    const head = { x: pos.x, y: pos.y + 0.75, z: pos.z };
    st.lookPickIn -= dt;
    if (st.lookPickIn <= 0) {
      st.lookPickIn = 0.3;
      st.lookTarget = undefined;
      const honk = street.lastHonk;
      if (honk && performance.now() - honk.at < LOOK_HONK_S * 1000 && Math.hypot(honk.x - pos.x, honk.z - pos.z) < LOOK_HONK_M) st.lookTarget = honk;
      else if (!riding && street.walkers) {
        const p = { x: 0, y: 0, z: 0, heading: 0 };
        let best = LOOK_WALKER_M;
        for (let i = 0; i < street.walkers.walkers.length; i++) {
          street.walkers.pose(i, p);
          const dist = Math.hypot(p.x - pos.x, p.z - pos.z);
          if (dist < best && lookAngles(p.x - head.x, 0, p.z - head.z, st.heading)) [best, st.lookTarget] = [dist, { x: p.x, y: p.y + 1.55, z: p.z }];
        }
      }
    }
    let lookAt = st.lookTarget ? lookAngles(st.lookTarget.x - head.x, st.lookTarget.y - head.y, st.lookTarget.z - head.z, st.heading) : undefined;
    if (!lookAt && !riding && ground < 0.3) {
      // Camera forward on the ground is (-sin yaw, -cos yaw).
      lookAt = lookAngles(-Math.sin(input.camYaw), -0.1, -Math.cos(input.camYaw), st.heading);
    }
    look.apply(pose, lookAt, dt);
    rig.apply(pose, d?.spec.seat);

    // --- spring-arm camera ---
    const idleS = (performance.now() - input.cameraMovedAt) / 1000;
    const speed = d ? Math.abs(d.dyn.speed) : ground;
    input.camYaw = recentreYaw(input.camYaw, st.heading, d && d.dyn.speed < 0 ? 0 : speed, idleS, dt, d ? 2.5 : 1.2);
    const runT = Math.max(0, Math.min(1, (ground - SPEED.walk) / (SPEED.run - SPEED.walk)));
    const length = (d ? d.spec.arm + speed * 0.06 : ARM_WALK + (ARM_RUN - ARM_WALK) * runT) * input.zoom;
    const pivotY = PIVOT_Y + (d && !d.spec.twoWheeler ? 0.45 : 0);
    const cam = arm.update({ x: pos.x, y: pos.y + pivotY, z: pos.z, yaw: input.camYaw, pitch: input.camPitch, length }, dt, (x, y, z, dx, dy, dz, max) => {
      const hit = world.castRay(new rapier.Ray({ x, y, z }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, undefined, undefined, (c) => cityColliders.has(c.handle));
      return hit?.timeOfImpact;
    });
    // Squeezed in by a wall, rise to look over the head rather than into the back.
    const lift = Math.max(0, 2.2 - arm.length) * 0.35;
    // During a Metro ride the train view owns the camera (MetroRide.tsx).
    if (!playerPose.externalCamera) {
      camera.position.set(cam.x, cam.y + lift, cam.z);
      camera.lookAt(arm.pivot.x, arm.pivot.y + lift * 0.5, arm.pivot.z);
    }
    // Too close to the body to see past it: hide it rather than fill the screen.
    rig.root.visible = arm.length > 1.1 && !playerPose.hidden;
    playerPose.arm = arm.length;
    // A slightly wider view at speed.
    const fov = FOV + (d ? Math.min(9, speed * 0.35) : 3 * runT);
    st.fov += (fov - st.fov) * (1 - Math.exp(-dt * 3));
    if (camera instanceof PerspectiveCamera && Math.abs(camera.fov - st.fov) > 0.01) {
      camera.fov = st.fov;
      camera.updateProjectionMatrix();
    }
  });

  const spec = driving && SPECS[driving.kind];
  return (
    <RigidBody ref={body} colliders={false} lockRotations position={[spawn.x, spawn.y, spawn.z]} ccd>
      {spec ? (
        <group key={spec.kind}>
          <CuboidCollider args={[spec.body.hx, spec.body.hy, spec.body.hz]} position={[0, -BODY_UP + spec.body.clearance + spec.body.hy, 0]} friction={0} />
          {spec.wheels.map((w, i) => (
            <BallCollider key={i} args={[w.r]} position={[w.x, -BODY_UP + w.r, w.z]} friction={0} />
          ))}
        </group>
      ) : (
        <CapsuleCollider args={[0.5, 0.35]} friction={0} />
      )}
      <group ref={visual}>{vehicle && <primitive object={vehicle.ground} />}</group>
    </RigidBody>
  );
}
