import { GAME_NAME, OSM_CREDIT } from "../config";
import { quitToTitle, useGame } from "../store";

export function Hud() {
  const fps = useGame((s) => s.fps);
  const mode = useGame((s) => s.mode);
  const nearScooter = useGame((s) => s.nearScooter);
  const city = useGame((s) => s.city);
  return (
    <div className="hud">
      <div className="topbar">
        <strong>{GAME_NAME}</strong> · Sitabuldi · <span data-testid="fps">{fps}</span> fps
        <button className="menu-btn" onClick={() => void quitToTitle()}>
          Menu
        </button>
      </div>

      {(nearScooter || mode === "scooter") && (
        <div className="prompt" data-testid="ride-prompt">
          {mode === "scooter" ? "E / 🛵 to get off" : "E / 🛵 to ride your scooter"}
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
