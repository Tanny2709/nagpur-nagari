// Kite flying (rules in kite.ts): hold Space, the mouse or a finger (A on a gamepad) to pull,
// let go to pay out line; A/D, the stick or where you hold steers. Cross a rival's line and keep
// pulling to cut it. Two minutes, or until your own kite is cut or comes down. Esc stops.

import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { BufferAttribute, BufferGeometry, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { input, onUiAction } from "../input";
import { playerPose } from "../player/LocalPlayer";
import { groundAt } from "../world/ground";
import { type Spot, endActivity } from "./activities";
import { kiteOffset, newKite, type Pech, ROUND_S, segDist, stepKite, stepPech } from "./kite";
import { mulberry32 } from "./math";
import { clearMinigameHud, figure, shout, useMinigameHud } from "./minigame";
import { earn, equipped, record, toast, unlock } from "./progress";

const RIVALS = 3;
const CROSS_M = 2.6;
const COLOURS = ["#e53935", "#fdd835", "#1e88e5", "#8e24aa", "#43a047", "#fb8c00"];

interface Rival {
  anchor: Vector3;
  pos: Vector3;
  target: Vector3;
  strength: number;
  /** Seconds left falling after being cut (then a new rival takes off). */
  falling: number;
  mesh: Mesh;
  retarget: number;
}

function kiteMesh(colour: string) {
  const g = new BufferGeometry();
  // A diamond (patang) with a small tail, facing +z.
  const v = [0, 0.75, 0, -0.55, 0, 0, 0, -0.65, 0, 0.55, 0, 0, 0, -0.65, 0, -0.12, -0.95, 0, 0.12, -0.95, 0];
  g.setAttribute("position", new BufferAttribute(new Float32Array(v), 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6]);
  g.computeVertexNormals();
  const m = new Mesh(g, new MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.55, side: DoubleSide, roughness: 0.7 }));
  // Bigger than life (a patang is about half a metre) so it reads at 40-100 m.
  m.scale.setScalar(2.2);
  return m;
}

