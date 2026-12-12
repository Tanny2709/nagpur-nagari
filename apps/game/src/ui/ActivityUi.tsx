// The HUD for things to do: messages ("+20 coins"), a food stall's menu, and a minigame's score
// and controls.

import { useEffect } from "react";
import { ateListeners, endActivity, energy, FOODS, MENUS, useActivity } from "../game/activities";
import { useMinigameHud } from "../game/minigame";
import { bump, spend, stat, toast, unlock, useToasts } from "../game/progress";
import { onUiAction } from "../input";
import { useGame } from "../store";

export function Toasts() {
  const list = useToasts((s) => s.list);
  return (
    <div className="toasts" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast" data-testid="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Coins() {
  const coins = useGame((s) => s.game?.coins ?? 0);
  return (
    <span className="coins" data-testid="coins" title="Coins">
      🪙 {coins}
    </span>
  );
}

export function MinigameHud() {
  const { title, lines, hint, big } = useMinigameHud();
  if (!title) return null;
  return (
    <>
      <div className="minigame" data-testid="minigame">
        <strong>{title}</strong>
        {lines.map((l, i) => (
          <div key={i} data-testid={`minigame-line-${i}`}>
            {l}
          </div>
        ))}
        <button className="menu-btn" onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" }))}>
          Stop
        </button>
      </div>
      {big && (
        <div className="minigame-big" data-testid="minigame-big">
          {big}
        </div>
      )}
      {hint && <div className="minigame-hint">{hint}</div>}
    </>
  );
}

/** Buys a food: coins for a faster run for a while, and a line in the food diary. */
export function buy(id: string) {
  const f = FOODS[id];
  if (!spend(f.price)) {
    toast("Not enough coins");
    return false;
  }
  energy.until = Math.max(energy.until, performance.now()) + f.energyS * 1000;
  const first = !stat(`ate:${id}`);
  bump(`ate:${id}`);
  toast(`${f.name}${first ? " (new in your food diary)" : ""}: you can run faster for ${f.energyS} s`);
  if (Object.keys(FOODS).every((k) => k === id || stat(`ate:${k}`))) unlock("foodie", "Nagpur foodie (tasted everything on the street)");
  for (const l of ateListeners) l(id);
  return true;
}

export function FoodStall() {
  const running = useActivity((s) => s.running);
  const coins = useGame((s) => s.game?.coins ?? 0);
  const menu = running?.kind === "food" ? MENUS[running.stall] : undefined;
  useEffect(() => {
    if (!menu) return;
    const off = onUiAction((a) => a === "close" && endActivity());
    const key = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= menu.foods.length) buy(menu.foods[n - 1]);
    };
    window.addEventListener("keydown", key);
    return () => {
      off();
      window.removeEventListener("keydown", key);
    };
  }, [menu]);
  if (!menu) return null;
  return (
    <div className="stall" role="dialog" aria-label={menu.name} data-testid="stall">
      <header>
        <h2>The {menu.name}</h2>
        <span>🪙 {coins}</span>
      </header>
      {menu.foods.map((id, i) => {
        const f = FOODS[id];
        const ate = stat(`ate:${id}`);
        return (
          <button key={id} className="stall-row" disabled={coins < f.price} onClick={() => buy(id)} data-testid={`buy-${id}`}>
            <span>
              <kbd>{i + 1}</kbd> {f.name}
              <small>{ate ? `had ${ate}×` : "not tried yet"}</small>
            </span>
            <span>🪙 {f.price}</span>
          </button>
        );
      })}
      <p className="hint">Food gives you energy: a faster run for a while.</p>
      <button className="stall-close" onClick={endActivity}>
        Done (Esc)
      </button>
    </div>
  );
}
