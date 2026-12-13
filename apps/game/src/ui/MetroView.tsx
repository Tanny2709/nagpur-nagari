// The Metro ticket window (open at a station, Phase 2 P3) and the ride overlay with a Skip button.

import { useEffect, useMemo, useState } from "react";
import { playerPose } from "../player/LocalPlayer";
import { useGame } from "../store";
import { onUiAction } from "../input";
import { buyTicket, closeMetro, loadStations, travel, useAnnounce, useMetro } from "../game/metroTrip";
import { arriveAtPlatform, useStation } from "../game/stationFlow";
import { toast } from "../game/progress";
import { dist2d, fareFor, type Station } from "../game/metroTransport";
import { formatDistance } from "../map/gps";

export function MetroView() {
  const menuAt = useMetro((s) => s.menuAt);
  const ride = useMetro((s) => s.ride);
  const area = useGame((s) => s.area);
  const coins = useGame((s) => s.game?.coins ?? 0);
  const [stations, setStations] = useState<Station[]>([]);
  const [picked, setPicked] = useState<Station>();
  const inStation = useStation((s) => s.phase !== "none");

  useEffect(() => {
    if (!area) return;
    void loadStations(area).then(setStations);
  }, [area]);
  useEffect(() => {
    if (!menuAt) setPicked(undefined);
  }, [menuAt]);
  useEffect(() => {
    if (!menuAt) return;
    return onUiAction((a) => a === "close" && closeMetro());
  }, [menuAt]);

  const others = useMemo(() => {
    if (!menuAt) return [];
    return stations.filter((s) => s.name !== menuAt.name).sort((a, b) => dist2d(menuAt, a) - dist2d(menuAt, b));
  }, [stations, menuAt]);

  if (ride) {
    return (
      <div className="metro-ride" data-testid="metro-ride">
        <Announcement />
        <div className="metro-ride-bar">
          <strong>Metro</strong> · {ride.from.name} → {ride.to.name}
          <div className="metro-progress">
            <span style={{ width: `${Math.round((ride.along / Math.max(1, ride.total)) * 100)}%` }} />
          </div>
          {ride.atStation && performance.now() / 1000 < ride.dwellUntil && <span className="metro-stop" data-testid="metro-stop">● {ride.atStation}</span>}
          <button onClick={() => arriveAtPlatform(ride.to)} data-testid="metro-skip">
            Skip ›
          </button>
        </div>
      </div>
    );
  }

  if (!menuAt) return null;
  return (
    <div className="metro" role="dialog" aria-label="Metro tickets" data-testid="metro">
      <header>
        <h2>🚇 {menuAt.name} Metro</h2>
        <button className="close" onClick={closeMetro} aria-label="Close">
          ✕
        </button>
      </header>
      <p className="hint">
        {menuAt.lines.join(" · ")} · 🪙 {coins}
      </p>
      {!picked ? (
        <div className="metro-list">
          {others.map((s) => (
            <button key={s.name} className="phone-row" onClick={() => setPicked(s)} data-testid={`metro-dest-${s.name.replace(/\s+/g, "-")}`}>
              <span>
                <strong>{s.name}</strong>
                <small>{s.lines.join(" · ")}</small>
              </span>
              <span className="dist">🪙 {fareFor(menuAt, s)}</span>
            </button>
          ))}
          {!others.length && <p className="hint">No other stations on the map.</p>}
        </div>
      ) : (
        <div className="metro-buy">
          <p>
            <strong>{menuAt.name}</strong> → <strong>{picked.name}</strong>
            <br />
            {formatDistance(dist2d(menuAt, picked))} · ticket 🪙 {fareFor(menuAt, picked)}
          </p>
          <div className="metro-actions">
            <button
              disabled={coins < fareFor(menuAt, picked)}
              onClick={() => {
                if (!area) return;
                if (inStation && buyTicket(menuAt, picked)) {
                  useStation.setState({ dest: picked });
                  closeMetro();
                  toast(`Ticket to ${picked.name} — go up to the platform and board`);
                } else if (!inStation) travel(area, menuAt, picked, "ride");
              }}
              data-testid="metro-ride-btn"
            >
              {inStation ? "Buy ticket" : "Ride the train"}
            </button>
            <button disabled={coins < fareFor(menuAt, picked)} onClick={() => area && travel(area, menuAt, picked, "fast")} data-testid="metro-fast-btn">
              Fast-travel
            </button>
          </div>
          <button className="metro-back" onClick={() => setPicked(undefined)}>
            ‹ Back
          </button>
        </div>
      )}
    </div>
  );
}

function Announcement() {
  const a = useAnnounce();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 300);
    return () => clearInterval(id);
  }, []);
  if (!a.text || performance.now() / 1000 > a.until) return null;
  return (
    <div className="metro-announce" data-testid="metro-announce">
      <span className="mr">{a.text}</span>
      <span className="en">{a.sub}</span>
    </div>
  );
}

/** Whether the player is on foot near a station; drives the E prompt via metroTrip.near. */
export function stationInReach(stations: Station[], reach: number): Station | undefined {
  let best: Station | undefined;
  let bd = reach;
  for (const s of stations) {
    const d = Math.hypot(s.x - playerPose.x, s.z - playerPose.z);
    if (d < bd) [best, bd] = [s, d];
  }
  return best;
}
