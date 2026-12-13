// Runs the Metro train during a ride (metro2 MT3). The train (3 coaches) runs the track stopping at
// every station; the player is carried along under it so the city streams in. The camera auto-cycles
// three views — forward down the line, an external shot of the train running through the city, and a
// window view from inside a coach — and a Marathi announcement plays ~2.5 s before each stop.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { teleportPlayerTo } from "../player/LocalPlayer";
import { playLine } from "../world/voiceClips";
import { announceId, STATION_MARATHI, type VoiceLine } from "../world/voiceLines";
import { pointAt } from "./metroTransport";
import { DWELL_S, duckMetroMusic, RIDE_SPEED, useAnnounce, useMetro } from "./metroTrip";
import { arriveAtPlatform } from "./stationFlow";
import { setPlayerCtx } from "./playerContext";

const COACH_M = 22;
const COACHES = 3;
/** Announce the next stop this far ahead (~2.5 s at ride speed). */
const ANNOUNCE_LEAD_M = RIDE_SPEED * 2.6;
/** Seconds each camera view is held before switching. */
const VIEW_S = 9;

function coachMesh(colour: Color) {
  const body = mergeGeometries([
    new BoxGeometry(2.9, 3.0, COACH_M).translate(0, 1.7, 0),
    new BoxGeometry(2.95, 1.0, COACH_M - 1).translate(0, 2.25, 0), // window band (dark)
    new BoxGeometry(2.6, 0.5, COACH_M - 2).translate(0, 0.25, 0), // skirt
  ])!;
  const g = new Group();
  const m = new Mesh(body, new MeshStandardMaterial({ color: "#eceff1", roughness: 0.6, metalness: 0.1 }));
  const win = new Mesh(new BoxGeometry(2.97, 0.9, COACH_M - 1.2).translate(0, 2.25, 0), new MeshStandardMaterial({ color: "#22303a", roughness: 0.3, metalness: 0.4 }));
  const stripe = new Mesh(new BoxGeometry(2.98, 0.35, COACH_M - 0.4).translate(0, 1.3, 0), new MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.25 }));
  g.add(m, win, stripe);
  return g;
}

