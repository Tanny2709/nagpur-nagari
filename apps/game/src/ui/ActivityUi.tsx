// The HUD for things to do: messages ("+20 coins"), a food stall's menu, and a minigame's score
// and controls.

import { useEffect, useState } from "react";
import { ateListeners, endActivity, energy, FOODS, MENUS, useActivity } from "../game/activities";
import { shopMenu } from "../game/shopsData";
import { ITEMS } from "../game/shop";
import { useMinigameHud } from "../game/minigame";
import { bump, equip, has, spend, stat, toast, unlock, useToasts } from "../game/progress";
import { parked } from "../vehicles/parked";
import { onUiAction } from "../input";
import { stars, useHeat } from "../game/streetActions";
import { useSmartCaption } from "../game/smartNpc";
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

/** Police "heat" from street trouble (P6): wanted stars, shown only when there's any. */
export function Wanted() {
  const heat = useHeat((s) => s.heat);
  const n = stars(heat);
  if (n <= 0) return null;
  return (
    <span className="wanted" data-testid="wanted" title="Police heat">
      {"★".repeat(n)}
      {"☆".repeat(3 - n)}
    </span>
  );
}

/** The smart storyteller's lines (Phase 2): a subtitle at the bottom, not a box over his head. */
export function SmartCaption() {
  const { name, text, until } = useSmartCaption();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 300);
    return () => clearInterval(id);
  }, []);
  if (!text || performance.now() / 1000 > until) return null;
  return (
    <div className="smart-caption" data-testid="smart-caption">
      <span className="who">{name}</span>
      {text}
    </div>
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

/** Buy a wardrobe item from a store: pay, unlock it, and put it on. */
function buyWear(id: string) {
  const it = ITEMS.find((i) => i.id === id);
  if (!it) return;
  if (!has(id) && it.price > 0) {
    if (!spend(it.price)) {
      toast("Not enough coins");
      return;
    }
    unlock(id, it.name);
  }
  equip(it.slot, it.value);
  if (it.slot === "paint" && !parked.repaintOwn(it.value)) toast("Your scooter gets its new paint when you park it");
  else toast(`${it.name}: done`);
}

/** A shop you walked into (P4): a food place or a store, from shops.json. */
export function ShopView() {
  const running = useActivity((s) => s.running);
  const coins = useGame((s) => s.game?.coins ?? 0);
  const shop = running?.kind === "shop" ? running.shop : undefined;
  useEffect(() => {
    if (!shop) return;
    const off = onUiAction((a) => a === "close" && endActivity());
    const menu = shopMenu(shop.cat);
    const key = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n < 1 || n > menu.length) return;
      const b = menu[n - 1];
      if (b.kind === "food") buy(b.food);
      else buyWear(b.item);
    };
    window.addEventListener("keydown", key);
    return () => {
      off();
      window.removeEventListener("keydown", key);
    };
  }, [shop]);
  if (!shop) return null;
  const menu = shopMenu(shop.cat);
  return (
    <div className="stall" role="dialog" aria-label={shop.name} data-testid="shop">
      <header>
        <h2>{shop.name}</h2>
        <span>🪙 {coins}</span>
      </header>
      {menu.map((b, i) => {
        if (b.kind === "food") {
          const f = FOODS[b.food];
          const ate = stat(`ate:${b.food}`);
          return (
            <button key={b.food} className="stall-row" disabled={coins < f.price} onClick={() => buy(b.food)} data-testid={`buy-${b.food}`}>
              <span>
                <kbd>{i + 1}</kbd> {f.name}
                <small>{ate ? `had ${ate}×` : "not tried yet"}</small>
              </span>
              <span>🪙 {f.price}</span>
            </button>
          );
        }
        const it = ITEMS.find((x) => x.id === b.item)!;
        const owned = has(it.id);
        return (
          <button key={it.id} className="stall-row" disabled={!owned && coins < it.price} onClick={() => buyWear(it.id)} data-testid={`buy-${it.id}`}>
            <span>
              <kbd>{i + 1}</kbd> <span className="swatch" style={{ background: it.value }} /> {it.name}
              <small>{owned ? "owned: tap to wear" : "tap to buy"}</small>
            </span>
            <span>{owned ? "" : `🪙 ${it.price}`}</span>
          </button>
        );
      })}
      <p className="hint">{shop.food ? "Food gives you energy: a faster run for a while." : "Spend your coins."}</p>
      <button className="stall-close" onClick={endActivity}>
        Done (Esc)
      </button>
    </div>
  );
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
