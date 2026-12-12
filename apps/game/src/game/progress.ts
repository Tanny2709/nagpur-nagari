// Coins, unlocks, best scores and what's equipped: changes go into the save in the store and
// are written to the browser's storage a moment later (several changes in one write). Each
// change can show a short message in the HUD ("+20 coins: four runs").

import { create } from "zustand";
import type { SaveGame } from "../save";
import { useGame } from "../store";

export const useToasts = create<{ list: { id: number; text: string }[] }>(() => ({ list: [] }));
let toastId = 0;

/** A short message in the HUD for a few seconds. */
export function toast(text: string, seconds = 3.5) {
  const id = ++toastId;
  useToasts.setState((s) => ({ list: [...s.list.slice(-3), { id, text }] }));
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) })), seconds * 1000);
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

function change(f: (g: SaveGame) => SaveGame) {
  const { game, saves } = useGame.getState();
  if (!game) return;
  const next = { ...f(game), updatedAt: Date.now() };
  useGame.setState({ game: next });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saves?.saveGame(useGame.getState().game!), 400);
}

export const coins = () => useGame.getState().game?.coins ?? 0;
export const has = (unlock: string) => useGame.getState().game?.unlocks.includes(unlock) ?? false;
export const stat = (key: string) => useGame.getState().game?.stats?.[key];
export const equipped = (slot: string) => useGame.getState().game?.equipped?.[slot];

export function earn(n: number, why?: string) {
  if (n <= 0) return;
  change((g) => ({ ...g, coins: g.coins + Math.round(n) }));
  toast(`+${Math.round(n)} coins${why ? `: ${why}` : ""}`);
}

/** Pays n coins if there are enough; false (and nothing spent) if not. */
export function spend(n: number) {
  if (coins() < n) return false;
  change((g) => ({ ...g, coins: g.coins - n }));
  return true;
}

export function unlock(id: string, label?: string) {
  if (has(id)) return;
  change((g) => ({ ...g, unlocks: [...g.unlocks, id] }));
  if (label) toast(`Unlocked: ${label}`);
}

export function equip(slot: string, value: string) {
  change((g) => ({ ...g, equipped: { ...g.equipped, [slot]: value } }));
}

/** Records a score if it beats the best ("higher" or "lower" is better); true if it's a new best. */
export function record(key: string, value: number, better: "higher" | "lower" = "higher") {
  const best = stat(key);
  if (best !== undefined && (better === "higher" ? value <= best : value >= best)) return false;
  change((g) => ({ ...g, stats: { ...g.stats, [key]: value } }));
  return true;
}

export function bump(key: string, by = 1) {
  change((g) => ({ ...g, stats: { ...g.stats, [key]: (g.stats?.[key] ?? 0) + by } }));
}

export function completeChallenge(id: string) {
  if (useGame.getState().game?.completedChallenges.includes(id)) return false;
  change((g) => ({ ...g, completedChallenges: [...g.completedChallenges, id] }));
  return true;
}
