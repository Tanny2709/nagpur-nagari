// Real-time next-train display board drawn to a canvas texture and placed at each station's
// display position (plan R2 §"Platform: next-train display").
//
// Shows: line name, next arrivals by direction, countdown in minutes from the game clock.
// Updated every second (canvas redraws are cheap at 256×64 px).

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from "three";
import { dayClock } from "../sky";
import type { MetroFile } from "./track";
import { trainsOut, type Run, type Track } from "./track";
import { stationAt } from "./Metro";

interface Props {
  station: MetroFile["stations"][number];
  runs: { track: Track; run: Run; direction: string }[];
}

/** Format game minutes as "Xm" or "Now". */
function fmt(minutes: number): string {
  if (minutes < 0.5) return "Now";
  if (minutes < 1) return "<1m";
  return `${Math.round(minutes)}m`;
}

export function NextTrainBoard({ station, runs }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const texRef = useRef<CanvasTexture | null>(null);
  const matRef = useRef<MeshBasicMaterial | null>(null);
  const lastUpdate = useRef(-999);

  const { mesh, pivot } = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320; canvas.height = 72;
    canvasRef.current = canvas;
    const tex = new CanvasTexture(canvas);
    texRef.current = tex;
    const mat = new MeshBasicMaterial({ map: tex });
    matRef.current = mat;
    const geo = new PlaneGeometry(5, 0.8);
    const m = new Mesh(geo, mat);
    m.name = "next-train-board";
    m.matrixAutoUpdate = false;
    // Position: on the platform roof underside, mid-platform.
    const [wx, wy, wz] = stationAt(station, 0, 5.8, 0); // just below the ROOF_Y of 6.5
    m.position.set(wx, wy, wz);
    m.rotation.set(0, station.heading, 0);
    m.updateMatrix();
    return { mesh: m, pivot: new Vector3(wx, wy, wz) };
  }, [station]);

  useFrame(({ clock }) => {
    if (clock.elapsedTime - lastUpdate.current < 1.0) return;
    lastUpdate.current = clock.elapsedTime;

    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#0a0a14";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Header bar in line colour (use first run's colour if available)
    ctx.fillStyle = "#f07f1b";
    ctx.fillRect(0, 0, canvas.width, 18);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px system-ui";
    ctx.textBaseline = "middle";
    ctx.fillText("NEXT TRAIN", 8, 9);

    const serviceS = dayClock.hour * 60;
    let row = 0;
    for (const r of runs.slice(0, 2)) {
      const taus = [...trainsOut(serviceS, r.run.duration, 0)].slice(0, 1);
      if (!taus.length) continue;
      // Find the station on this track.
      const stSprox = r.track.nearest(station.x, station.z);
      const stS = stSprox.d < 20 ? stSprox.s : -1;
      if (stS < 0) continue;
      const nextTrain = taus[0];
      // Time until train reaches this station: (stS - nextTrain position) / speed.
      // Metro speed ~65 km/h ≈ 18 m/s. If train is ahead of station, wrap to next lap.
      let distToStation = stS - nextTrain;
      if (distToStation < 0) distToStation += r.track.length;
      const minutesAway = (distToStation / 18) / 60;

      const y = 32 + row * 20;
      ctx.fillStyle = "#e8e8d8";
      ctx.font = "12px system-ui";
      ctx.fillText(r.direction, 8, y);
      ctx.fillStyle = minutesAway < 1 ? "#7fff7f" : "#f9c01e";
      ctx.font = "bold 12px system-ui";
      ctx.textAlign = "right";
      ctx.fillText(fmt(minutesAway), canvas.width - 8, y);
      ctx.textAlign = "left";
      row++;
    }
    if (row === 0) {
      ctx.fillStyle = "#888";
      ctx.font = "11px system-ui";
      ctx.fillText("No service", 8, 44);
    }

    texRef.current!.needsUpdate = true;
  });

  return <primitive object={mesh} />;
}
