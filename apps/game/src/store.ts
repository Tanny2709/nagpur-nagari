import { create } from "zustand";
import type { MoveMode, VehicleLabel } from "./config";
import { DEBUG_AT_START, type RenderStats } from "./debug";
import { defaultSettings, newGame, type SaveGame, type SaveStore, type Settings } from "./save";

export type Phase = "title" | "playing";
export type Panel = "none" | "settings" | "credits" | "confirm-new";

interface GameStore {
  phase: Phase;
  panel: Panel;
  saves?: SaveStore;
  /** The current save, or null when none exists yet. Undefined while loading. */
  game?: SaveGame | null;
  settings: Settings;
  mode: MoveMode;
  /** The vehicle within reach on foot, or the one being driven. */
  near?: VehicleLabel;
  vehicle?: VehicleLabel;
  fps: number;
  /** Performance panel (F3 or ?debug). */
  debug: boolean;
  stats?: RenderStats;
  /** The citygen area being played (Game.tsx picks it). */
  area?: string;
  /** The pause map is open: the world stops (no frames rendered, sound suspended). */
  mapOpen: boolean;
  /** The phone is up (the world carries on). */
  phoneOpen: boolean;
  /** Loading state of the city tiles (citygen output). */
  city?: { status: "loading" | "ready" | "error"; loaded: number; total: number; error?: string };
}

export const useGame = create<GameStore>(() => ({
  phase: "title",
  panel: "none",
  settings: defaultSettings(),
  mode: "walk",
  fps: 0,
  debug: DEBUG_AT_START,
  mapOpen: false,
  phoneOpen: false,
}));

export async function startGame(fresh: boolean) {
  const { saves, game } = useGame.getState();
  let next = game;
  if (fresh || !next) {
    next = newGame();
    await saves?.deleteGame();
  }
  await saves?.saveGame(next);
  useGame.setState({ game: next, phase: "playing", panel: "none", mode: "walk", near: undefined, vehicle: undefined, city: undefined, mapOpen: false, phoneOpen: false });
}

export async function quitToTitle() {
  const { saves, game } = useGame.getState();
  if (game) await saves?.saveGame(game);
  useGame.setState({ phase: "title", panel: "none", mapOpen: false, phoneOpen: false });
}

export async function updateSettings(patch: Partial<Settings>) {
  const settings = { ...useGame.getState().settings, ...patch };
  useGame.setState({ settings });
  await useGame.getState().saves?.saveSettings(settings);
}
