# Nagpur Nagari

A free, browser-based 3D open world of Nagpur where friends roam the city on foot or by scooter, meet at real landmarks, eat local food, play mini-games and talk. A social hangout first and a game second: no gun violence, no crime missions.

> **Name:** "GTA-Nagpur" is an internal codename only, because GTA is Rockstar Games' trademark. Don't use it in public builds, the store listing, domains or marketing. The full plan is in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

## What works today (week 1 prototype)

- A real 1 × 1 km tile of Sitabuldi and Zero Mile from OpenStreetMap: buildings extruded from their footprints, plus roads and parks. A seeded placeholder city loads if the tile hasn't been generated.
- A blockout of the Zero Mile Stone and a chai tapri.
- Third-person walk, run and jump, plus an arcade scooter (press E to ride or get off), using Rapier physics.
- Multiplayer through Colyseus. Each zone instance holds up to 60 players. The server checks every move against the top speed for walking or riding and snaps cheaters back.
- Proximity text chat within 30 m, with a rate limit and quick phrases.
- Guest login on the Spring Boot platform service. It issues a JWT, and the game server verifies it.
- On phones: a touch joystick and buttons, a low-quality preset, and an FPS counter in the HUD.

## Layout

```
client/            Vite + React + TypeScript, React Three Fiber, Rapier, Zustand
server/            Colyseus game server (Node, TypeScript): zone rooms, movement validation, chat
shared/            Protocol types and constants used by both client and server
services/platform/ Spring Boot 3.5 / Java 17: auth, profiles (friends, crews, shop, moderation next)
tools/osm/         OpenStreetMap to game tile generator
docker-compose.yml MySQL 8.4 (port 3307) and Redis 7 (port 6380) for the platform's mysql profile
```

The ports are offset (3307, 6380) so this project doesn't clash with other local MySQL or Redis instances.

## Run it

Prerequisites: Node 20+, Java 17+, Maven.

```bash
npm install
npm run osm:sitabuldi                                # one-time: fetch the real Sitabuldi tile from OSM
(cd services/platform && mvn spring-boot:run)        # terminal 1: platform on :8080 (in-memory H2)
npm run dev                                          # terminal 2: game server on :2567 + client on :5173
```

Open http://localhost:5173 in two browser windows to see each other move.

- **The platform service is optional for local play.** If it isn't running, the client joins as a guest. Set `REQUIRE_AUTH=true` on the game server to require a platform token.
- **Testing on a phone:** use the Network URL that Vite prints (same Wi-Fi). The client connects to `ws://<that host>:2567` automatically.
- **Using MySQL:** run `docker compose up -d`, then `mvn spring-boot:run -Dspring-boot.run.profiles=mysql`.

### Controls

WASD or the arrow keys move you, Shift runs and Space jumps. E gets on or off your scooter. Drag to look around. Enter opens chat.

## Tests

```bash
(cd services/platform && mvn test)   # platform API tests
npm run typecheck                    # client + server
npm run smoke -w server              # end to end; needs the game server running (and the platform, for the token path)
```

The smoke test joins two players and checks that:

- they share an instance and sync positions;
- a teleport is corrected and not broadcast to others;
- a legal scooter ride is accepted;
- chat reaches a player nearby but not one 60 m away.

## Map data

Map data © OpenStreetMap contributors, under the ODbL. The credit appears in the lobby and the HUD, and it must stay there. Share any OSM fixes we make back to OpenStreetMap.

## Next up

- Interest management: only sync players within 150 m (the Colyseus `StateView`).
- Redis presence and "join friend" routing across pods.
- A Hindi, Marathi and English profanity filter. Chat goes to Kafka for moderation.
- Hand-modelled hero landmarks (Zero Mile, Sitabuldi Fort, Variety Square) from on-site photos.
- Shrink the client bundle. Rapier WASM is most of the current 1.2 MB gzipped, so lazy-load it behind the lobby.
- 250 m tiles with levels of detail, plus streaming. Use Blender for facades.
- Phone OTP and Google sign-in, friends and crews.
