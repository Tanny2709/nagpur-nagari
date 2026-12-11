# v1 audit

11 Dec 2026. This covers every source file in the repo (about 2,900 lines). There is no git history yet: nothing has been committed.

## Summary

v1 is a small, clean multiplayer prototype: a 1 × 1 km OSM tile of Sitabuldi extruded in the browser, a box-built avatar and scooter, and Colyseus multiplayer with a Spring Boot guest login. It runs, and its end-to-end smoke test passes (10 of 10 checks on 11 Dec 2026).

Roughly a third of the code is multiplayer, auth or backend, and v2 drops all of it. The rendering stack (Vite, React, React Three Fiber, Rapier, Zustand) is the one the v2 brief asks for, so we keep it. The map, avatar and vehicle code are placeholders and get replaced. A few small pieces are worth carrying forward.

## What exists

| Area | Files | What it does |
|---|---|---|
| Client shell | `client/src/main.tsx`, `App.tsx`, `store.ts` | React root. Switches between the lobby and the game on `phase`. The Zustand store holds the Colyseus room, chat, the online count, FPS and quality |
| Lobby | `client/src/ui/Lobby.tsx` | Nickname, "16 or older" age gate, a 2-level graphics picker, Play. Joins the server through `net.ts` |
| Networking | `client/src/net.ts` | Guest login against `/api/auth/guest` (Spring Boot), then joins the Colyseus `zone` room and sends moves at 20 Hz. Handles chat and server corrections |
| Game scene | `client/src/game/Game.tsx` | R3F `Canvas`, one hemisphere and one directional light, fog, Rapier `Physics`, FPS meter |
| City | `client/src/game/City.tsx` | Loads `/tiles/sitabuldi.json` and extrudes buildings with `ExtrudeGeometry` into one vertex-coloured mesh. Roads are flat quad ribbons, parks and water are flat polygons, and the ground is one 3 km plane. Falls back to a seeded grid city if the tile is missing |
| Player | `client/src/game/LocalPlayer.tsx` | A capsule rigid body driven by `setLinvel`. Walk, run and jump relative to the camera. The "scooter" is a mode of the same capsule with arcade throttle and steering. Third-person orbit camera. Sends position to the server |
| Models | `client/src/game/models.tsx`, `landmarks.tsx` | Avatar and scooter built from boxes and spheres. Blockouts of the Zero Mile Stone and a chai tapri |
| Other players | `client/src/game/RemotePlayers.tsx` | Interpolated remote avatars with nametags |
| Input | `client/src/input.ts`, `ui/TouchControls.tsx` | A mutable input object read every frame: keyboard, mouse or touch drag for the camera, an on-screen joystick and buttons |
| HUD | `client/src/ui/Hud.tsx`, `styles.css` | Top bar (online count, FPS, Leave), ride prompt, proximity chat with quick phrases, OSM credit |
| Shared protocol | `shared/src/index.ts` | Room name, tick rate, chat limits, speed caps, message types |
| Game server | `server/` | Colyseus `ZoneRoom`: 60 players per instance, speed and bounds checks with corrections, 30 m chat with a rate limit, optional JWT check, smoke test |
| Platform service | `services/platform/` | Spring Boot 3.5 / Java 17: guest login, JWT issue, Player entity on H2 or MySQL, one controller test |
| Infra | `docker-compose.yml`, `.env.example` | MySQL 8.4 on 3307 and Redis 7 on 6380 (Redis is unused). JWT secret, ports |
| Map tool | `tools/osm/fetch-tile.mjs` | Live Overpass query around the Zero Mile node, 1 km square, local metric coordinates. Writes buildings (with heuristic heights), roads (class and width only), water and parks |
| Docs | `README.md`, `docs/BUILD_PLAN.md` | Multiplayer-first plan (accounts, crews, voice, Kafka, EKS) |

### Measured facts

- **Bundle:** one JS chunk, 3.5 MB minified and 1.20 MB gzipped. There is no code-splitting, so the lobby waits for Three.js and Rapier to download.
- **Map tile:** 250 buildings, 131 road ways, 3 parks and no water in the 1 km² around Zero Mile. The origin is the OSM Zero Mile node (21.14979, 79.08069). Building heights are mostly guessed: median 12.8 m, maximum 19.2 m.
- **Draw calls:** about 4 for the whole city (buildings, roads, parks and water are each merged into one mesh), plus about 40 for the avatar, scooter and landmarks (each primitive is its own mesh).

## Keep

| What | Why | How it carries into v2 |
|---|---|---|
| Vite + React 19 + R3F 9 + Rapier 2 + Zustand 5 + TypeScript (strict) | Matches the v2 stack exactly; current versions | Move `client/` to `apps/game/` |
| `input.ts` pattern: one mutable input object read in `useFrame`, no React re-renders | Right pattern for 60 fps input | Extend with gamepad, context buttons and rebinding |
| Camera-relative walking maths, `lerpAngle`, `approach`, `mulberry32` | Small, correct and tested by use | Move into `game/math.ts` |
| `fetch-tile.mjs` ideas: Zero Mile lookup, OSM-id-seeded heights, height rules | Good seed for citygen | Rewrite as `tools/citygen` in TypeScript with cached data and a proper projection |
| Orange palette and Devanagari-capable font stack in `styles.css` | Fits the "warm orange city" direction | Basis for the new design tokens |
| OSM credit placement (lobby and HUD) | Licence requirement | Loading screen and Credits page |
| Zero Mile and chai tapri blockouts | Placeholders until the hero models land in M2 | Delete when replaced |
| FPS meter | Basis for the debug overlay | Grows into the fps / draw calls / triangles / memory overlay |

