import { GAME_NAME, OSM_CREDIT } from "../config";
import { useEffect, useState } from "react";
import { input } from "../input";
import { quitToTitle, useGame } from "../store";
import { dayClock, formatClock } from "../world/sky";

export function Hud() {
  const fps = useGame((s) => s.fps);
  const mode = useGame((s) => s.mode);
  const nearScooter = useGame((s) => s.nearScooter);
  const city = useGame((s) => s.city);
  const pad = useGamepad();
  return (
    <div className="hud">
      <div className="topbar">
        <strong>{GAME_NAME}</strong> · Sitabuldi · <Clock /> · <span data-testid="fps">{fps}</span> fps
        <button className="menu-btn" onClick={() => void quitToTitle()}>
          Menu
        </button>
      </div>

      {(nearScooter || mode === "scooter") && (
        <div className="prompt" data-testid="ride-prompt">
          {`${pad ? "Y" : "E / 🛵"} ${mode === "scooter" ? "to get off" : "to ride your scooter"}`}
        </div>
      )}

      {city?.status === "loading" && (
        <div className="prompt" role="status">
          Loading Nagpur… {city.loaded}/{city.total}
        </div>
      )}
      {city?.status === "error" && (
        <div className="prompt error" role="alert">
          {city.error}
        </div>
      )}

      <div className="credit">{OSM_CREDIT}</div>
    </div>
  );
}

/** True while a gamepad is in use (prompts then name its buttons). Checked twice a second. */
function useGamepad() {
  const [pad, setPad] = useState(input.pad.connected);
  useEffect(() => {
    const id = setInterval(() => setPad(input.pad.connected), 500);
    return () => clearInterval(id);
  }, []);
  return pad;
}

/** The in-game time, refreshed twice a (real) second. */
function Clock() {
  const [text, setText] = useState(formatClock(dayClock.hour));
  useEffect(() => {
    const id = setInterval(() => setText(formatClock(dayClock.hour)), 500);
    return () => clearInterval(id);
  }, []);
  return <span data-testid="clock">{text}</span>;
}
