// The pause map (M, the Map button, or Start on a gamepad): the whole city north up, with the
// world stopped behind it. Drag to pan, wheel or pinch to zoom, tap a street to set a waypoint.

import { useEffect, useRef, useState } from "react";
import { OSM_CREDIT } from "../config";
import { pollGamepad } from "../input";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { allLabels, type CityMap } from "../map/cityMap";
import { drawMap, type MapView, toWorld } from "../map/draw";
import { clearWaypoint, formatDistance, setWaypoint, useGps } from "../map/gps";
import { useCityMap } from "./Minimap";

const MIN_SCALE = 0.05;
const MAX_SCALE = 3;
/** A press that moves less than this (px) is a tap, not a drag. */
const TAP_PX = 6;

export function closeMap() {
  useGame.setState({ mapOpen: false });
}

export function PauseMap() {
  const open = useGame((s) => s.mapOpen);
  const map = useCityMap();
  if (!open || !map) return null;
  return <MapScreen map={map} />;
}

function MapScreen({ map }: { map: CityMap }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView>({ x: playerPose.x, z: playerPose.z, scale: 0.6, rot: 0, w: 0, h: 0 });
  const dirty = useRef(true);
  const gps = useGps();
  const [hover, setHover] = useState<string>();

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    let frame = 0;
    let last = performance.now();
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      view.current.w = el.clientWidth;
      view.current.h = el.clientHeight;
      el.width = el.clientWidth * dpr;
      el.height = el.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dirty.current = true;
    };
    fit();
    window.addEventListener("resize", fit);
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      // The game loop is stopped, so the gamepad is read here (Start or B closes the map).
      pollGamepad(Math.min(0.1, (t - last) / 1000));
      last = t;
      const pad = navigator.getGamepads?.().find((p) => p?.connected);
      if (pad?.buttons[1]?.pressed) closeMap();
      if (!dirty.current) return;
      dirty.current = false;
      const g = useGps.getState();
      drawMap(ctx, map, view.current, { route: g.route, routeFrom: g.along, target: g.target, player: playerPose, labels: true });
    };
    frame = requestAnimationFrame(tick);
    const unsub = useGps.subscribe(() => (dirty.current = true));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fit);
      unsub();
    };
  }, [map]);

  // Pan, zoom and tap.
  useEffect(() => {
    const el = canvas.current!;
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch = 0;
    const zoomAt = (factor: number, px: number, py: number) => {
      const v = view.current;
      const [wx, wz] = toWorld(v, px, py);
      v.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
      const [nx, nz] = toWorld(v, px, py);
      v.x += wx - nx;
      v.z += wz - nz;
      dirty.current = true;
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      moved = 0;
      if (pointers.size === 2) pinch = spread();
    };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        const [x, z] = toWorld(view.current, e.offsetX, e.offsetY);
        setHover(nearestLabel(map, x, z, 18 / view.current.scale)?.name);
        return;
      }
      const dx = e.offsetX - p.x,
        dy = e.offsetY - p.y;
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      moved += Math.hypot(dx, dy);
      if (pointers.size === 1) {
        view.current.x -= dx / view.current.scale;
        view.current.z -= dy / view.current.scale;
        dirty.current = true;
      } else if (pointers.size === 2) {
        const now = spread();
        const [a, b] = [...pointers.values()];
        if (pinch > 0) zoomAt(now / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch = now;
      }
    };
    const up = (e: PointerEvent) => {
      const wasTap = pointers.size === 1 && moved < TAP_PX;
      pointers.delete(e.pointerId);
      pinch = 0;
      if (wasTap) {
        const [x, z] = toWorld(view.current, e.offsetX, e.offsetY);
        const label = nearestLabel(map, x, z, 18 / view.current.scale);
        const road = map.router?.nearest(x, z, 60 / view.current.scale + 30);
        if (label) setWaypoint(label);
        else if (road) setWaypoint({ x: road.point[0], z: road.point[1], name: "the waypoint" });
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [map]);

  const zoom = (f: number) => {
    const v = view.current;
    v.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * f));
    dirty.current = true;
  };
  const centre = () => {
    Object.assign(view.current, { x: playerPose.x, z: playerPose.z });
    dirty.current = true;
  };

  return (
    <div className="pause-map" data-testid="pause-map">
      <canvas ref={canvas} style={{ cursor: hover ? "pointer" : "grab" }} />
      <div className="pause-map-bar">
        <strong>Map · paused</strong>
        <span className="hint">
          {gps.target
            ? `To ${gps.target.name}${gps.remaining !== undefined ? ` · ${formatDistance(gps.remaining)}` : ""}`
            : hover
              ? `Tap: directions to ${hover}`
              : "Tap a street or a place for directions"}
        </span>
        <span className="spacer" />
        <button onClick={() => zoom(1.4)} aria-label="Zoom in">
          +
        </button>
        <button onClick={() => zoom(1 / 1.4)} aria-label="Zoom out">
          −
        </button>
        <button onClick={centre}>Me</button>
        {gps.target && <button onClick={clearWaypoint}>Clear route</button>}
        <button className="primary" onClick={closeMap}>
          Back to game
        </button>
      </div>
      <div className="pause-map-legend">
        <span className="sw major" /> main road <span className="sw mid" /> road <span className="sw water" /> water <span className="sw park" /> park <span className="sw metro" /> Metro
      </div>
      <div className="pause-map-credit">{OSM_CREDIT}</div>
    </div>
  );
}

/** A labelled place within `r` metres of (x, z), as a waypoint. */
function nearestLabel(map: CityMap, x: number, z: number, r: number) {
  let best: { name: string; x: number; z: number } | undefined;
  let bd = r;
  for (const l of allLabels(map)) {
    if (l.kind === "area") continue; // a whole neighbourhood isn't somewhere to go
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < bd) [bd, best] = [d, { name: l.name, x: l.x, z: l.z }];
  }
  return best;
}
