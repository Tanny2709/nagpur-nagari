// Finds the activity in reach of the player on foot (a food stall, a cricket or kite spot) for
// the E prompt, marks the spots nearby with a floating sign, and runs the minigame in progress.

import { input } from "../input";
import { DEBUG_AT_START } from "../debug";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRapier } from "@react-three/rapier";
import { CanvasTexture, Sprite, SpriteMaterial } from "three";
import { groundAt } from "../world/ground";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { loadCityMap } from "../map/cityMap";
import { cityFile } from "../world/cityData";
import { foodStalls, MENUS, makeSpots, type Spot, startActivity, useActivity } from "./activities";
import { loadShops, nearestShop, type ShopIndex } from "./shopsData";
import { loadStations } from "./metroTrip";
import { enterStation } from "./stationFlow";
import type { Station } from "./metroTransport";
import { pickLine } from "../world/voiceLines";
import { playLine } from "../world/voiceClips";
import { callKeyForShop, callKeyForStall } from "./vendorLines";
import { GullyCricket } from "./GullyCricket";
import { KiteFlying } from "./KiteFlying";

/** Reach (m) to buy from a stall, and to start at a spot. */
const STALL_REACH_M = 3;
const SPOT_REACH_M = 8;
/** Reach (m) to walk into a shop (its point can sit a little inside the building). */
const SHOP_REACH_M = 7;
/** Reach (m) to a Metro station entrance from the street below. */
const STATION_REACH_M = 30;
/** Spot signs show within this (m), at most MAX_SIGNS of them. */
const SIGN_M = 220;
const MAX_SIGNS = 4;

const CHECK_M = 100;

type Ctx = ReturnType<typeof useRapier>;
/** Something fixed (a wall, a pole, a bridge) along the ray; people and vehicles don't count. */
function blocked({ world, rapier }: Ctx, o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number) {
  return !!world.castRay(new rapier.Ray(o, d), max, true, undefined, undefined, undefined, undefined, (c) => {
    const p = c.parent();
    return !p || p.isFixed();
  });
}

/** Room to play at a spot; for kites, also notes which ways the wind can blow. */
function isClear(ctx: Ctx, s: Spot, y: number) {
  const up = { x: 0, y: 1, z: 0 };
  if (s.kind === "cricket") {
    const f = { x: Math.sin(s.heading), y: 0, z: Math.cos(s.heading) };
    const at = (a: number, h: number) => ({ x: s.x + f.x * a, y: y + h, z: s.z + f.z * a });
    if ([-4, 0, 9, 18].some((a) => blocked(ctx, at(a, 1.2), up, 25))) return false;
    return !blocked(ctx, at(0, 1), f, 21) && !blocked(ctx, at(0, 1), { x: -f.x, y: 0, z: -f.z }, 5);
  }
  const o = { x: s.x, y: y + 1.5, z: s.z };
  if (blocked(ctx, o, up, 40)) return false;
  const c = Math.SQRT1_2;
  s.winds = Array.from({ length: 8 }, (_, k) => (k / 8) * Math.PI * 2).filter((a) => !blocked(ctx, o, { x: Math.sin(a) * c, y: c, z: Math.cos(a) * c }, 60));
  return s.winds.length > 0;
}

const ICONS = { cricket: "🏏", kite: "🪁" };

