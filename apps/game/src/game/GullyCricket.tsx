// Gully cricket on a side street (rules in cricket.ts). The camera stands behind the batter;
// Space, a click or a tap (A on a gamepad) swings, A/D or the stick (or where you tap) aims,
// and holding Shift (or the right mouse button, or B) lofts it. Esc stops.

import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from "three";
import { input, onUiAction } from "../input";
import { mulberry32 } from "./math";
import { playerPose } from "../player/LocalPlayer";
import { groundAt } from "../world/ground";
import { type Spot, endActivity } from "./activities";
import { BALLS, ballAt, type Delivery, delivery, describe, FIELDERS, type Outcome, PITCH_M, play, WICKETS } from "./cricket";
import { clearMinigameHud, figure, shout, useMinigameHud } from "./minigame";
import { earn, equipped, record, toast, unlock } from "./progress";

const RUN_UP_S = 1.4;
const AFTER_S = 2.2;

type Phase = { kind: "runup"; t: number } | { kind: "ball"; t: number; d: Delivery; swing?: number; aim: number; loft: boolean } | { kind: "after"; t: number; o: Outcome; d: Delivery };

export function GullyCricket({ spot }: { spot: Spot }) {
  const camera = useThree((s) => s.camera);
  const ctx = useRapier();
  const y = useMemo(() => groundAt(ctx, spot.x, spot.z) ?? 0, [ctx, spot]);
  const rand = useMemo(() => mulberry32((Date.now() & 0xffff) + 1), []);
  const f = useMemo(() => new Vector3(Math.sin(spot.heading), 0, Math.cos(spot.heading)), [spot]);
  const r = useMemo(() => new Vector3(f.z, 0, -f.x), [f]); // the batter's right, facing along f
  const at = (along: number, across: number, up: number, out = new Vector3()) =>
    out
      .set(spot.x, y + up, spot.z)
      .addScaledVector(f, along)
      .addScaledVector(r, across);

  const scene = useMemo(() => {
    const g = new Group();
    const wood = new MeshStandardMaterial({ color: "#e8dcc0" });
    const stumps = (along: number) => {
      for (const dx of [-0.11, 0, 0.11]) {
        const s = new Mesh(new CylinderGeometry(0.02, 0.02, 0.71, 6), wood);
        at(along, dx, 0.355, s.position);
        g.add(s);
      }
    };
    stumps(-0.6);
    stumps(PITCH_M + 0.4);
    const batter = figure(equipped("shirt") ?? "#ff8c1a");
    at(0, -0.25, 0, batter.position);
    batter.rotation.y = spot.heading;
    const bat = new Mesh(new BoxGeometry(0.1, 0.82, 0.04), new MeshStandardMaterial({ color: "#c9a26b" }));
    bat.position.set(0.3, 0.9, 0.15);
    batter.add(bat);
    const bowler = figure("#1565c0");
    bowler.rotation.y = spot.heading + Math.PI;
    const fielders = FIELDERS.map((fd, i) => {
      const p = figure(["#2e7d32", "#ad1457", "#f9a825"][i]);
      at(Math.cos(fd.angle) * fd.distance, Math.sin(fd.angle) * fd.distance, 0, p.position);
      p.rotation.y = spot.heading + Math.PI;
      return p;
    });
    const ball = new Mesh(new SphereGeometry(0.06, 10, 8), new MeshStandardMaterial({ color: "#d4e157", emissive: "#3a4a00" }));
    g.add(batter, bowler, ball, ...fielders);
    return { g, bat, bowler, ball };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot, y]);

  const st = useRef({ phase: { kind: "runup", t: 0 } as Phase, balls: 0, runs: 0, wickets: 0, swingQueued: false, loftHeld: false, aimPointer: 0, done: false });

  const finish = () => {
    const s = st.current;
    if (s.done) return;
    s.done = true;
    if (s.balls > 0) {
      if (record("cricket", s.runs)) toast(`New best: ${s.runs} runs`);
      if (s.runs >= 30) unlock("gully-legend", "Gully legend (30 runs in an innings)");
      earn(s.runs, `${s.runs} runs`);
    }
    endActivity();
  };

  useEffect(() => {
    playerPose.hidden = true;
    const swing = () => (st.current.swingQueued = true);
    const key = (e: KeyboardEvent) => e.code === "Space" && !e.repeat && swing();
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest("button")) return;
      st.current.aimPointer = (e.clientX / window.innerWidth) * 2 - 1;
      if (e.button === 2) st.current.loftHeld = true;
      swing();
    };
    const up = (e: PointerEvent) => e.button === 2 && (st.current.loftHeld = false);
    const menu = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("contextmenu", menu);
    const off = onUiAction((a) => a === "close" && finish());
    useMinigameHud.setState({ title: `Gully cricket ${spot.name}`, hint: "Space / click / A to swing · A D or stick to aim · hold Shift / right button / B to loft · Esc to stop" });
    return () => {
      playerPose.hidden = false;
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("contextmenu", menu);
      off();
      clearMinigameHud();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tmp = useMemo(() => new Vector3(), []);
  const padWas = useRef(false);
  useFrame((_, dt) => {
    const s = st.current;
    if (s.done) return;
    // The camera: behind and above the batter, down the pitch.
    at(-4.2, 0.4, 2.1, camera.position);
    camera.lookAt(at(9, 0, 0.6, tmp));
    // Gamepad A swings (on the press), RB lofts.
    const padA = input.pad.jump;
    if (padA && !padWas.current) s.swingQueued = true;
    padWas.current = padA;
    const keys = input.keys;
    const aim = Math.max(-1, Math.min(1, (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0) + input.pad.x + input.joyX || s.aimPointer));
    const loft = s.loftHeld || keys.has("ShiftLeft") || keys.has("ShiftRight") || input.pad.run || input.touchRun;

    const p = s.phase;
    p.t += dt;
    const { ball, bowler, bat } = scene;
    if (p.kind === "runup") {
      s.swingQueued = false;
      at(PITCH_M + 1 + 7 * Math.max(0, 1 - p.t / RUN_UP_S), 0.35, 0, bowler.position);
      ball.visible = false;
      bat.rotation.x = 0;
      if (p.t >= RUN_UP_S) s.phase = { kind: "ball", t: 0, d: delivery(rand), aim: 0, loft: false };
    } else if (p.kind === "ball") {
      const b = ballAt(p.d, p.t);
      ball.visible = true;
      at(b.along, b.x, b.y, ball.position);
      if (s.swingQueued && p.swing === undefined) Object.assign(p, { swing: p.t, aim, loft });
      s.swingQueued = false;
      if (p.swing !== undefined) bat.rotation.x = -Math.min(1.8, (p.t - p.swing) * 14);
      if (p.t > p.d.time + 0.16) {
        const o = play(p.d, p.swing, p.aim, p.loft, rand);
        s.balls++;
        if (o.kind === "runs") s.runs += o.runs;
        if (o.kind === "out") s.wickets++;
        shout(describe(o));
        s.phase = { kind: "after", t: 0, o, d: p.d };
      }
    } else {
      // The ball's flight after the shot (out of sight soon enough for the long ones).
      const o = p.o;
      if (o.kind !== "dot" && !(o.kind === "out" && o.how === "bowled")) {
        const k = Math.min(1, p.t / (AFTER_S * 0.8));
        const dist = o.distance * (o.lofted ? k : 1 - (1 - k) ** 2);
        const h = o.lofted ? 4 * k * (1 - k) * Math.max(4, o.distance * 0.35) : 0.06;
        at(Math.cos(o.angle) * dist, Math.sin(o.angle) * dist, h, ball.position);
      }
      if (p.t >= AFTER_S) {
        if (s.balls >= BALLS || s.wickets >= WICKETS) {
          shout(`${s.runs} runs`, 2.5);
          finish();
          return;
        }
        s.phase = { kind: "runup", t: 0 };
      }
    }
    const hud = useMinigameHud.getState();
    const line = `${s.runs}/${s.wickets} · ball ${Math.min(BALLS, s.balls + (s.phase.kind === "after" ? 0 : 1))} of ${BALLS}`;
    if (hud.lines[0] !== line) useMinigameHud.setState({ lines: [line, `Aim ${aim < -0.3 ? "left" : aim > 0.3 ? "right" : "straight"}${loft ? " · lofted" : ""}`] });
    else if (hud.lines[1] !== `Aim ${aim < -0.3 ? "left" : aim > 0.3 ? "right" : "straight"}${loft ? " · lofted" : ""}`)
      useMinigameHud.setState({ lines: [line, `Aim ${aim < -0.3 ? "left" : aim > 0.3 ? "right" : "straight"}${loft ? " · lofted" : ""}`] });
  });

  return <primitive object={scene.g} />;
}
