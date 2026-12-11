// Protocol shared by the browser client and the Colyseus game server.

export const ROOM_NAME = "zone";
export const DEFAULT_ZONE = "sitabuldi";

/** Server patch rate and client send rate. */
export const TICK_RATE = 20;
export const MAX_PLAYERS_PER_INSTANCE = 60;

/** Players within this radius see each other's text chat. */
export const CHAT_RADIUS_M = 30;
export const CHAT_MAX_LENGTH = 200;
export const CHAT_MIN_INTERVAL_MS = 700;

/** Planned: only sync players within this radius (not wired yet). */
export const INTEREST_RADIUS_M = 150;

/** Playable area is a square of this half-size around Zero Mile (metres). */
export const MAP_HALF_SIZE_M = 700;

/** Top speeds in metres per second. */
export const SPEED = {
  walk: 3.2,
  run: 6.5,
  scooter: 16, // ~58 km/h
} as const;

export type MoveMode = "walk" | "scooter";

export interface JoinOptions {
  zone?: string;
  name?: string;
  /** JWT from the platform service; omitted in guest mode. */
  token?: string;
}

/** Client -> server, sent at TICK_RATE. Position is the physics body centre. */
export interface MoveMsg {
  x: number;
  y: number;
  z: number;
  /** Heading in radians around +Y. */
  ry: number;
  mode: MoveMode;
}

/** Server -> client when a move is rejected (speed hack, out of bounds). */
export interface CorrectMsg {
  x: number;
  y: number;
  z: number;
}

/** Client -> server. */
export interface ChatSend {
  text: string;
}

/** Server -> clients within CHAT_RADIUS_M of the sender. */
export interface ChatBroadcast {
  from: string;
  name: string;
  text: string;
  at: number;
}
