// The player: a physics capsule that walks, runs, jumps and rides the scooter; the animated body
// on it (animator.ts → foot IK and look-at in ik.ts → rig.ts); and the spring-arm camera.

import { useFrame, useThree } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, type RapierRigidBody, useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, PerspectiveCamera } from "three";
import { SCOOTER_PARK, SPAWN, SPEED, type MoveMode } from "../config";
import { DEBUG_AT_START, START_AT } from "../debug";
import { consumeInteract, input, pollGamepad, readMove } from "../input";
import { useGame } from "../store";
import { cityColliders, groundAt } from "../world/ground";
import { street } from "../world/streetState";
import { approach, lerpAngle } from "../game/math";
import { FEET_Y, Scooter } from "../game/models";
import { Animator, type AnimState } from "./animator";
import { FootIK, type FootGround, LookAt, lookAngles } from "./ik";
import { HIP_SPREAD } from "./pose";
import { Rig } from "./rig";
import { recentreYaw, SpringArm } from "./springArm";

const RIDE_DISTANCE_M = 2.5;
/** Capsule centre above the feet (half-height 0.5 + radius 0.35); the scooter model shares it. */
const BODY_CENTRE_M = -FEET_Y;
const JUMP_SPEED = 7.5;
/** Walking speeds up and slows down at these rates (m/s²) rather than instantly. */
const WALK_ACCEL = 16;
const WALK_DECEL = 22;
const TURN_RATE = 11;
const SCOOTER_ACCEL = 6;
const SCOOTER_BRAKE = 14;
const SCOOTER_REVERSE = 3;
const SCOOTER_TURN = 1.9; // rad/s at speed
/** On the ground when the ground is within this of the capsule's base. */
const GROUND_SNAP_M = 0.12;
/** Camera arm lengths (m) before zoom, and the field of view. */
const ARM_WALK = 4.2;
const ARM_RUN = 4.9;
const ARM_SCOOTER = 6;
const FOV = 60;
/** The camera orbits this far above the capsule centre: about the shoulders. */
const PIVOT_Y = 0.6;
/** How far (m) the player notices walkers to glance at, and horns to turn to. */
const LOOK_WALKER_M = 6;
const LOOK_HONK_M = 30;
const LOOK_HONK_S = 1.6;

const LOOK = { shirt: "#ff8c1a", trousers: "#2f3640", skin: "#b07a4f", hair: "#1e1a17", shoes: "#4a3426" };

/** Where the player is this frame, for the traffic and walkers to react to, and the debug panel. */
export const playerPose = { x: 0, z: 0, ready: false, anim: "locomotion" as AnimState, ik: [0, 0, 0], grounded: true, arm: 0 };
// For tests and the debug tools: the player's state from the browser console.
if (typeof window !== "undefined" && DEBUG_AT_START) (window as unknown as { nagariPlayer: typeof playerPose }).nagariPlayer = playerPose;

