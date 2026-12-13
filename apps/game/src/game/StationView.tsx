// Renders the walkable station's markers (ticket counter, kiosk, escalators, board, exit) and the
// signage, and drives the flow each frame: advance any escalator ride, find the marker in reach for
// the prompt, and act on E (metro2 MT1/MT2). The floors and walls are colliders from Metro.tsx.

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, CylinderGeometry, BoxGeometry, Sprite, SpriteMaterial } from "three";
import { consumeInteract } from "../input";
import { DEBUG_AT_START } from "../debug";
import { teleportPlayerTo } from "../player/LocalPlayer";
import { playerPose } from "../player/LocalPlayer";
import { markerDist, markers, stepStation, useStation } from "./stationFlow";
import { usePlayerCtx } from "./playerContext";

/** Reach (m) to use a marker. */
const REACH_M = 3.2;

export function StationView() {
  const phase = useStation((s) => s.phase);

  // A pool of marker pillars (a glowing post with a floating label) reused across levels.
  const pool = useMemo(() => {
    const g = new Group();
    const items = Array.from({ length: 6 }, () => {
      const post = new Mesh(new CylinderGeometry(0.25, 0.25, 2.2, 16), new MeshStandardMaterial({ color: "#ffffff", emissive: "#000000" }));
      post.position.y = 1.1;
      const halo = new Mesh(new CylinderGeometry(0.5, 0.5, 2.4, 18, 1, true), new MeshBasicMaterial({ color: "#ffd54f", transparent: true, opacity: 0.22, depthWrite: false }));
      halo.position.y = 1.2;
      const sign = new Sprite(new SpriteMaterial({ transparent: true, depthWrite: false }));
      sign.position.y = 2.7;
      sign.center.set(0.5, 0);
      const m = new Group();
      m.add(post, halo, sign);
      m.visible = false;
      g.add(m);
      return { group: m, post, sign };
    });
    return { g, items };
  }, []);

  useFrame((_, dt) => {
    if (phase === "none") {
      pool.items.forEach((it) => (it.group.visible = false));
      return;
    }
    stepStation(dt);
    const inEscalator = !!useStation.getState().esc;
    const ms = inEscalator ? [] : markers();
    if (DEBUG_AT_START) {
      (window as unknown as { nagariStationMarkers: () => unknown }).nagariStationMarkers = () => ms.map((m) => ({ id: m.id, label: m.label(), pos: m.pos }));
      (window as unknown as { nagariStationTo: (i: number) => void }).nagariStationTo = (i) => ms[i] && teleportPlayerTo(ms[i].pos[0], ms[i].pos[1], ms[i].pos[2]);
      (window as unknown as { nagariStationDbg: () => unknown }).nagariStationDbg = () => ({ phaseVar: phase, phaseStore: useStation.getState().phase, esc: !!useStation.getState().esc, station: useStation.getState().station?.name, ms: ms.length });
    }

    // Place a pillar on each marker; find the nearest in reach.
    let near: { label: string; act: () => void; d: number } | undefined;
    pool.items.forEach((it, i) => {
      const m = ms[i];
      it.group.visible = !!m;
      if (!m) return;
      it.group.position.set(m.pos[0], m.pos[1], m.pos[2]);
      setLabel(it.sign, m.label(), m.colour);
      (it.post.material as MeshStandardMaterial).emissive.set(m.colour);
      const d = markerDist(m);
      if (d < REACH_M && (!near || d < near.d)) near = { label: m.label(), act: m.act, d };
    });

    const prompt = near && { label: near.label, act: near.act };
    if (prompt?.label !== useStation.getState().prompt?.label) useStation.setState({ prompt });

    // E acts on the nearest marker — only when not on an escalator and player has control.
    const ctx = usePlayerCtx.getState().ctx;
    if (!inEscalator && near && (ctx === "CONCOURSE" || ctx === "PLATFORM") && consumeInteract()) near.act();
  });

  return <primitive object={pool.g} />;
}

const texCache = new Map<string, CanvasTexture>();
function setLabel(sign: Sprite, text: string, colour: string) {
  const key = colour + "|" + text;
  if (sign.userData.key === key) return;
  sign.userData.key = key;
  let tex = texCache.get(key);
  if (!tex) {
    const pad = 16;
    const font = "26px system-ui, sans-serif";
    const g0 = document.createElement("canvas").getContext("2d")!;
    g0.font = font;
    const w = Math.ceil(g0.measureText(text).width) + pad * 2;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = 44;
    const g = c.getContext("2d")!;
    g.font = font;
    g.textBaseline = "middle";
    g.fillStyle = "rgba(20,16,12,0.85)";
    roundRect(g, 1, 1, w - 2, 42, 10);
    g.fill();
    g.fillStyle = colour;
    g.fillRect(1, 1, 6, 42);
    g.fillStyle = "#fff";
    g.fillText(text, pad, 23);
    tex = new CanvasTexture(c);
    texCache.set(key, tex);
  }
  const m = sign.material as SpriteMaterial;
  m.map = tex;
  m.needsUpdate = true;
  const img = tex.image as HTMLCanvasElement;
  sign.scale.set((1.2 * img.width) / img.height, 1.2, 1);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// Keep the box import used (station dressing could extend this later).
void BoxGeometry;
