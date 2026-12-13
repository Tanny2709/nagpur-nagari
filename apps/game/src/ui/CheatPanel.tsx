// Cheat/debug panel: press ` (backtick / ~) to toggle.
// Spawn any vehicle in front of you, add coins, or toggle god-speed.
// Uses the Rapier context from the nearest Physics provider (safe to call from outside Canvas via
// the rapierRef workaround — but here we pull from the Canvas via a forwarded store).

import { useEffect, useRef, useState } from "react";
import { useRapier } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { groundAt } from "../world/ground";
import { parked } from "../vehicles/parked";
import { requestEnter } from "../player/LocalPlayer";
import { playerPose } from "../player/LocalPlayer";
import { input } from "../input";
import { earn } from "../game/progress";
import { type DriveKind, SPECS } from "../vehicles/specs";

/** Singleton rapier context grabbed from inside the Canvas. */
let rapierCtx: ReturnType<typeof useRapier> | undefined;

/** R3F component placed inside the Canvas to capture the Rapier context. */
export function CheatRapierBridge() {
  rapierCtx = useRapier();
  useFrame(() => {}); // keep subscribed
  return null;
}

// ── Vehicle colours per kind ─────────────────────────────────────────────────
const PAINTS: Record<DriveKind, string[]> = {
  car: ["#d9381e", "#1f4f9e", "#2e7d3a", "#f0f0ee", "#1d1d1f"],
  auto: ["#1d1d1f", "#b22222", "#24477e"],
  motorbike: ["#e8c21a", "#2e7d3a", "#1d1d1f"],
  scooter: ["#d9381e", "#f2f2f0", "#1d1d1f", "#9e1f1f"],
};

function randomPaint(kind: DriveKind) {
  const p = PAINTS[kind];
  return p[Math.floor(Math.random() * p.length)];
}

/** Spawn a vehicle 7 m in front of the player (facing the same way as the camera) and board it. */
function spawnVehicle(kind: DriveKind) {
  const ctx = rapierCtx;
  if (!ctx) return;
  const yaw = input.camYaw;
  // Camera faces -z by default (yaw = 0); spawn ahead of that direction.
  const spawnX = playerPose.x - Math.sin(yaw) * 7;
  const spawnZ = playerPose.z - Math.cos(yaw) * 7;
  const y = groundAt(ctx, spawnX, spawnZ) ?? playerPose.y;
  const v = parked.add({ kind, x: spawnX, z: spawnZ, y, heading: yaw, paint: randomPaint(kind) });
  // Auto-board after a short delay so the collider is registered.
  setTimeout(() => requestEnter(v), 160);
}

// ── Cheat Panel UI ───────────────────────────────────────────────────────────

const VEHICLES: { kind: DriveKind; label: string; emoji: string }[] = [
  { kind: "car", label: "Car", emoji: "🚗" },
  { kind: "auto", label: "Auto", emoji: "🛺" },
  { kind: "motorbike", label: "Motorbike", emoji: "🏍️" },
  { kind: "scooter", label: "Scooter", emoji: "🛵" },
];

export function CheatPanel() {
  const [open, setOpen] = useState(false);
  const [godSpeed, setGodSpeed] = useState(false);
  const godRef = useRef(false);

  // Toggle panel with backtick / tilde.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Backquote" && !e.repeat) setOpen((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // God speed: hold touchRun permanently (we don't override input.frozen).
  useEffect(() => {
    godRef.current = godSpeed;
    if (godSpeed) input.touchRun = true;
    else input.touchRun = false;
  }, [godSpeed]);

  if (!open) return null;

  return (
    <div className="cheat-panel" data-testid="cheat-panel">
      <div className="cheat-title">
        Cheats <span className="cheat-close" onClick={() => setOpen(false)}>✕</span>
      </div>

      <div className="cheat-section">Spawn vehicle in front</div>
      <div className="cheat-row">
        {VEHICLES.map(({ kind, label, emoji }) => (
          <button key={kind} className="cheat-btn" onClick={() => { spawnVehicle(kind); setOpen(false); }}>
            {emoji} {label}
          </button>
        ))}
      </div>

      <div className="cheat-section">Player</div>
      <div className="cheat-row">
        <button className="cheat-btn" onClick={() => earn(100)}>+100 Coins</button>
        <button className="cheat-btn" onClick={() => earn(500)}>+500 Coins</button>
        <button className={`cheat-btn${godSpeed ? " cheat-on" : ""}`} onClick={() => setGodSpeed((v) => !v)}>
          {godSpeed ? "🏃 Sprint ON" : "Sprint OFF"}
        </button>
      </div>

      <div className="cheat-hint">Press ` (backtick) to close</div>
    </div>
  );
}
