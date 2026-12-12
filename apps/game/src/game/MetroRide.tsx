// Runs the Metro train during a ride (Phase 2): the train moves along the track, stopping at every
// station in between, and we move the PLAYER along under it too so the city streams in around you
// (otherwise the camera would fly over ungenerated, grey tiles). The camera rides up on the deck
// so you see Nagpur go by. Esc or Skip ends it (metroView), dropping you at the destination.

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import { Vector3 } from "three";
import { playerPose, teleportPlayer } from "../player/LocalPlayer";
import { pointAt } from "./metroTransport";
import { arrive, DWELL_S, RIDE_SPEED, useMetro } from "./metroTrip";

export function MetroRide() {
  const ride = useMetro((s) => s.ride);
  const camera = useThree((s) => s.camera);
  const here = useMemo(() => new Vector3(), []);
  const ahead = useMemo(() => new Vector3(), []);

  useFrame((_, dt) => {
    if (!ride) {
      playerPose.externalCamera = false;
      return;
    }
    playerPose.externalCamera = true;
    const nowS = performance.now() / 1000;
    const dwelling = nowS < ride.dwellUntil;
    if (!dwelling) {
      let next = ride.along + RIDE_SPEED * Math.min(dt, 0.05);
      // Pull into the next station and dwell there.
      const stop = ride.stops[ride.nextStop];
      if (stop && next >= stop.along) {
        next = stop.along;
        ride.dwellUntil = nowS + DWELL_S;
        ride.atStation = stop.name;
        ride.nextStop++;
      }
      ride.along = next;
    }
    const s = ride.along;
    const [x, y, z] = pointAt(ride.path, ride.cum, s);
    here.set(x, y, z);
    const [ax, ay, az] = pointAt(ride.path, ride.cum, Math.min(ride.total, s + 8));
    ahead.set(ax, ay, az);
    // Move the player (on foot, frozen) to the street under the train, so tiles stream in here.
    teleportPlayer(x, z);
    // Camera: up on the deck, a little behind, looking ahead down the line — you see the city.
    const back = new Vector3(x - ax, 0, z - az).normalize();
    camera.position.set(x + back.x * 6, y + 3.2, z + back.z * 6);
    camera.lookAt(ahead.x, ahead.y + 1.5, ahead.z);
    if (ride.along >= ride.total - 0.5) {
      playerPose.externalCamera = false;
      arrive(ride.to);
    }
    else useMetro.setState({ ride: { ...ride } });
  });
  return null;
}
