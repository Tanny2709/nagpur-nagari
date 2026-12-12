// Flies the camera along the Metro track during a ride (Phase 2 P3). Lives in the Canvas. When the
// ride ends it drops the player at the destination (metroTrip.arrive).

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import { Vector3 } from "three";
import { arrive, useMetro } from "./metroTrip";

export function MetroRide() {
  const ride = useMetro((s) => s.ride);
  const camera = useThree((s) => s.camera);
  const look = useMemo(() => new Vector3(), []);
  const pos = useMemo(() => new Vector3(), []);

  useFrame((_, dt) => {
    if (!ride) return;
    ride.t = Math.min(ride.duration, ride.t + dt);
    const f = ride.duration > 0 ? ride.t / ride.duration : 1;
    // Ease in and out so it pulls away and slows into the platform.
    const e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
    at(ride.path, e, pos);
    at(ride.path, Math.min(1, e + 0.02), look);
    // A touch above and behind the point on the track, with a gentle sway.
    const sway = Math.sin(ride.t * 2) * 0.3;
    camera.position.set(pos.x - (look.x - pos.x) * 0.5, pos.y + 2.6, pos.z - (look.z - pos.z) * 0.5 + sway);
    camera.lookAt(look.x, look.y + 1.5, look.z);
    if (ride.t >= ride.duration) arrive(ride.to);
    else useMetro.setState({ ride: { ...ride } });
  });
  return null;
}

/** Point at fraction f (0..1) of a path's arc length. */
function at(path: [number, number, number][], f: number, out: Vector3) {
  if (path.length === 1) return out.set(...path[0]);
  let total = 0;
  for (let i = 1; i < path.length; i++) total += seg(path[i - 1], path[i]);
  let want = f * total;
  for (let i = 1; i < path.length; i++) {
    const d = seg(path[i - 1], path[i]);
    if (want <= d || i === path.length - 1) {
      const u = d > 0 ? Math.max(0, Math.min(1, want / d)) : 0;
      return out.set(path[i - 1][0] + (path[i][0] - path[i - 1][0]) * u, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * u, path[i - 1][2] + (path[i][2] - path[i - 1][2]) * u);
    }
    want -= d;
  }
  return out.set(...path[path.length - 1]);
}

const seg = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[2] - b[2]);
