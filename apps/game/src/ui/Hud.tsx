import { GAME_NAME, OSM_CREDIT } from "../config";
import { useEffect, useState } from "react";
import { input, onUiAction } from "../input";
import { Minimap } from "./Minimap";
import { RadioControl } from "./RadioControl";
import { Coins, FoodStall, MinigameHud, ShopView, SmartCaption, Toasts, Wanted } from "./ActivityUi";
import { ChallengeHud } from "./PhoneApps";
import { MetroView } from "./MetroView";
import { CheatPanel } from "./CheatPanel";
import { useActivity } from "../game/activities";
import { useStation } from "../game/stationFlow";
import { playerPose } from "../player/LocalPlayer";
import { quitToTitle, useGame } from "../store";
import { dayClock, formatClock } from "../world/sky";
import { cityStream, placeName } from "../world/tiles";

function Place() {
  const [name, setName] = useState("Nagpur");
  useEffect(() => {
    const id = setInterval(() => setName(placeName(playerPose.x, playerPose.z, cityStream.places)), 1000);
    return () => clearInterval(id);
  }, []);
  return <span data-testid="place">{name}</span>;
}

const toggle = (k: "mapOpen" | "phoneOpen") => useGame.setState((s) => ({ [k]: !s[k] }));

/** M / P / Esc (and Start / Back on a gamepad) open and close the map and the phone. */
function useUiKeys() {
  useEffect(
    () =>
      onUiAction((a) => {
        const s = useGame.getState();
        if (a === "map") useGame.setState({ mapOpen: !s.mapOpen, phoneOpen: false });
        else if (a === "phone" && !s.mapOpen) toggle("phoneOpen");
        else if (a === "close") useGame.setState({ mapOpen: false, phoneOpen: false });
      }),
    [],
  );
}

export function Hud() {
  useUiKeys();
  const fps = useGame((s) => s.fps);
  const mode = useGame((s) => s.mode);
  const near = useGame((s) => s.near);
  const vehicle = useGame((s) => s.vehicle);
  const city = useGame((s) => s.city);
  const pad = useGamepad();
  const thing = useActivity((s) => s.near);
  const stationPrompt = useStation((s) => s.prompt);
  const busy = useActivity((s) => !!s.running);
  const [running, setRunning] = useState(false);
  const toggleRun = () => {
    input.touchRun = !running;
    setRunning(!running);
  };
  return (
    <div className="hud">
      <div className="topbar">
        <strong>{GAME_NAME}</strong> · <Place /> · <Clock /> · <span data-testid="fps">{fps}</span> fps · <Coins /> <Wanted />
        <span className="topbar-buttons">
          {mode === "walk" && (
            <button className={`menu-btn run-btn${running ? " run-on" : ""}`} onClick={toggleRun} title="Hold Shift to sprint">
              {running ? "🏃 Running" : "🚶 Walk"}
            </button>
          )}
          <button className="menu-btn" onClick={() => toggle("mapOpen")} data-testid="map-btn">
            Map
          </button>
          <button className="menu-btn" onClick={() => toggle("phoneOpen")} data-testid="phone-btn">
            Phone
          </button>
          <button className="menu-btn" onClick={() => void quitToTitle()}>
            Menu
          </button>
        </span>
      </div>
      <Minimap />
      <RadioControl />

      {(near || (mode === "drive" && vehicle)) && (
        <div className="prompt" data-testid="ride-prompt">
          {`${pad ? "Y" : "E / 🛵"} ${
            mode === "drive" && vehicle ? (vehicle.verb === "ride" ? "to get off" : "to get out") : `to ${near!.verb} ${near!.own ? "your" : "the"} ${near!.noun}`
          }`}
        </div>
      )}
      {!near && mode === "walk" && thing && !busy && (
        <div className="prompt" data-testid="activity-prompt">
          {`${pad ? "Y" : "E / 🛵"} to ${thing.label}`}
        </div>
      )}
      {stationPrompt && (
        <div className="prompt" data-testid="station-prompt">
          {`${pad ? "Y" : "E / 🛵"} to ${stationPrompt.label}`}
        </div>
      )}
      {mode === "drive" && <Speedo />}
      <ChallengeHud />
      <Toasts />
      <SmartCaption />
      <MinigameHud />
      <FoodStall />
      <ShopView />
      <MetroView />
      <CheatPanel />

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

/** km/h and gear while driving, read from the player five times a second. */
function Speedo() {
  const [text, setText] = useState("");
  useEffect(() => {
    const id = setInterval(() => setText(`${Math.round(Math.abs(playerPose.speed) * 3.6)} km/h${playerPose.gear ? ` · ${playerPose.gear}` : ""}`), 200);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="speedo" data-testid="speedo">
      {text}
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
