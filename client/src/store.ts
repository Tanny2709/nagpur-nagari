import type { Room } from "colyseus.js";
import type { MoveMode } from "@nagari/shared";
import { create } from "zustand";

export type Quality = "low" | "high";

export interface ChatLine {
  id: number;
  name: string;
  text: string;
  self: boolean;
}

interface GameStore {
  phase: "lobby" | "connecting" | "playing";
  error?: string;
  room?: Room;
  authMode?: "platform" | "guest";
  quality: Quality;
  mode: MoveMode;
  nearScooter: boolean;
  online: number;
  fps: number;
  mapSource?: "osm" | "procedural";
  chat: ChatLine[];
  addChat: (line: Omit<ChatLine, "id">) => void;
}

let chatId = 0;

export const useGame = create<GameStore>((set) => ({
  phase: "lobby",
  quality: matchMedia("(pointer: coarse)").matches ? "low" : "high",
  mode: "walk",
  nearScooter: false,
  online: 0,
  fps: 0,
  chat: [],
  addChat: (line) => set((s) => ({ chat: [...s.chat.slice(-29), { ...line, id: ++chatId }] })),
}));