## Remove (no multiplayer, no accounts, no backend)

| What | Notes |
|---|---|
| `server/` (Colyseus, `ZoneRoom`, `auth.ts`, smoke test) | Gameplay server no longer exists |
| `services/platform/` (Spring Boot, JWT, Player, tests, `target/`) | No accounts |
| `shared/` | Only holds the network protocol. Move the few constants (`SPEED`) into the game |
| `docker-compose.yml`, `.env.example` | No MySQL, Redis or JWT |
| `client/src/net.ts`, `game/RemotePlayers.tsx` | Networking and remote avatars |
| Chat, Leave button, online count and guest pill in `Hud.tsx` | Single player |
| Nickname, age gate and Play in `Lobby.tsx` | Replaced by the title screen (Start / Continue / New game / Settings / Credits). The 16+ gate existed for chat safety and is no longer needed, since there is no user-to-user content |
| `room`, `authMode`, `online` and `chat` in `store.ts` | |
| `colyseus.js` dependency; `/api` proxy and `PLATFORM_URL` in `vite.config.ts` | `PLATFORM_URL` was added on 11 Dec only to get v1 running next to another app on port 8080 |
| Root `dev` script (`concurrently`), `typecheck -w server`, `concurrently` | |
| Procedural fallback city in `City.tsx` | v2 always ships generated tiles; a missing tile is a build error, not a runtime fallback |
| `docs/BUILD_PLAN.md` multiplayer sections | Mark the file as superseded by `v2-plan.md`; keep it for history |

Nothing in the client depends on the server for anything other than joining and syncing, so the removal is mechanical. I recommend committing v1 as it is first and tagging it `v1`, so the deleted code stays recoverable from git.

## Technical debt and problems found

### Map and world

1. **The projection is not accurate enough for v2.** `fetch-tile.mjs` uses 110,574 m per degree of latitude (the value at the equator) and a spherical 111,320 × cos(lat) per degree of longitude. At Nagpur's latitude, the WGS84 values are 110,719 m and 103,866 m. Within v1's 1 km tile this error stays under 0.7 m, but at the edges of the Phase 1 box it reaches **2.9 m north–south and 1.8 m east–west**, which breaks M1's "under 2 m" requirement. v2 should project to UTM zone 44N.
2. **The map build is not repeatable.** Every run queries the live Overpass API, and the output is gitignored. Overpass returned "at capacity" (502) errors several times while this audit was being written. v2 should cache dated raw extracts in `data/raw/` and build from those.
3. **Most road information is thrown away.** Only `highway` is kept (and turned into a fixed width). `lanes`, `width`, `oneway`, `bridge`, `layer`, `junction`, `surface`, `sidewalk`, names and the links between ways are all dropped, so a lane graph can't be built from the current tile format.
4. **Roads are overlapping quads.** Each segment is a separate rectangle, so corners and junctions overlap and leave gaps. There are no junction meshes, markings, footpaths, kerbs or elevation. Roads also sit 3 cm above the ground, which can flicker (z-fighting) at a distance.
5. **No terrain.** The ground is a single flat plane at y = 0, so Sitabuldi Fort hill, Seminary Hills and the lake banks can't exist yet.
6. **Building collisions are wrong.** Each footprint gets a `convexHull` collider, and 72 of the 250 footprints are concave (L, U and courtyard shapes). On those, the player hits invisible walls in the hull's filled-in area. Building heights are mostly random guesses.
7. **City geometry is built at runtime on the main thread** (`ExtrudeGeometry` and merging). That's fine for 250 buildings but won't scale to a 6 km slice. There's also no LOD, culling or streaming: everything is one mesh.
8. **OSM building coverage looks thin.** 250 buildings in central Sitabuldi is far fewer than are really there. The count for the full Phase 1 box is in `v2-plan.md` (risk R1).

### Player, vehicle and camera

9. The scooter is the walking capsule with a different speed curve. There's no vehicle body, wheels, lean or suspension.
10. "On the ground" is guessed from vertical velocity (`|vel.y| < 0.15`), with no ground raycast. Slopes and stairs will break it.
11. The camera orbits at a fixed distance with no collision, so it clips through buildings in narrow lanes.
12. The avatar and scooter are about 15 separate primitive meshes with no skeleton or animation.

### Code structure

13. `input.ts` attaches global listeners when imported and never removes them. That's harmless now, but awkward for tests and hot reload.
14. Quality is two levels picked by `(pointer: coarse)`, with no benchmark or dynamic resolution.
15. Lighting is one hemisphere and one directional light, with no shadows, sky or tone-mapping settings.
16. The client has no tests (the only test was the server smoke test), there's no CI, and there's no `ASSET_LICENSES.md`. v1 uses no third-party assets, so nothing is missing yet.
17. The client is one 1.2 MB gzipped chunk. The v2 target is a title screen that's interactive in under 3 s, so the title screen needs its own small chunk and the 3D engine must load after it.
18. npm workspaces, while the v2 brief names `pnpm citygen`. Decided in `v2-plan.md` (D4).
