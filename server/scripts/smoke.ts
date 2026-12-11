// End-to-end smoke test against a running game server (and optionally the platform service).
//   npm run smoke -w server
// Checks: two clients share a room and see each other move, a speed hack is
// corrected, proximity chat reaches nearby players only.
import { Client, type Room } from "colyseus.js";
import { DEFAULT_ZONE, ROOM_NAME } from "@nagari/shared";

const GAME = process.env.GAME_URL ?? "ws://localhost:2567";
const PLATFORM = process.env.PLATFORM_URL ?? "http://localhost:8080";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failed++;
};

async function token(nickname: string): Promise<string | undefined> {
  try {
    const r = await fetch(`${PLATFORM}/api/auth/guest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nickname }),
    });
    return r.ok ? ((await r.json()) as { token: string }).token : undefined;
  } catch {
    return undefined;
  }
}

async function join(name: string): Promise<Room> {
  const t = await token(name);
  const room = await new Client(GAME).joinOrCreate(ROOM_NAME, { zone: DEFAULT_ZONE, name, token: t });
  console.log(`      ${name} joined room ${room.roomId} (${t ? "platform token" : "guest"})`);
  return room;
}

const a = await join("Asha");
const b = await join("Bunty");
await wait(300);

check(a.roomId === b.roomId, "both players land in the same instance");
check(a.state.players.size === 2 && b.state.players.size === 2, "each client sees 2 players");
check(b.state.players.get(a.sessionId)?.name === "Asha", "player names sync");

// Legit move: a few walking steps from where the server spawned Asha.
const start = a.state.players.get(a.sessionId)!;
const sx = start.x;
const sz = start.z;
for (let i = 1; i <= 5; i++) {
  a.send("move", { x: sx + i * 0.25, y: 1, z: sz, ry: 0, mode: "walk" });
  await wait(55);
}
await wait(200);
const seen = b.state.players.get(a.sessionId)!;
check(Math.abs(seen.x - (sx + 1.25)) < 0.01, `Bunty sees Asha walk (x=${seen.x.toFixed(2)})`);

// Speed hack: jump 200 m in one tick.
let corrected = false;
a.onMessage("correct", () => (corrected = true));
a.send("move", { x: sx + 200, y: 1, z: sz, ry: 0, mode: "walk" });
await wait(300);
check(corrected, "server sends a correction for a teleport");
check(Math.abs(b.state.players.get(a.sessionId)!.x - (sx + 1.25)) < 0.01, "teleport is not broadcast");

// Proximity chat: both are within a few metres of spawn.
const heard: string[] = [];
b.onMessage("chat", (m: { text: string }) => heard.push(m.text));
a.onMessage("chat", () => {});
a.send("chat", { text: "chal chai pite" });
await wait(300);
check(heard.includes("chal chai pite"), "nearby player hears chat");

// Ride Bunty ~60 m away at a legal scooter pace (0.9 m / 60 ms = 15 m/s), then chat again.
let bCorrected = false;
b.onMessage("correct", () => (bCorrected = true));
const bs = b.state.players.get(b.sessionId)!;
const [bx, bz] = [bs.x, bs.z];
for (let i = 1; i <= 70; i++) {
  b.send("move", { x: bx, y: 1, z: bz + i * 0.9, ry: 0, mode: "scooter" });
  await wait(60);
}
await wait(300);
check(!bCorrected, "legal scooter ride is not corrected");
const gap = Math.hypot(b.state.players.get(b.sessionId)!.x - a.state.players.get(a.sessionId)!.x, b.state.players.get(b.sessionId)!.z - a.state.players.get(a.sessionId)!.z);
check(gap > 40, `Bunty rode away (${gap.toFixed(0)} m apart)`);
a.send("chat", { text: "anyone there?" });
await wait(300);
check(!heard.includes("anyone there?"), "player 60 m away does not hear chat");

await a.leave();
await b.leave();
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
