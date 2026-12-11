import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { Room } from "colyseus.js";
import { useEffect, useRef, useState } from "react";
import { Group, Vector3 } from "three";
import { useGame } from "../store";
import { lerpAngle } from "./LocalPlayer";
import { Avatar, Scooter } from "./models";

/**
 * Other players. The server patches state at 20 Hz; we smooth toward the latest
 * value every frame, which draws them roughly one tick (~50-100 ms) behind.
 */
export function RemotePlayers() {
  const room = useGame((s) => s.room);
  const [ids, setIds] = useState<string[]>([]);

  useEffect(() => {
    if (!room) return;
    const poll = () => {
      const next: string[] = [];
      room.state.players?.forEach((_p: unknown, id: string) => {
        if (id !== room.sessionId) next.push(id);
      });
      next.sort();
      setIds((prev) => (prev.join() === next.join() ? prev : next));
      useGame.setState({ online: next.length + 1 });
    };
    poll();
    const t = setInterval(poll, 300);
    return () => clearInterval(t);
  }, [room]);

  if (!room) return null;
  return (
    <>
      {ids.map((id) => (
        <RemotePlayer key={id} id={id} room={room} />
      ))}
    </>
  );
}

const target = new Vector3();

function RemotePlayer({ id, room }: { id: string; room: Room }) {
  const g = useRef<Group>(null);
  const placed = useRef(false);
  const [look, setLook] = useState({ name: "", color: "#888", mode: "walk" });

  useFrame((_, dt) => {
    const p = room.state.players?.get(id);
    if (!p || !g.current) return;
    target.set(p.x, p.y, p.z);
    if (!placed.current) {
      g.current.position.copy(target);
      placed.current = true;
    } else {
      g.current.position.lerp(target, 1 - Math.exp(-dt * 12));
    }
    g.current.rotation.y = lerpAngle(g.current.rotation.y, p.ry, 1 - Math.exp(-dt * 12));
    if (p.name !== look.name || p.color !== look.color || p.mode !== look.mode) {
      setLook({ name: p.name, color: p.color, mode: p.mode });
    }
  });

  return (
    <group ref={g}>
      {look.mode === "scooter" && <Scooter color="#1f6feb" />}
      <Avatar color={look.color} seated={look.mode === "scooter"} />
      <Html position={[0, 1.35, 0]} center distanceFactor={12} zIndexRange={[10, 0]}>
        <div className="nametag">{look.name}</div>
      </Html>
    </group>
  );
}