export function MetroRide() {
  const ride = useMetro((s) => s.ride);
  const camera = useThree((s) => s.camera);
  const colour = useMemo(() => new Color(ride?.from.lines.some((l) => /aqua/i.test(l)) ? "#1fb3c4" : "#f07f1b"), [ride]);
  const train = useMemo(() => {
    const g = new Group();
    const coaches = Array.from({ length: COACHES }, () => {
      const c = coachMesh(colour);
      g.add(c);
      return c;
    });
    g.visible = false;
    return { g, coaches };
  }, [colour]);

  const st = useRef({ view: 0, viewUntil: 0, announced: new Set<number>(), nextStopSeen: -1, duckUntil: 0, ducked: false });
  const tmp = useMemo(() => ({ a: new Vector3(), b: new Vector3(), side: new Vector3(), up: new Vector3(0, 1, 0) }), []);

  useEffect(() => {
    return () => { train.g.visible = false; };
  }, [train]);

  useFrame((_, dt) => {
    if (!ride) {
      train.g.visible = false;
      return;
    }
    train.g.visible = true;
    const nowS = performance.now() / 1000;
    // Bring the music back once an announcement has finished.
    if (st.current.duckUntil && nowS > st.current.duckUntil) {
      st.current.duckUntil = 0;
      duckMetroMusic(false);
    }

    // Advance along the track, dwelling at each stop.
    const dwelling = nowS < ride.dwellUntil;
    if (!dwelling) {
      let next = ride.along + RIDE_SPEED * Math.min(dt, 0.05);
      const stop = ride.stops[ride.nextStop];
      if (stop && next >= stop.along) {
        next = stop.along;
        ride.dwellUntil = nowS + DWELL_S;
        ride.atStation = stop.name;
        ride.nextStop++;
      }
      ride.along = next;
    }

    // Announce the next stop a little before we reach it.
    const upcoming = ride.stops[ride.nextStop];
    if (upcoming && !st.current.announced.has(ride.nextStop) && upcoming.along - ride.along < ANNOUNCE_LEAD_M) {
      st.current.announced.add(ride.nextStop);
      const p = pointAt(ride.path, ride.cum, ride.along);
      playLine(annLine(upcoming.name), p[0], p[1] + 2, p[2], true);
      useAnnounce.setState({ text: `पुढील स्थानक: ${STATION_MARATHI[upcoming.name] ?? upcoming.name}`, sub: `Next station: ${upcoming.name}`, until: nowS + 4 });
      duckMetroMusic(true);
      st.current.duckUntil = nowS + 3.8;
    }

    // Place the 3 coaches back from the lead point, each turned along the track.
    const lead = ride.along;
    train.coaches.forEach((c, i) => {
      const s = Math.max(0, lead - i * (COACH_M + 1));
      const [x, y, z] = pointAt(ride.path, ride.cum, s);
      const [bx, , bz] = pointAt(ride.path, ride.cum, Math.max(0, s - 4));
      c.position.set(x, y, z);
      c.rotation.y = Math.atan2(x - bx, z - bz);
    });

    // Keep the player at the train's world position so city chunks stream correctly.
    // Use the full [x, y, z] from the track — the y is the elevated rail height (~7 m),
    // not street level, which is what caused players to fall out of the train.
    const [px, py, pz] = pointAt(ride.path, ride.cum, lead);
    teleportPlayerTo(px, py + 1, pz);

    // Camera: cycle the three views; show the external view when pulling into a station.
    const nearStop = dwelling || (upcoming && upcoming.along - ride.along < 40);
    if (nowS > st.current.viewUntil) {
      st.current.view = (st.current.view + 1) % 3;
      st.current.viewUntil = nowS + VIEW_S;
    }
    const mid = pointAt(ride.path, ride.cum, Math.max(0, lead - COACH_M));
    const ahead = pointAt(ride.path, ride.cum, Math.min(ride.total, lead + 8));
    tmp.a.set(mid[0], mid[1], mid[2]);
    tmp.b.set(ahead[0], ahead[1], ahead[2]);
    tmp.side.subVectors(tmp.b, tmp.a).setY(0).normalize().cross(tmp.up); // perpendicular, flat
    const view = nearStop ? 1 : st.current.view;
    if (view === 1) {
      // External: off to the side and above, looking at the train.
      camera.position.set(tmp.a.x + tmp.side.x * 26, tmp.a.y + 11, tmp.a.z + tmp.side.z * 26);
      camera.lookAt(tmp.a.x, tmp.a.y + 1.5, tmp.a.z);
    } else if (view === 2) {
      // Window: by the lead coach, looking out of the side.
      const [lx, ly, lz] = pointAt(ride.path, ride.cum, lead);
      camera.position.set(lx + tmp.side.x * 1.2, ly + 2.4, lz + tmp.side.z * 1.2);
      camera.lookAt(lx + tmp.side.x * 30, ly + 1.0, lz + tmp.side.z * 30);
    } else {
      // Forward: behind the lead coach, down the line.
      const back = tmp.b.clone().sub(tmp.a).setY(0).normalize();
      const [lx, ly, lz] = pointAt(ride.path, ride.cum, lead);
      camera.position.set(lx - back.x * 10, ly + 4.5, lz - back.z * 10);
      camera.lookAt(ahead[0], ahead[1] + 1.5, ahead[2]);
    }

    if (ride.along >= ride.total - 0.5) {
      setPlayerCtx("ALIGHTING"); // externalCamera off, brief freeze, auto-advances to PLATFORM
      arriveAtPlatform(ride.to);
    } else useMetro.setState({ ride: { ...ride } });
  });

  return <primitive object={train.g} />;
}

function annLine(name: string): VoiceLine {
  return { id: announceId(name), cat: "announce", text: `पुढील स्थानक, ${STATION_MARATHI[name] ?? name}.`, gloss: `Next station, ${name}`, voice: "woman" };
}