export function LocalPlayer() {
  const spawn = START_AT ?? SPAWN;

  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<Group>(null);
  const parked = useRef<Group>(null);
  const [mode, setMode] = useState<MoveMode>("walk");
  const rig = useMemo(() => new Rig(LOOK), []);
  useEffect(() => () => rig.dispose(), [rig]);
  const parts = useMemo(() => ({ animator: new Animator(), feet: new FootIK(), look: new LookAt(), arm: new SpringArm() }), []);
  const s = useRef({
    mode: "walk" as MoveMode,
    heading: START_AT?.heading ?? Math.PI, // facing north (-z)
    speed: 0,
    // Walking velocity (m/s), eased towards what the stick asks for.
    vx: 0,
    vz: 0,
    // Within reach of the spawn, so E works straight away. y (body-centre height) is found by
    // a ray cast once the city has loaded.
    parkedX: SCOOTER_PARK.x as number,
    parkedY: Number.NaN,
    parkedZ: SCOOTER_PARK.z as number,
    parkedHeading: SCOOTER_PARK.heading as number,
    lastJump: 0,
    near: false,
    fov: FOV,
    // What the head is turned to, re-chosen a few times a second.
    lookTarget: undefined as { x: number; y: number; z: number } | undefined,
    lookPickIn: 0,
    pinned: false,
  });
  const { camera } = useThree();
  const rapierCtx = useRapier();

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
    playerPose.z = pos.z;
    playerPose.ready = true;

    // Fell through the world: put the player back at spawn.
    if (pos.y < -150) {
      rb.setTranslation(spawn, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      return;
    }

    /**
     * Distance down from (x, y, z) to the city's surface (or, with `any`, to anything but the
     * player), or undefined within `max`.
     */
    const down = (x: number, y: number, z: number, max: number, any = false) => {
      const ray = new rapier.Ray({ x, y, z }, { x: 0, y: -1, z: 0 });
      const hit = world.castRayAndGetNormal(ray, max, true, undefined, undefined, undefined, rb, any ? undefined : (c) => cityColliders.has(c.handle));
      return hit ? { toi: hit.timeOfImpact, n: hit.normal } : undefined;
    };

    if (Number.isNaN(st.parkedY) && useGame.getState().city?.status === "ready") {
      const g = groundAt(rapierCtx, st.parkedX, st.parkedZ);
      if (g !== undefined) st.parkedY = g + BODY_CENTRE_M;
    }

    // --- hop on / off the scooter ---
    const distToScooter = Math.hypot(pos.x - st.parkedX, pos.z - st.parkedZ);
    const near = st.mode === "walk" && distToScooter < RIDE_DISTANCE_M;
    if (near !== st.near) {
      st.near = near;
      useGame.setState({ nearScooter: near });
    }
    if (consumeInteract()) {
      if (st.mode === "walk" && near) {
        st.mode = "scooter";
        st.heading = st.parkedHeading;
        st.speed = 0;
        rb.setTranslation({ x: st.parkedX, y: Math.max(pos.y, st.parkedY) + 0.1, z: st.parkedZ }, true);
        input.camYaw = st.heading + Math.PI;
      } else if (st.mode === "scooter") {
        st.mode = "walk";
        [st.parkedX, st.parkedY, st.parkedZ] = [pos.x, pos.y, pos.z];
        st.parkedHeading = st.heading;
        st.speed = st.vx = st.vz = 0;
        // Step off to the left of the scooter.
        rb.setTranslation({ x: pos.x + Math.cos(st.heading) * 1.1, y: pos.y, z: pos.z - Math.sin(st.heading) * 1.1 }, true);
      }
      setMode(st.mode);
      useGame.setState({ mode: st.mode });
    }

    // On the ground: a short ray under the capsule finds it, and not just after a jump.
    // The centre first; resting on a kerb's edge, the capsule's rim may be what touches.
    const touching = (dx: number, dz: number, extra: number) => !!down(pos.x + dx, pos.y, pos.z + dz, BODY_CENTRE_M + GROUND_SNAP_M + extra, true);
    let jumped = false;
    const grounded =
      state.clock.elapsedTime - st.lastJump > 0.3 &&
      (touching(0, 0, 0) || touching(0.25, 0, 0.06) || touching(-0.25, 0, 0.06) || touching(0, 0.25, 0.06) || touching(0, -0.25, 0.06));

    if (st.mode === "walk") {
      // Camera-relative movement. Camera forward on the ground is (-sin yaw, -cos yaw).
      const len = Math.hypot(move.forward, move.right);
      let wx = 0;
      let wz = 0;
      if (len > 0.05) {
        const yaw = input.camYaw;
        const dx = (-Math.sin(yaw) * move.forward + Math.cos(yaw) * move.right) / len;
        const dz = (-Math.cos(yaw) * move.forward - Math.sin(yaw) * move.right) / len;
        const speed = (move.run ? SPEED.run : SPEED.walk) * Math.min(1, len);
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
        st.lastJump = state.clock.elapsedTime;
        jumped = true;
      }
      // Walked into a wall: don't keep pushing at full speed.
      const actual = Math.hypot(vel.x, vel.z), wanted = Math.hypot(st.vx, st.vz);
      if (wanted > actual + 2.5) [st.vx, st.vz] = [(st.vx / wanted) * (actual + 2.5), (st.vz / wanted) * (actual + 2.5)];
      rb.setLinvel({ x: st.vx, y: vy, z: st.vz }, true);
    } else {
      // Arcade scooter: throttle/brake on forward axis (and the triggers), steer on right axis.
      // If we hit a wall, bleed off speed to what the body actually achieved.
      const actual = Math.hypot(vel.x, vel.z);
      if (Math.abs(st.speed) > actual + 2) st.speed = Math.sign(st.speed) * (actual + 2);

      const thr = move.throttle;
      const target = thr > 0 ? SPEED.scooter * thr : thr < 0 && st.speed <= 0.5 ? -SCOOTER_REVERSE : 0;
      const braking = thr < 0 && st.speed > 0.5;
      const rate = braking ? SCOOTER_BRAKE * -thr : thr === 0 ? 3 : SCOOTER_ACCEL;
      st.speed = approach(st.speed, braking ? 0 : target, rate * dt);

      const grip = Math.min(1, Math.abs(st.speed) / 4) * Math.sign(st.speed);
      st.heading -= move.right * SCOOTER_TURN * grip * dt;
      rb.setLinvel({ x: Math.sin(st.heading) * st.speed, y: vel.y, z: Math.cos(st.heading) * st.speed }, true);
    }

    // Standing still on the ground, pin the body sideways: the capsule has no friction (so it
    // slides along walls), and gravity would otherwise creep it down any slope.
    const still = grounded && Math.hypot(move.forward, move.right) < 0.05 && (st.mode === "walk" ? Math.hypot(st.vx, st.vz) < 0.05 : Math.abs(st.speed) < 0.05 && move.throttle === 0);
    if (still !== st.pinned) {
      st.pinned = still;
      rb.setEnabledTranslations(!still, true, !still, true);
    }

    // --- the body: animation, then feet on the ground, then the head ---
    const riding = st.mode === "scooter";
    const ground = Math.hypot(vel.x, vel.z);
    const { animator, feet, look, arm } = parts;
    const pose = animator.update(dt, { speed: riding ? 0 : ground, grounded, vy: vel.y, riding, steer: riding ? -move.right * Math.min(1, Math.abs(st.speed) / 4) : 0, jumped });
    playerPose.anim = animator.state;

    const footWeight = !riding && grounded && (animator.state === "locomotion" || animator.state === "land") ? 1 : 0;
    const fwdX = Math.sin(st.heading), fwdZ = Math.cos(st.heading);
    const sense = (side: 0 | 1): FootGround => {
      if (!footWeight) return { rise: undefined, slope: 0 };
      // Left of the body (+x in its frame) is (cos h, -sin h) in the world.
      const sx = side ? -HIP_SPREAD : HIP_SPREAD;
      const x = pos.x + fwdX * 0.05 + Math.cos(st.heading) * sx;
      const z = pos.z + fwdZ * 0.05 - Math.sin(st.heading) * sx;
      const hit = down(x, pos.y, z, BODY_CENTRE_M + 0.5);
      if (!hit) return { rise: undefined, slope: 0 };
      return { rise: BODY_CENTRE_M - hit.toi, slope: Math.atan2(-(hit.n.x * fwdX + hit.n.z * fwdZ), hit.n.y) };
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
          const d = Math.hypot(p.x - pos.x, p.z - pos.z);
          if (d < best && lookAngles(p.x - head.x, 0, p.z - head.z, st.heading)) [best, st.lookTarget] = [d, { x: p.x, y: p.y + 1.55, z: p.z }];
        }
      }
    }
    let lookAt = st.lookTarget ? lookAngles(st.lookTarget.x - head.x, st.lookTarget.y - head.y, st.lookTarget.z - head.z, st.heading) : undefined;
    if (!lookAt && !riding && ground < 0.3) {
      // Camera forward on the ground is (-sin yaw, -cos yaw).
      lookAt = lookAngles(-Math.sin(input.camYaw), -0.1, -Math.cos(input.camYaw), st.heading);
    }
    look.apply(pose, lookAt, dt);
    rig.apply(pose, riding);

    if (visual.current) visual.current.rotation.y = st.heading;
    if (parked.current) {
      parked.current.visible = st.mode === "walk" && !Number.isNaN(st.parkedY);
      parked.current.position.set(st.parkedX, st.parkedY, st.parkedZ);
      parked.current.rotation.y = st.parkedHeading;
    }

    // --- spring-arm camera ---
    const idleS = (performance.now() - input.cameraMovedAt) / 1000;
    const travel = riding ? Math.abs(st.speed) : ground;
    input.camYaw = recentreYaw(input.camYaw, st.heading, riding && st.speed < 0 ? 0 : travel, idleS, dt, riding ? 2.5 : 1.2);
    const runT = Math.max(0, Math.min(1, (ground - SPEED.walk) / (SPEED.run - SPEED.walk)));
    const length = (riding ? ARM_SCOOTER + Math.abs(st.speed) * 0.06 : ARM_WALK + (ARM_RUN - ARM_WALK) * runT) * input.zoom;
    const cam = arm.update({ x: pos.x, y: pos.y + PIVOT_Y, z: pos.z, yaw: input.camYaw, pitch: input.camPitch, length }, dt, (x, y, z, dx, dy, dz, max) => {
      const hit = world.castRay(new rapier.Ray({ x, y, z }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, undefined, undefined, (c) => cityColliders.has(c.handle));
      return hit?.timeOfImpact;
    });
    // Squeezed in by a wall, rise to look over the head rather than into the back.
    const lift = Math.max(0, 2.2 - arm.length) * 0.35;
    camera.position.set(cam.x, cam.y + lift, cam.z);
    camera.lookAt(arm.pivot.x, arm.pivot.y + lift * 0.5, arm.pivot.z);
    // Too close to the body to see past it: hide it rather than fill the screen.
    rig.root.visible = arm.length > 1.1;
    playerPose.arm = arm.length;
    // A slightly wider view at speed.
    const fov = FOV + (riding ? Math.min(8, Math.abs(st.speed) * 0.5) : 3 * runT);
    st.fov += (fov - st.fov) * (1 - Math.exp(-dt * 3));
    if (camera instanceof PerspectiveCamera && Math.abs(camera.fov - st.fov) > 0.01) {
      camera.fov = st.fov;
      camera.updateProjectionMatrix();
    }
  });

  return (
    <>
      <RigidBody ref={body} colliders={false} lockRotations position={[spawn.x, spawn.y, spawn.z]} ccd>
        <CapsuleCollider args={[0.5, 0.35]} friction={0} />
        <group ref={visual}>
          {mode === "scooter" && <Scooter />}
          <primitive object={rig.root} />
        </group>
      </RigidBody>
      <group ref={parked} visible={false}>
        <Scooter />
      </group>
    </>
  );
}
