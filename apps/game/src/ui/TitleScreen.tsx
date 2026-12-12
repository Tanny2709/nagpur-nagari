import { prefetchPlay } from "../play/load";
import { deviceInfo, pickQuality } from "../autoQuality";
import { BUILDINGS_CREDIT, ELEVATION_CREDIT, LANDCOVER_CREDIT, PLACES_CREDIT, GAME_NAME, GAME_TITLE, OSM_CREDIT } from "../config";
import type { Quality } from "../save";
import { QUALITY, QUALITY_ORDER } from "../quality";
import { startGame, updateSettings, useGame } from "../store";

export function TitleScreen() {
  const game = useGame((s) => s.game);
  const panel = useGame((s) => s.panel);
  const hasSave = !!game;
  const show = (p: typeof panel) => useGame.setState({ panel: p });

  return (
    <main className="title" onPointerEnter={prefetchPlay} onTouchStart={prefetchPlay}>
      <div className="title-inner">
        <h1>
          {GAME_TITLE.first} <span>{GAME_TITLE.second}</span>
        </h1>
        <p className="tag">Roam the real streets of the Orange City.</p>

        <nav className="menu">
          {hasSave ? (
            <>
              <button className="primary" onClick={() => void startGame(false)} autoFocus>
                Continue
              </button>
              <button onClick={() => show("confirm-new")}>New game</button>
            </>
          ) : (
            <button className="primary" onClick={() => void startGame(true)} autoFocus>
              Start
            </button>
          )}
          <div className="small">
            <button onClick={() => show("settings")}>Settings</button>
            <button onClick={() => show("credits")}>Credits</button>
          </div>
        </nav>

        <p className="credit">{OSM_CREDIT}</p>
      </div>

      {panel === "settings" && <SettingsPanel onClose={() => show("none")} />}
      {panel === "credits" && <CreditsPanel onClose={() => show("none")} />}
      {panel === "confirm-new" && (
        <Panel title="Start a new game?" onClose={() => show("none")}>
          <p>Your coins, unlocks and completed challenges will be erased. Settings are kept.</p>
          <div className="row">
            <button onClick={() => show("none")}>Cancel</button>
            <button className="danger" onClick={() => void startGame(true)}>
              Erase and start
            </button>
          </div>
        </Panel>
      )}
    </main>
  );
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="panel-backdrop" onClick={onClose}>
      <section className="panel" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button className="close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const quality = useGame((s) => s.settings.quality);
  const auto = useGame((s) => s.settings.auto);
  const sound = useGame((s) => s.settings.sound);
  const picked = pickQuality(deviceInfo());
  return (
    <Panel title="Settings" onClose={onClose}>
      <label>
        <input type="checkbox" checked={sound} onChange={(e) => void updateSettings({ sound: e.target.checked })} /> Sound
      </label>
      <label>
        Graphics
        <select
          value={auto ? "auto" : quality}
          data-testid="quality"
          onChange={(e) => {
            const v = e.target.value;
            void updateSettings(v === "auto" ? { auto: true, quality: picked } : { auto: false, quality: v as Quality });
          }}
        >
          <option value="auto">Auto (for this device: {QUALITY[picked].label.split(" ")[0]})</option>
          {QUALITY_ORDER.map((q) => (
            <option key={q} value={q}>
              {QUALITY[q].label}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        {auto ? `Auto is on ${QUALITY[quality].label.split(" ")[0]} now, and steps down a level if the game runs slowly.` : "Auto picks a level for this device and steps down if the game runs slowly."}
      </p>
      <p className="hint">
        Keyboard and mouse: WASD or arrows to move, Shift to run, Space to jump, E to get on or off, eat at a stall or
        shop, take the Metro or start cricket or kite flying. F shoves someone, G snatches a nearby vehicle. Drag to look,
        wheel to zoom. M for the map, P for the phone (challenges, shop, directions), R for the radio, Esc to close or stop.
      </p>
      <p className="hint">
        Gamepad: left stick to move, right stick to look, A to jump, B to run, Y to get on or off or start things, X to
        shove, RT and LT for throttle and brake, LB and RB to zoom, Start for the map, Back for the phone. Touch: the stick
        and buttons, drag to look, pinch to zoom.
      </p>
    </Panel>
  );
}

function CreditsPanel({ onClose }: { onClose: () => void }) {
  return (
    <Panel title="Credits" onClose={onClose}>
      <p>
        <strong>{GAME_NAME}</strong> is an open world set in Nagpur. All shops and brands in the game are invented.
      </p>
      <p>
        {OSM_CREDIT}, available under the{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          Open Database Licence
        </a>
        .
      </p>
      <p>{BUILDINGS_CREDIT}.</p>
      <p>{LANDCOVER_CREDIT}.</p>
      <p>{PLACES_CREDIT}.</p>
      <p>{ELEVATION_CREDIT}.</p>
      <p className="hint">Third-party assets are listed in ASSET_LICENSES.md as they are added.</p>
    </Panel>
  );
}
