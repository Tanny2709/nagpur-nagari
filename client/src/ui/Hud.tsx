import { useEffect, useRef, useState } from "react";
import { CHAT_MAX_LENGTH } from "@nagari/shared";
import { leave, sendChat } from "../net";
import { useGame } from "../store";

export function Hud() {
  const { online, fps, mode, nearScooter, mapSource, authMode } = useGame();
  return (
    <div className="hud">
      <div className="topbar">
        <strong>Nagpur Nagari</strong> · Sitabuldi · {online} online · {fps} fps
        {authMode === "guest" && <span className="pill">guest</span>}
        <button className="leave" onClick={leave}>
          Leave
        </button>
      </div>

      {(nearScooter || mode === "scooter") && (
        <div className="prompt">{mode === "scooter" ? "E / 🛵 to get off" : "E / 🛵 to ride your scooter"}</div>
      )}

      <Chat />

      <div className="credit">
        Map data © OpenStreetMap contributors{mapSource === "procedural" && " · placeholder city (run npm run osm:sitabuldi)"}
      </div>
    </div>
  );
}

function Chat() {
  const chat = useGame((s) => s.chat);
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && document.activeElement !== box.current) {
        e.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = () => {
    if (text.trim()) sendChat(text.trim());
    setText("");
    box.current?.blur();
  };

  return (
    <div className="chat">
      <div className="lines">
        {chat.slice(-8).map((l) => (
          <div key={l.id} className={l.self ? "self" : ""}>
            <b>{l.name}:</b> {l.text}
          </div>
        ))}
      </div>
      <input
        ref={box}
        value={text}
        maxLength={CHAT_MAX_LENGTH}
        placeholder="Enter to chat with people nearby (30 m)"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") send();
          if (e.key === "Escape") box.current?.blur();
          e.stopPropagation();
        }}
      />
      <div className="quick">
        {["Chal chai pite 🍵", "Kaay re!", "Namaste 🙏"].map((q) => (
          <button key={q} onClick={() => sendChat(q)}>
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