export function KiteFlying({ spot }: { spot: Spot }) {
  const camera = useThree((s) => s.camera);
  const ctx = useRapier();
  const y = useMemo(() => groundAt(ctx, spot.x, spot.z) ?? 0, [ctx, spot]);
  const rand = useMemo(() => mulberry32((Date.now() & 0xffff) + 7), []);
  // Downwind: one of the ways with open sky (ActivitiesView checked), else anywhere.
  const windH = useMemo(() => (spot.winds?.length ? spot.winds[Math.floor(rand() * spot.winds.length)] : rand() * Math.PI * 2), [rand, spot]);
  const w = useMemo(() => new Vector3(Math.sin(windH), 0, Math.cos(windH)), [windH]); // downwind
  const r = useMemo(() => new Vector3(w.z, 0, -w.x), [w]); // the flyer's right, facing downwind
  const hand = useMemo(() => new Vector3(spot.x, y + 1.4, spot.z), [spot, y]);

  const scene = useMemo(() => {
    const g = new Group();
    const flyer = figure(equipped("shirt") ?? "#ff8c1a");
    flyer.position.set(spot.x, y, spot.z);
    flyer.rotation.y = windH;
    const mine = kiteMesh("#ff8c1a");
    const rivals: Rival[] = Array.from({ length: RIVALS }, (_, i) => {
      const side = i - 1;
      // Rivals fly from rooftops downwind and to the sides.
      const anchor = hand
        .clone()
        .addScaledVector(w, 35 + 15 * i)
        .addScaledVector(r, side * 45)
        .setY(y + 10);
      const pos = anchor
        .clone()
        .addScaledVector(w, 30)
        .setY(y + 40);
      const mesh = kiteMesh(COLOURS[(i * 2 + 1) % COLOURS.length]);
      return { anchor, pos, target: pos.clone(), strength: 0.2 + 0.2 * i, falling: 0, mesh, retarget: 0 };
    });
    const lines = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
    lines.geometry.setAttribute("position", new BufferAttribute(new Float32Array((RIVALS + 1) * 6), 3));
    lines.geometry.setAttribute("color", new BufferAttribute(new Float32Array((RIVALS + 1) * 6), 3));
    lines.frustumCulled = false;
    g.add(flyer, mine, lines, ...rivals.map((rv) => rv.mesh));
    return { g, mine, rivals, lines };
  }, [spot, y, hand, w, r, windH]);

  const st = useRef({ kite: newKite(), t: 0, cuts: 0, pull: false, steerPointer: 0, pech: undefined as (Pech & { rival: Rival }) | undefined, done: false, fallen: 0 });

  const finish = () => {
    const s = st.current;
    if (s.done) return;
    s.done = true;
    if (record("kite", s.cuts) && s.cuts > 0) toast(`New best: ${s.cuts} kites cut`);
    if (s.cuts >= 3) unlock("patang-ustad", "Patang ustad (3 kites cut in a round)");
    earn(s.cuts * 15 + (s.t > 30 ? 5 : 0), s.cuts ? `${s.cuts} kite${s.cuts > 1 ? "s" : ""} cut` : "kite flying");
    endActivity();
  };

  useEffect(() => {
    playerPose.hidden = true;
    const s = st.current;
    const key = (e: KeyboardEvent) => e.code === "Space" && (s.pull = e.type === "keydown");
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest("button")) return;
      s.pull = true;
      s.steerPointer = (e.clientX / window.innerWidth) * 2 - 1;
    };
    const move = (e: PointerEvent) => s.pull && (s.steerPointer = (e.clientX / window.innerWidth) * 2 - 1);
    const up = () => {
      s.pull = false;
      s.steerPointer = 0;
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    const off = onUiAction((a) => a === "close" && finish());
    useMinigameHud.setState({ title: `Kite flying ${spot.name}`, hint: "Hold Space / mouse / A to pull · let go to give line · A D or stick to steer · cross a line and pull to cut · Esc to stop" });
    return () => {
      playerPose.hidden = false;
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      off();
      clearMinigameHud();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tmp = useMemo(() => ({ a: new Vector3(), b: new Vector3() }), []);
  useFrame((_, rawDt) => {
    const s = st.current;
    if (s.done) return;
    const dt = Math.min(rawDt, 0.05);
    s.t += dt;
    const keys = input.keys;
    const pull = s.pull || input.pad.jump;
    const steer = Math.max(-1, Math.min(1, (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0) + input.pad.x + input.joyX + s.steerPointer));

    // Your kite, unless it's been cut and is falling.
    const { mine, rivals, lines } = scene;
    if (s.fallen > 0) {
      s.fallen -= dt;
      mine.position.addScaledVector(w, dt * 6).y -= dt * 5;
      mine.rotation.z += dt * 4;
      if (s.fallen <= 0) finish();
    } else {
      const flying = s.pech ? stepKite(s.kite, false, 0, 0) : stepKite(s.kite, pull, steer, dt);
      if (!flying) {
        shout("Your kite came down", 2);
        s.fallen = 1.5;
      }
      const o = kiteOffset(s.kite);
      mine.position.copy(hand).addScaledVector(r, o.x).addScaledVector(w, o.z).y += o.y;
      mine.lookAt(hand);
      mine.rotation.z += Math.sin(s.t * 3) * 0.15;
    }

    // Rivals wander, and now and then come for your kite.
    for (const rv of rivals) {
      if (rv.falling > 0) {
        rv.falling -= dt;
        rv.pos.addScaledVector(w, dt * 6).y -= dt * 6;
        rv.mesh.rotation.z += dt * 5;
        if (rv.falling <= 0) {
          rv.strength = Math.min(1, rv.strength + 0.15);
          rv.pos
            .copy(rv.anchor)
            .addScaledVector(w, 20)
            .setY(y + 30);
          const m = rv.mesh.material as MeshStandardMaterial;
          m.color.set(COLOURS[Math.floor(rand() * COLOURS.length)]);
          m.emissive.copy(m.color);
        }
      } else if (s.pech?.rival !== rv) {
        if ((rv.retarget -= dt) <= 0) {
          rv.retarget = 3 + rand() * 4;
          if (rand() < 0.35 + 0.3 * rv.strength && s.fallen <= 0) rv.target.copy(mine.position).add(tmp.a.set(rand() * 6 - 3, rand() * 4 - 2, rand() * 6 - 3));
          else
            rv.target
              .copy(hand)
              .addScaledVector(w, 35 + rand() * 50)
              .addScaledVector(r, (rand() - 0.5) * 80)
              .setY(y + 25 + rand() * 45);
        }
        tmp.a.subVectors(rv.target, rv.pos);
        const d = tmp.a.length();
        if (d > 0.1) rv.pos.addScaledVector(tmp.a, Math.min(1, (dt * (4 + 3 * rv.strength)) / d));
        rv.mesh.lookAt(rv.anchor);
      }
      rv.mesh.position.copy(rv.pos);
    }

    // Lines crossing: a pech.
    if (!s.pech && s.fallen <= 0) {
      const me = mine.position.toArray();
      const h = hand.toArray();
      for (const rv of rivals) {
        if (rv.falling > 0) continue;
        const them = rv.pos.toArray();
        if (segDist(me, rv.anchor.toArray(), them) < CROSS_M || segDist(them, h, me) < CROSS_M) {
          s.pech = { balance: 0, strength: rv.strength, rival: rv };
          shout("Pech!", 1.2);
          break;
        }
      }
    }
    if (s.pech) {
      const res = stepPech(s.pech, pull, s.kite.line, dt, rand);
      if (res === "cut") {
        s.cuts++;
        s.pech.rival.falling = 3;
        shout("Woh kaata!", 1.8);
        s.pech = undefined;
      } else if (res === "lost") {
        shout("Your line's cut!", 2);
        s.fallen = 2.5;
        s.pech = undefined;
      }
    }

    // Lines: yours orange, theirs grey, red in a pech.
    const pos = lines.geometry.attributes.position as BufferAttribute;
    const col = lines.geometry.attributes.color as BufferAttribute;
    const set = (i: number, a: Vector3, b: Vector3, c: number[]) => {
      pos.setXYZ(2 * i, a.x, a.y, a.z);
      pos.setXYZ(2 * i + 1, b.x, b.y, b.z);
      col.setXYZ(2 * i, c[0], c[1], c[2]);
      col.setXYZ(2 * i + 1, c[0], c[1], c[2]);
    };
    set(0, hand, mine.position, s.pech ? [1, 0.2, 0.2] : [1, 0.6, 0.2]);
    rivals.forEach((rv, i) => set(i + 1, rv.anchor, rv.falling > 0 ? rv.anchor : rv.pos, s.pech?.rival === rv ? [1, 0.2, 0.2] : [0.85, 0.85, 0.85]));
    pos.needsUpdate = col.needsUpdate = true;

    // The camera behind the flyer, looking up past them at the kite.
    camera.position.copy(hand).addScaledVector(w, -5).y += 0.8;
    tmp.b.copy(hand).lerp(mine.position, 0.75);
    camera.lookAt(tmp.b);

    const left = Math.max(0, ROUND_S - s.t);
    const pechLine = s.pech ? `Pech: ${"▮".repeat(Math.round((s.pech.balance + 1) * 5))}${"▯".repeat(10 - Math.round((s.pech.balance + 1) * 5))}` : `Line out ${Math.round(s.kite.line)} m`;
    const lines2 = [`${s.cuts} cut · ${Math.ceil(left)} s left`, pechLine];
    const hud = useMinigameHud.getState();
    if (hud.lines[0] !== lines2[0] || hud.lines[1] !== lines2[1]) useMinigameHud.setState({ lines: lines2 });
    if (left <= 0 && s.fallen <= 0) {
      shout(`${s.cuts} cut`, 2);
      finish();
    }
  });

  return <primitive object={scene.g} />;
}
