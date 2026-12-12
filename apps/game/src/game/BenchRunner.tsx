// The benchmark (?bench): visits the same spots every run (Zero Mile, then the area's lakes and
// landmarks, or roads round about where there are none), waits at each until the city round it
// has streamed in, then times 10 s of frames while the camera turns a full circle. The report
// (ui/BenchReport.tsx) can be copied into docs/perf-report.md.

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { deviceInfo } from "../autoQuality";
import { input } from "../input";
import { loadCityMap } from "../map/cityMap";
import { playerPose, teleportPlayer } from "../player/LocalPlayer";
import { useGame } from "../store";
import { cityStream } from "../world/tiles";
import { type BenchReport, summarize } from "./bench";
import { mulberry32 } from "./math";

const MEASURE_S = 10;
const SETTLE_MAX_S = 25;
/** Quiet seconds after the last tile arrives before measuring. */
const QUIET_S = 2;
const STOPS = ["Futala Lake", "Deekshabhoomi", "Ambazari Lake", "Maharaj Bagh"];

export const useBench = create<{ status: string; report?: BenchReport }>(() => ({ status: "Starting…" }));

async function planStops(area: string) {
  const map = await loadCityMap(area);
  const stops: { name: string; x: number; z: number }[] = [{ name: "Zero Mile", x: 5.4, z: 14 }];
  const on = (x: number, z: number) => map.router?.nearest(x, z, 600)?.point;
  for (const name of STOPS) {
    const l = map.labels.find((l) => l.name === name);
    const p = l && on(l.x, l.z);
    if (p) stops.push({ name, x: p[0], z: p[1] });
  }
  // A small area: roads round about instead, the same ones each run.
  const rand = mulberry32(42);
  for (let k = 0; stops.length < 5 && k < 200 && map.router; k++) {
    const p = map.router.somewhere(rand);
    if (p && Math.hypot(p[0], p[1]) > 150 && stops.every((s) => Math.hypot(s.x - p[0], s.z - p[1]) > 200)) stops.push({ name: `Road ${stops.length}`, x: p[0], z: p[1] });
  }
  return stops;
}

export function Bench() {
  const gl = useThree((s) => s.gl);
  const st = useRef({
    stops: [] as { name: string; x: number; z: number }[],
    i: -1,
    phase: "plan" as "plan" | "settle" | "measure" | "done",
    t: 0,
    quiet: 0,
    lastLoaded: -1,
    frames: [] as number[],
    all: [] as number[],
    calls: 0,
    triangles: 0,
    last: 0,
    stopsOut: [] as BenchReport["stops"],
    // Mounted as the city's first tiles are ready; ?bench starts the game as the page opens.
    loadS: Math.round(performance.now() / 100) / 10,
  });

  useEffect(() => {
    const area = useGame.getState().area;
    if (!area) return;
    void planStops(area).then((stops) => {
      st.current.stops = stops;
      st.current.phase = "settle";
      st.current.i = 0;
      teleportPlayer(stops[0].x, stops[0].z);
    });
  }, []);

  useFrame((_, dt) => {
    const s = st.current;
    const now = performance.now();
    const frameMs = s.last ? now - s.last : 0;
    s.last = now;
    if (s.phase === "plan" || s.phase === "done") return;
    const stop = s.stops[s.i];
    s.t += dt;
    if (s.phase === "settle") {
      if (cityStream.loaded !== s.lastLoaded || cityStream.loading > 0) s.quiet = 0;
      else s.quiet += dt;
      s.lastLoaded = cityStream.loaded;
      useBench.setState({ status: `${s.i + 1}/${s.stops.length} ${stop.name}: loading` });
      if ((s.quiet > QUIET_S && playerPose.ready) || s.t > SETTLE_MAX_S) Object.assign(s, { phase: "measure", t: 0, frames: [], calls: 0, triangles: 0 });
      return;
    }
    // Measuring: a slow full turn of the camera.
    input.camYaw += (dt * Math.PI * 2) / MEASURE_S;
    if (frameMs > 0) s.frames.push(frameMs);
    s.calls = Math.max(s.calls, gl.info.render.calls);
    s.triangles = Math.max(s.triangles, gl.info.render.triangles);
    useBench.setState({ status: `${s.i + 1}/${s.stops.length} ${stop.name}: measuring ${Math.ceil(MEASURE_S - s.t)} s` });
    if (s.t < MEASURE_S) return;
    s.stopsOut.push({ name: stop.name, ...summarize(s.frames), calls: s.calls, triangles: s.triangles });
    s.all.push(...s.frames);
    s.i++;
    if (s.i < s.stops.length) {
      Object.assign(s, { phase: "settle", t: 0, quiet: 0, lastLoaded: -1 });
      teleportPlayer(s.stops[s.i].x, s.stops[s.i].z);
      return;
    }
    s.phase = "done";
    const d = deviceInfo();
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const report: BenchReport = {
      date: new Date().toISOString().slice(0, 10),
      device: { ua: navigator.userAgent, gpu: d.gpu, cores: d.cores, memoryGB: d.memoryGB, touch: d.touch, screen: `${screen.width}×${screen.height} @${devicePixelRatio}x` },
      quality: useGame.getState().settings.quality,
      area: useGame.getState().area ?? "?",
      loadS: s.loadS,
      stops: s.stopsOut,
      overall: {
        ...summarize(s.all),
        calls: Math.max(...s.stopsOut.map((o) => o.calls)),
        triangles: Math.max(...s.stopsOut.map((o) => o.triangles)),
        heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : undefined,
      },
    };
    useBench.setState({ status: "Done", report });
    (window as unknown as { nagariBench: BenchReport }).nagariBench = report;
    console.info("nagari bench", JSON.stringify(report));
  });
  return null;
}
