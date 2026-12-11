import { useState } from "react";
import { connect } from "../net";
import { useGame, type Quality } from "../store";

export function Lobby() {
  const { phase, error, quality } = useGame();
  const [name, setName] = useState(() => localStorage.getItem("nagari:name") ?? "");
  const [adult, setAdult] = useState(false);
  const connecting = phase === "connecting";
  const valid = name.trim().length >= 3 && adult;

  const play = () => {
    if (!valid || connecting) return;
    localStorage.setItem("nagari:name", name.trim());
    void connect(name.trim());
  };

  return (
    <div className="lobby">
      <div className="card">
        <h1>
          Nagpur <span>Nagari</span>
        </h1>
        <p className="tag">Roam the Orange City with friends. Prototype: Sitabuldi and Zero Mile.</p>

        <label>
          Nickname
          <input
            value={name}
            maxLength={16}
            placeholder="e.g. SantraBhau"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && play()}
            autoFocus
          />
        </label>

        <label className="row">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          I am 16 or older
        </label>

        <label>
          Graphics
          <select value={quality} onChange={(e) => useGame.setState({ quality: e.target.value as Quality })}>
            <option value="high">High (laptop)</option>
            <option value="low">Low (phone)</option>
          </select>
        </label>

        <button disabled={!valid || connecting} onClick={play}>
          {connecting ? "Joining Zero Mile..." : "Play"}
        </button>
        {error && <p className="error">{error}</p>}

        <p className="help">
          WASD / arrows to move, Shift to run, Space to jump, E to ride or leave your scooter, drag to look around,
          Enter to chat.
        </p>
        <p className="credit">Map data © OpenStreetMap contributors</p>
      </div>
    </div>
  );
}
