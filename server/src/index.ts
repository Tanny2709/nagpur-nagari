import { createServer } from "node:http";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { ROOM_NAME } from "@nagari/shared";
import { ZoneRoom } from "./rooms/ZoneRoom.ts";

const port = Number(process.env.PORT ?? 2567);

const httpServer = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

// One room type per zone; `zone` in join options picks the zone, and Colyseus
// opens a new instance automatically once one reaches maxClients.
gameServer.define(ROOM_NAME, ZoneRoom).filterBy(["zone"]);

await gameServer.listen(port);
console.log(`[nagari] game server listening on ws://localhost:${port}`);
