// The phone (P, the Phone button, or Back on a gamepad): Map, Directions to a place, the Radio
// (on foot it plays "in your earphones"), the Weather and its forecast, and a Camera that saves a
// picture of the view. The world carries on while it's up.

import { useEffect, useMemo, useState } from "react";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { allLabels, type Label } from "../map/cityMap";
import { clearWaypoint, formatDistance, setWaypoint, useGps } from "../map/gps";
import { dayClock, formatClock } from "../world/sky";
import { weather, WEATHER_LABEL, type WeatherKind } from "../world/weather";
import { STATIONS } from "../world/radio";
import { useCityMap } from "./Minimap";
import { tune, useRadio } from "./RadioControl";
import { ChallengesApp, DiaryApp, ShopApp } from "./PhoneApps";

type App = "home" | "directions" | "radio" | "weather" | "challenges" | "shop" | "diary";

const ICON: Record<WeatherKind, string> = { clear: "☀️", hazy: "🌫️", cloudy: "☁️", rain: "🌧️", storm: "⛈️" };

/** Asks the 3D view for a picture (game/Game.tsx's PhotoTaker answers). */
export const photoRequest = { pending: false };
/** Told after each photo (the sightseeing challenge). */
export const photoListeners = new Set<() => void>();

export function Phone() {
  const open = useGame((s) => s.phoneOpen);
  const [app, setApp] = useState<App>("home");
  useEffect(() => setApp("home"), [open]);
  if (!open) return null;
  const close = () => useGame.setState({ phoneOpen: false });
  return (
    <div className="phone" data-testid="phone">
      <StatusBar />
      <div className="phone-screen">
        {app === "home" && (
          <div className="phone-apps">
            <AppButton icon="🗺️" label="Map" onClick={() => useGame.setState({ phoneOpen: false, mapOpen: true })} />
            <AppButton icon="🧭" label="Directions" onClick={() => setApp("directions")} />
            <AppButton icon="📻" label="Radio" onClick={() => setApp("radio")} />
            <AppButton icon={ICON[weather.kind]} label="Weather" onClick={() => setApp("weather")} />
            <AppButton icon="🏁" label="Challenges" onClick={() => setApp("challenges")} />
            <AppButton icon="🛍️" label="Shop" onClick={() => setApp("shop")} />
            <AppButton icon="📒" label="Diary" onClick={() => setApp("diary")} />
            <AppButton
              icon="📷"
              label="Camera"
              onClick={() => {
                photoRequest.pending = true;
              }}
            />
          </div>
        )}
        {app === "directions" && <Directions done={close} />}
        {app === "radio" && <RadioApp />}
        {app === "weather" && <WeatherApp />}
        {app === "challenges" && <ChallengesApp done={close} />}
        {app === "shop" && <ShopApp />}
        {app === "diary" && <DiaryApp />}
      </div>
      <div className="phone-nav">
        {app !== "home" && <button onClick={() => setApp("home")}>‹ Back</button>}
        <button onClick={close}>Close</button>
      </div>
    </div>
  );
}

function AppButton({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button className="phone-app" onClick={onClick} data-testid={`app-${label.toLowerCase()}`}>
      <span className="icon">{icon}</span>
      {label}
    </button>
  );
}

function StatusBar() {
  const [now, setNow] = useState(formatClock(dayClock.hour));
  useEffect(() => {
    const id = setInterval(() => setNow(formatClock(dayClock.hour)), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="phone-status">
      <span>{now}</span>
      <span>{ICON[weather.kind]} 📶 🔋</span>
    </div>
  );
}

const KIND_LABEL: Record<Label["kind"], string> = { area: "Area", landmark: "Landmark", water: "Lake", park: "Park", station: "Metro" };

function Directions({ done }: { done: () => void }) {
  const map = useCityMap();
  const [q, setQ] = useState("");
  const target = useGps((s) => s.target);
  const places = useMemo(() => {
    if (!map) return [];
    const seen = new Set<string>();
    return allLabels(map)
      .filter((l) => !seen.has(l.name) && seen.add(l.name))
      .map((l) => ({ ...l, d: Math.hypot(l.x - playerPose.x, l.z - playerPose.z) }))
      .sort((a, b) => a.d - b.d);
  }, [map]);
  const shown = places.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="phone-list">
      <input placeholder="Search places" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search places" />
      {target && (
        <button className="phone-row clear" onClick={clearWaypoint}>
          ✕ Stop directions to {target.name}
        </button>
      )}
      {shown.map((p) => (
        <button
          key={p.name}
          className="phone-row"
          onClick={() => {
            setWaypoint({ name: p.name, x: p.x, z: p.z });
            done();
          }}
        >
          <span>
            <strong>{p.name}</strong>
            <small>{KIND_LABEL[p.kind]}</small>
          </span>
          <span className="dist">{formatDistance(p.d)}</span>
        </button>
      ))}
      {!shown.length && <p className="hint">No place by that name on the map.</p>}
    </div>
  );
}

function RadioApp() {
  const { station, song } = useRadio();
  const driving = useGame((s) => s.mode === "drive");
  return (
    <div className="phone-list">
      <p className="hint">{driving ? "Playing on the vehicle's radio." : "On foot, the radio plays in your earphones."}</p>
      {STATIONS.map((s, i) => (
        <button key={s.name} className={`phone-row ${station === i ? "on" : ""}`} onClick={() => tune(i, !driving || undefined)} data-testid={`station-${i}`}>
          <span>
            <strong>{s.name}</strong>
            <small>{station === i && song ? `Now: ${song}` : s.freq}</small>
          </span>
          <span>{station === i ? "▶" : ""}</span>
        </button>
      ))}
      <button className="phone-row" onClick={() => tune(null)}>
        Off
      </button>
    </div>
  );
}

function WeatherApp() {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  let at = dayClock.hour + weather.left;
  const forecast = weather.next.map((s) => {
    const row = { kind: s.kind, from: formatClock(at) };
    at += s.hours;
    return row;
  });
  return (
    <div className="phone-weather">
      <div className="now">
        <span className="big">{ICON[weather.kind]}</span>
        <div>
          <strong>{WEATHER_LABEL(weather.kind)}</strong>
          <small>{weather.wet > 0.3 ? "Roads are wet: brake early." : weather.rain > 0 ? "Light rain" : "Roads dry"}</small>
        </div>
      </div>
      {forecast.length > 0 && (
        <ul>
          {forecast.map((f, i) => (
            <li key={i}>
              <span>From {f.from}</span>
              <span>
                {ICON[f.kind]} {WEATHER_LABEL(f.kind)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
