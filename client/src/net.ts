import { Client, type Room } from "colyseus.js";
import {
  DEFAULT_ZONE,
  ROOM_NAME,
  type ChatBroadcast,
  type CorrectMsg,
  type JoinOptions,
  type MoveMsg,
} from "@nagari/shared";
import { useGame } from "./store";

const GAME_SERVER =
  import.meta.env.VITE_GAME_SERVER ??
  `${location.protocol === "https:" ? "wss" : "ws"}://${location.hostname}:2567`;

let onCorrect: ((m: CorrectMsg) => void) | undefined;
export function setCorrectionHandler(fn: typeof onCorrect) {
  onCorrect = fn;
}

/** Guest login against the Spring Boot platform service. Returns undefined if it is not running. */
async function platformGuestLogin(nickname: string): Promise<string | undefined> {
  try {
    const res = await fetch("/api/auth/guest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nickname }),
    });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { token?: string };
    return body.token;
  } catch {
    return undefined;
  }
}

export async function connect(name: string) {
  useGame.setState({ phase: "connecting", error: undefined });
  const token = await platformGuestLogin(name);

  let room: Room;
  try {
    const client = new Client(GAME_SERVER);
    const options: JoinOptions = { zone: DEFAULT_ZONE, name, token };
    room = await client.joinOrCreate(ROOM_NAME, options);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    useGame.setState({ phase: "lobby", error: `Could not join the game server at ${GAME_SERVER} (${reason})` });
    return;
  }

  room.onMessage("chat", (m: ChatBroadcast) =>
    useGame.getState().addChat({ name: m.name, text: m.text, self: m.from === room.sessionId }),
  );
  room.onMessage("correct", (m: CorrectMsg) => onCorrect?.(m));
  room.onLeave((code) => {
    useGame.setState({
      phase: "lobby",
      room: undefined,
      error: code === 1000 ? undefined : `Disconnected from the game server (code ${code})`,
    });
  });

  // Wait for the first state so we spawn where the server put us.
  await new Promise<void>((resolve) => {
    if (room.state?.players?.get?.(room.sessionId)) return resolve();
    room.onStateChange.once(() => resolve());
    setTimeout(resolve, 3000);
  });

  useGame.setState({ room, phase: "playing", authMode: token ? "platform" : "guest", chat: [] });
}

export function sendMove(m: MoveMsg) {
  useGame.getState().room?.send("move", m);
}

export function sendChat(text: string) {
  useGame.getState().room?.send("chat", { text });
}

export function leave() {
  useGame.getState().room?.leave(true);
}
