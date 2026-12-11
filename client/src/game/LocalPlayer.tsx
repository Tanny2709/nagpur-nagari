import { useFrame, useThree } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { SPEED, TICK_RATE, type MoveMode } from "@nagari/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Vector3 } from "three";
import { consumeInteract, input, readMove } from "../input";
import { sendMove, setCorrectionHandler } from "../net";
import { useGame } from "../store";
import { Avatar, Scooter } from "./models";

const RIDE_DISTANCE_M = 2.5;
const JUMP_SPEED = 7.5;
const SCOOTER_ACCEL = 6;
const SCOOTER_BRAKE = 14;
const SCOOTER_REVERSE = 3;
const SCOOTER_TURN = 1.9; // rad/s at speed

const lookTarget = new Vector3();
const camGoal = new Vector3();

export function LocalPlayer() {
  const room = useGame((s) => s.room);
  const me = room?.state?.players?.get?.(room.sessionId);
  const spawn = useMemo(() => ({ x: me?.x ?? 0, y: me?.y ?? 2, z: me?.z ?? 10 }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const color: string = me?.color ?? "#ff8c1a";

  const body = useRef<RapierRigidBody>(null);
  const visual = useRef<Group>(null);
  const parked = useRef<Group>(null);
  const [mode, setMode] = useState<MoveMode>("walk");
  const s = useRef({
    mode: "walk" as MoveMode,
    heading: Math.PI, // facing north (-z)
    speed: 0,
    parkedAt: new Vector3(spawn.x + 2.5, 0, spawn.z),
    parkedHeading: Math.PI,
    sendAcc: 0,
    lastJump: 0,
    near: false,
  });
  const { camera } = useThree();

  useEffect(() => {
    setCorrectionHandler((m) => {
      body.current?.setTranslation(m, true);
      body.current?.setLinvel({ x: 0, y: 0, z: 0 }, true);
      s.current.speed = 0;
    });
    return () => setCorrectionHandler(undefined);
  }, []);

  useFrame((state, rawDt) => {
    const rb = body.current;
    if (!rb) return;
    const dt = Math.min(rawDt, 0.05);
    const st = s.current;
    const pos = rb.translation();
    const vel = rb.linvel();
    const move = readMove();

    // Fell through the world: put the player back at spawn.
    if (pos.y < -20) {
      rb.setTranslation(spawn, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      return;
    }

    // --- hop on / off the scooter ---
    const distToScooter = Math.hypot(pos.x - st.parkedAt.x, pos.z - st.parkedAt.z);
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
        rb.setTranslation({ x: st.parkedAt.x, y: pos.y + 0.1, z: st.parkedAt.z }, true);
        input.camYaw = st.heading + Math.PI;
      } else if (st.mode === "scooter") {
        st.mode = "walk";
        st.parkedAt.set(pos.x, 0, pos.z);
        st.parkedHeading = st.heading;
        st.speed = 0;
        // step off to the left of the scooter
        rb.setTranslation({ x: pos.x + Math.cos(st.heading) * 1.1, y: pos.y, z: pos.z - Math.sin(st.heading) * 1.1 }, true);
      }
      setMode(st.mode);
      useGame.setState({ mode: st.mode });
    }

    const grounded = Math.abs(vel.y) < 0.15 && state.clock.elapsedTime - st.lastJump > 0.35;

    if (st.mode === "walk") {
      // Camera-relative movement. Camera forward on the ground is (-sin yaw, -cos yaw).
      const len = Math.hypot(move.forward, move.right);
      let vx = 0;
      let vz = 0;
      if (len > 0.05) {
        const yaw = input.camYaw;
        const dx = (-Math.sin(yaw) * move.forward + Math.cos(yaw) * move.right) / len;
        const dz = (-Math.cos(yaw) * move.forward - Math.sin(yaw) * move.right) / len;
        const speed = (move.run ? SPEED.run : SPEED.walk) * Math.min(1, len);
        vx = dx * speed;
        vz = dz * speed;
        st.heading = lerpAngle(st.heading, Math.atan2(dx, dz), 1 - Math.exp(-dt * 12));
      }
      let vy = vel.y;
      if (move.jump && grounded) {
        vy = JUMP_SPEED;
        st.lastJump = state.clock.elapsedTime;
      }
      rb.setLinvel({ x: vx, y: vy, z: vz }, true);
    } else {
      // Arcade scooter: throttle/brake on forward axis, steer on right axis.
      // If we hit a wall, bleed off speed to what the body actually achieved.
      const actual = Math.hypot(vel.x, vel.z);
      if (Math.abs(st.speed) > actual + 2) st.speed = Math.sign(st.speed) * (actual + 2);

      const target = move.forward > 0 ? SPEED.scooter * move.forward : move.forward < 0 && st.speed <= 0.5 ? -SCOOTER_REVERSE : 0;
      const braking = move.forward < 0 && st.speed > 0.5;
      const rate = braking ? SCOOTER_BRAKE : move.forward === 0 ? 3 : SCOOTER_ACCEL;
      st.speed = approach(st.speed, braking ? 0 : target, rate * dt);

      const grip = Math.min(1, Math.abs(st.speed) / 4) * Math.sign(st.speed);
      st.heading -= move.right * SCOOTER_TURN * grip * dt;
      rb.setLinvel({ x: Math.sin(st.heading) * st.speed, y: vel.y, z: Math.cos(st.heading) * st.speed }, true);

      // Ease the camera in behind the rider.
      if (Math.abs(st.speed) > 1) input.camYaw = lerpAngle(input.camYaw, st.heading + Math.PI, 1 - Math.exp(-dt * 2.5));
    }

    if (visual.current) visual.current.rotation.y = st.heading;
    if (parked.current) {
      parked.current.position.set(st.parkedAt.x, 0.85, st.parkedAt.z);
      parked.current.rotation.y = st.parkedHeading;
    }

    // --- third-person camera ---
    const dist = st.mode === "scooter" ? 7.5 : 5.5;
    lookTarget.set(pos.x, pos.y + 1.1, pos.z);
    const cp = Math.cos(input.camPitch);
    camGoal.set(
      lookTarget.x + Math.sin(input.camYaw) * cp * dist,
      lookTarget.y + Math.sin(input.camPitch) * dist,
      lookTarget.z + Math.cos(input.camYaw) * cp * dist,
    );
    camera.position.lerp(camGoal, 1 - Math.exp(-dt * 10));
    camera.lookAt(lookTarget);

    // --- network: send our position at the server tick rate ---
    st.sendAcc += dt;
    if (st.sendAcc >= 1 / TICK_RATE) {
      st.sendAcc = 0;
      sendMove({ x: round(pos.x), y: round(pos.y), z: round(pos.z), ry: round(st.heading), mode: st.mode });
    }
  });

  return (
    <>
      <RigidBody ref={body} colliders={false} lockRotations position={[spawn.x, spawn.y, spawn.z]} ccd>
        <CapsuleCollider args={[0.5, 0.35]} friction={0} />
        <group ref={visual}>
          {mode === "scooter" && <Scooter />}
          <Avatar color={color} seated={mode === "scooter"} />
        </group>
      </RigidBody>
      <group ref={parked} visible={mode === "walk"}>
        <Scooter />
      </group>
    </>
  );
}

function approach(v: number, target: number, step: number) {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}

export function lerpAngle(a: number, b: number, t: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}
