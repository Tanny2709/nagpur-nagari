import { Client, Room, ServerError } from "@colyseus/core";
import {
  CHAT_MAX_LENGTH,
  CHAT_MIN_INTERVAL_MS,
  CHAT_RADIUS_M,
  DEFAULT_ZONE,
  MAP_HALF_SIZE_M,
  MAX_PLAYERS_PER_INSTANCE,
  SPEED,
  TICK_RATE,
  type ChatBroadcast,
  type ChatSend,
  type CorrectMsg,
  type JoinOptions,
  type MoveMode,
  type MoveMsg,
} from "@nagari/shared";
import { REQUIRE_AUTH, verifyPlatformToken } from "../auth.ts";
import { PlayerState, ZoneState } from "./schema.ts";

interface AuthData {
  playerId: string;
  name: string;
}

/** Server-side bookkeeping that clients never see. */
interface Track {
  x: number;
  z: number;
  at: number;
  lastChatAt: number;
}

const COLORS = ["#ff8c1a", "#2e86de", "#10ac84", "#ee5253", "#8854d0", "#f6b93b", "#0abde3", "#e056fd"];

/** Allowed speed over the reported one: covers latency jitter and the client's frame timing. */
const SPEED_TOLERANCE = 1.5;
const SLACK_M = 1.5;

export class ZoneRoom extends Room<ZoneState> {
  maxClients = MAX_PLAYERS_PER_INSTANCE;
  private track = new Map<string, Track>();

  async onAuth(client: Client, options: JoinOptions): Promise<AuthData> {
    const fallbackName = sanitizeName(options?.name) || `Guest${client.sessionId.slice(0, 4)}`;
    if (options?.token) {
      try {
        const claims = await verifyPlatformToken(options.token);
        return { playerId: claims.sub, name: sanitizeName(claims.name) || fallbackName };
      } catch {
        throw new ServerError(401, "invalid or expired login token");
      }
    }
    if (REQUIRE_AUTH) throw new ServerError(401, "login required");
    return { playerId: `guest:${client.sessionId}`, name: fallbackName };
  }

  onCreate(options: JoinOptions) {
    this.setState(new ZoneState());
    this.state.zone = options?.zone ?? DEFAULT_ZONE;
    this.setPatchRate(1000 / TICK_RATE);

    this.onMessage("move", (client, msg: MoveMsg) => this.handleMove(client, msg));
    this.onMessage("chat", (client, msg: ChatSend) => this.handleChat(client, msg));
  }

  onJoin(client: Client, _options: JoinOptions, auth: AuthData) {
    const p = new PlayerState();
    p.name = auth.name;
    p.color = COLORS[this.state.players.size % COLORS.length];
    // Spawn in a small ring around Zero Mile so people don't stack.
    const a = Math.random() * Math.PI * 2;
    p.x = Math.cos(a) * 6;
    p.z = Math.sin(a) * 6 + 10;
    p.y = 2;
    this.state.players.set(client.sessionId, p);
    this.track.set(client.sessionId, { x: p.x, z: p.z, at: Date.now(), lastChatAt: 0 });
    console.log(`[zone:${this.state.zone}] ${auth.name} joined (${this.state.players.size} online)`);
  }

  onLeave(client: Client) {
    const p = this.state.players.get(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.track.delete(client.sessionId);
    console.log(`[zone:${this.state.zone}] ${p?.name ?? client.sessionId} left`);
  }

  /**
   * The client simulates its own movement; the server only accepts positions
   * that are reachable at the mode's top speed, otherwise it snaps the client back.
   */
  private handleMove(client: Client, msg: MoveMsg) {
    const p = this.state.players.get(client.sessionId);
    const t = this.track.get(client.sessionId);
    if (!p || !t || !isMove(msg)) return;

    const now = Date.now();
    const dt = Math.max((now - t.at) / 1000, 1 / TICK_RATE);
    const maxSpeed = (msg.mode === "scooter" ? SPEED.scooter : SPEED.run) * SPEED_TOLERANCE;
    const dist = Math.hypot(msg.x - t.x, msg.z - t.z);
    const inBounds = Math.abs(msg.x) <= MAP_HALF_SIZE_M && Math.abs(msg.z) <= MAP_HALF_SIZE_M && msg.y > -50 && msg.y < 300;

    if (!inBounds || dist > maxSpeed * dt + SLACK_M) {
      const correct: CorrectMsg = { x: p.x, y: p.y, z: p.z };
      client.send("correct", correct);
      t.at = now;
      return;
    }

    p.x = msg.x;
    p.y = msg.y;
    p.z = msg.z;
    p.ry = msg.ry;
    p.mode = msg.mode;
    t.x = msg.x;
    t.z = msg.z;
    t.at = now;
  }

  private handleChat(client: Client, msg: ChatSend) {
    const p = this.state.players.get(client.sessionId);
    const t = this.track.get(client.sessionId);
    if (!p || !t || typeof msg?.text !== "string") return;

    const now = Date.now();
    if (now - t.lastChatAt < CHAT_MIN_INTERVAL_MS) return; // rate limit
    const text = msg.text.replace(/[\u0000-\u001f]/g, "").trim().slice(0, CHAT_MAX_LENGTH);
    if (!text) return;
    t.lastChatAt = now;

    // TODO: Hindi / Marathi / English profanity filter, and publish to Kafka for moderation.
    const out: ChatBroadcast = { from: client.sessionId, name: p.name, text, at: now };
    for (const c of this.clients) {
      const other = this.state.players.get(c.sessionId);
      if (other && Math.hypot(other.x - p.x, other.z - p.z) <= CHAT_RADIUS_M) c.send("chat", out);
    }
  }
}

function isMove(m: unknown): m is MoveMsg {
  const v = m as MoveMsg;
  return (
    !!v &&
    [v.x, v.y, v.z, v.ry].every((n) => typeof n === "number" && Number.isFinite(n)) &&
    (v.mode === "walk" || v.mode === ("scooter" satisfies MoveMode))
  );
}

function sanitizeName(name: unknown): string {
  if (typeof name !== "string") return "";
  return name.replace(/[^\p{L}\p{N}_ .-]/gu, "").trim().slice(0, 16);
}
