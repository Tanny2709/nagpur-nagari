// The minimap (top right): the streets round the player, turned so the camera's view points up,
// zooming out with speed; the GPS route and waypoint; and the turn-by-turn line under it.

import { useEffect, useRef, useState } from "react";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { type CityMap, loadCityMap } from "../map/cityMap";
import { cameraDir, drawMap } from "../map/draw";
import { followRoute, formatDistance, useGps } from "../map/gps";

const SIZE = 170;
/** Metres from the centre to the edge on foot, and how much further per m/s of speed. */
const RADIUS_M = 110;
const RADIUS_PER_MS = 6;

export function useCityMap() {
  const area = useGame((s) => s.area);
  const [map, setMap] = useState<CityMap>();
  useEffect(() => {
    let cancelled = false;
    if (area) loadCityMap(area).then((m) => !cancelled && setMap(m));
    return () => {
      cancelled = true;
    };
  }, [area]);
  return map;
}

export function Minimap() {
  const map = useCityMap();
  const canvas = useRef<HTMLCanvasElement>(null);
  const mapOpen = useGame((s) => s.mapOpen);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!map || !el || !ctx || mapOpen) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = SIZE * dpr;
    el.height = SIZE * dpr;
    let radius = RADIUS_M;
    let frame = 0;
    let lastDraw = 0;
    let lastFollow = 0;
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      if (t - lastFollow > 250) {
        lastFollow = t;
        followRoute(map, playerPose.x, playerPose.z);
      }
      if (t - lastDraw < 33) return; // 30 fps is plenty
      lastDraw = t;
      radius += (RADIUS_M + Math.abs(playerPose.speed) * RADIUS_PER_MS - radius) * 0.05;
      const gps = useGps.getState();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMap(
        ctx,
        map,
        { x: playerPose.x, z: playerPose.z, scale: SIZE / 2 / radius, rot: -Math.PI / 2 - Math.atan2(cameraDir.z, cameraDir.x), w: SIZE, h: SIZE },
        { route: gps.route, routeFrom: gps.along, target: gps.target, player: playerPose },
      );
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [map, mapOpen]);

  if (!map || mapOpen) return null;
  return (
    <div className="minimap" data-testid="minimap">
      <canvas ref={canvas} style={{ width: SIZE, height: SIZE }} />
      <GpsLine />
    </div>
  );
}

const ARROWS = { left: "↰", right: "↱", uturn: "⮌" };

/** "↱ 120 m · 1.4 km to Futala Lake", or "Arrived". */
function GpsLine() {
  const { target, remaining, next, arrived, noRoute } = useGps();
  if (!target) return null;
  let text: string;
  if (arrived) text = `Arrived: ${target.name}`;
  else if (noRoute) text = `No road to ${target.name}`;
  else if (remaining === undefined) text = `Finding a way to ${target.name}…`;
  else text = `${next && next.in < 400 ? `${ARROWS[next.dir]} ${formatDistance(next.in)} · ` : ""}${formatDistance(remaining)} to ${target.name}`;
  return (
    <div className="gps-line" data-testid="gps">
      {text}
    </div>
  );
}