export function ActivitiesView({ area }: { area: string }) {
  const [spots, setSpots] = useState<Spot[]>([]);
  const stalls = useRef<{ grid: Map<string, number[]>; list: number[] }>({ grid: new Map(), list: [] });
  const shops = useRef<ShopIndex>({ list: [], grid: new Map() });
  const stations = useRef<Station[]>([]);
  const running = useActivity((s) => s.running);
  const next = useRef(0);

  useEffect(() => {
    let cancelled = false;
    loadShops(area).then((idx) => !cancelled && (shops.current = idx));
    loadStations(area).then((s) => {
      if (cancelled) return;
      stations.current = s;
      if (DEBUG_AT_START) (window as unknown as { nagariEnterStation: (n: string) => void }).nagariEnterStation = (n) => { const st = s.find((x) => x.name === n); if (st) enterStation(st); };
    });
    loadCityMap(area).then((m) => {
      if (cancelled) return;
      const list = makeSpots(m);
      setSpots(list);
      if (DEBUG_AT_START) (window as unknown as { nagariSpots: Spot[] }).nagariSpots = list;
    });
    cityFile(area, "props.json").then((p) => {
      if (cancelled || !p?.vendors) return;
      // Food stalls only (kinds with a menu), in a 50 m grid: [x, z, heading, kind] each.
      const list: number[] = [];
      const grid = new Map<string, number[]>();
      const v = p.vendors;
      for (let k = 0; k < v.length; k += 4) {
        if (!MENUS[v[k + 3]]) continue;
        const key = `${Math.floor(v[k] / 50)},${Math.floor(v[k + 1] / 50)}`;
        (grid.get(key) ?? grid.set(key, []).get(key)!).push(list.length);
        list.push(v[k], v[k + 1], v[k + 2], v[k + 3]);
      }
      // The chai tapri by the Zero Mile Stone (game/Game.tsx) sells chai and snacks too.
      const key = `${Math.floor(-0.7 / 50)},${Math.floor(28.8 / 50)}`;
      (grid.get(key) ?? grid.set(key, []).get(key)!).push(list.length);
      list.push(-0.7, 28.8, Math.PI / 2, 1);
      stalls.current = { grid, list };
      foodStalls.list = list;
    });
    return () => {
      cancelled = true;
    };
  }, [area]);

  const signs = useMemo(() => Array.from({ length: MAX_SIGNS }, () => sign()), []);
  const heights = useMemo(() => new Map<string, number>(), []);
  const checked = useMemo(() => new Map<string, boolean>(), []);
  // The vendor/shopkeeper keeps calling you over (P5b): voice only, repeated while you're near.
  const callout = useRef<{ id?: string; nextAt: number }>({ nextAt: 0 });
  const ctx = useRapier();

  useFrame((_, dt) => {
    // Signs over the nearest spots.
    const { x, z } = playerPose;
    const near = spots
      .map((s) => ({ s, d: Math.hypot(s.x - x, s.z - z) }))
      .filter((n) => n.d < SIGN_M && checked.get(n.s.id) !== false)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_SIGNS);
    signs.forEach((sp, i) => {
      const n = near[i];
      sp.visible = !!n && !running;
      if (!n) return;
      setIcon(sp, ICONS[n.s.kind]);
      let y = heights.get(n.s.id);
      if (y === undefined) {
        y = groundAt(ctx, n.s.x, n.s.z);
        if (y !== undefined) heights.set(n.s.id, y);
      }
      // Checked once the props round it are solid (they come within 120 m): nothing overhead, the
      // pitch clear, a patch of open sky for a kite.
      if (y !== undefined && n.d < CHECK_M && !checked.has(n.s.id)) checked.set(n.s.id, isClear(ctx, n.s, y));
      sp.visible &&= y !== undefined && checked.get(n.s.id) !== false;
      sp.position.set(n.s.x, (y ?? 0) + 4 + 0.3 * Math.sin(performance.now() / 400 + i), n.s.z);
    });

    if ((next.current -= dt) > 0) return;
    next.current = 0.2;
    const st = useActivity.getState();
    if (st.running || input.inStation || input.frozen || useGame.getState().mode !== "walk") {
      if (st.near) useActivity.setState({ near: undefined });
      return;
    }
    let found: { id: string; label: string; start: () => void; d: number; vendor?: { x: number; z: number; key: string } } | undefined;
    const { grid, list } = stalls.current;
    for (let i = Math.floor(x / 50) - 1; i <= Math.floor(x / 50) + 1; i++)
      for (let j = Math.floor(z / 50) - 1; j <= Math.floor(z / 50) + 1; j++)
        for (const k of grid.get(`${i},${j}`) ?? []) {
          const d = Math.hypot(list[k] - x, list[k + 1] - z);
          const kind = list[k + 3];
          if (d < STALL_REACH_M && (!found || d < found.d)) found = { id: `stall:${k}`, label: `buy food at the ${MENUS[kind].name}`, start: () => startActivity({ kind: "food", stall: kind }), d, vendor: { x: list[k], z: list[k + 1], key: callKeyForStall(kind) } };
        }
    for (const n of near) {
      if (n.d > SPOT_REACH_M || (found && found.d < n.d) || !checked.get(n.s.id)) continue;
      const s = n.s;
      found = { id: s.id, label: s.kind === "cricket" ? `play gully cricket ${s.name}` : `fly a kite ${s.name}`, start: () => startActivity({ kind: s.kind, spot: s }), d: n.d };
    }
    // A shop you can walk into (food place or store).
    const shop = nearestShop(shops.current, x, z, found?.d ?? SHOP_REACH_M);
    if (shop && (!found || Math.hypot(shop.x - x, shop.z - z) < found.d)) {
      const d = Math.hypot(shop.x - x, shop.z - z);
      found = { id: `shop:${Math.round(shop.x)},${Math.round(shop.z)}`, label: shop.food ? `eat at ${shop.name}` : `shop at ${shop.name}`, start: () => startActivity({ kind: "shop", shop }), d, vendor: { x: shop.x, z: shop.z, key: callKeyForShop(shop.cat) } };
    }
    // A Metro station: E opens the ticket window.
    for (const s of stations.current) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < STATION_REACH_M && (!found || d < found.d)) found = { id: `metro:${s.name}`, label: `enter ${s.name} Metro`, start: () => enterStation(s), d };
    }
    // A vendor/shopkeeper keeps calling you over (P5b): a Vidarbha-Marathi line, voiced, repeated
    // every few seconds while you're near — a fresh line when you reach a new stall.
    const nowS = performance.now() / 1000;
    if (found?.vendor) {
      if (found.id !== callout.current.id) {
        callout.current.id = found.id;
        callout.current.nextAt = nowS; // call out at once at a new stall
      }
      if (nowS >= callout.current.nextAt) {
        callout.current.nextAt = nowS + 3 + Math.random() * 1.5;
        const y = groundAt(ctx, found.vendor.x, found.vendor.z) ?? playerPose.y;
        playLine(pickLine(found.vendor.key), found.vendor.x, y + 1.7, found.vendor.z, true);
      }
    } else {
      callout.current.id = undefined;
    }
    if (found?.id !== st.near?.id) useActivity.setState({ near: found && { id: found.id, label: found.label, start: found.start } });
  });

  return (
    <>
      {signs.map((s, i) => (
        <primitive key={i} object={s} />
      ))}
      {running?.kind === "cricket" && <GullyCricket spot={running.spot} />}
      {running?.kind === "kite" && <KiteFlying spot={running.spot} />}
    </>
  );
}

const iconTextures = new Map<string, CanvasTexture>();
function setIcon(s: Sprite, icon: string) {
  if (s.userData.icon === icon) return;
  s.userData.icon = icon;
  let t = iconTextures.get(icon);
  if (!t) {
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(255,140,26,0.9)";
    g.beginPath();
    g.arc(48, 48, 44, 0, Math.PI * 2);
    g.fill();
    g.font = "56px system-ui, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(icon, 48, 52);
    iconTextures.set(icon, (t = new CanvasTexture(c)));
  }
  (s.material as SpriteMaterial).map = t;
  (s.material as SpriteMaterial).needsUpdate = true;
}

function sign() {
  const s = new Sprite(new SpriteMaterial({ transparent: true, depthTest: true, fog: false }));
  s.scale.set(1.6, 1.6, 1);
  s.visible = false;
  return s;
}
