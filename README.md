# Nagpur Nagari

A free, single-player 3D open world set in real Nagpur that runs in the browser. Open the link, press Start, and you're at Zero Mile. Walk, ride a scooter, explore real roads and landmarks. There are no guns, no combat and no crime missions.

> **Name:** "GTA-Nagpur" is an internal codename only, because GTA is Rockstar Games' trademark. Don't use it in public builds, domains or marketing. "Nagpur Nagari" is the working title (`apps/game/src/config.ts`).

**Plan:** [docs/v2-plan.md](docs/v2-plan.md) · **v1 audit:** [docs/v1-audit.md](docs/v1-audit.md) · **Decisions:** [docs/adr/](docs/adr/) · **Asset licences:** [docs/ASSET_LICENSES.md](docs/ASSET_LICENSES.md)

## Status: M0 done (clean-up)

- A title screen with Start, or Continue and New game once a save exists, plus Settings and Credits.
- Progress and settings are saved in the browser (IndexedDB, with localStorage as the fallback). There's no login and no server.
- The v1 world is still in place: a 1 × 1 km OSM tile around Zero Mile with extruded buildings and flat roads, a box-built avatar and an arcade scooter. M1 replaces it with real road geometry.
- The v1 multiplayer code (the Colyseus server and the Spring Boot login) has been removed. It's kept in git at the tag `v1`.

## Run it

Prerequisites: Node 20 or later and pnpm 9 (`corepack enable`, or `npm i -g pnpm`).

```bash
pnpm install
pnpm osm:sitabuldi   # one-time: fetch the Sitabuldi tile from OpenStreetMap
pnpm dev             # http://localhost:5173
```

To test on a phone, open the Network URL that Vite prints. The phone must be on the same Wi-Fi.

**Controls:** WASD or the arrow keys move you, Shift runs and Space jumps. E gets on or off the scooter. Drag to look around.

## Layout

```
apps/game/     Vite + React + React Three Fiber + Rapier + Zustand (static build)
  src/save.ts  local save system
  src/play/    lazy-loaded 3D engine chunk
  e2e/         Playwright smoke test
tools/osm/     v1 OSM tile fetcher (replaced by tools/citygen in M1)
docs/          plan, audit, ADRs, asset licences
```

## Checks

```bash
pnpm typecheck
pnpm test     # unit tests (Vitest)
pnpm e2e      # Playwright: open, Start, ride the scooter 30 s, Continue
pnpm build
```

CI runs all four on every push and pull request (`.github/workflows/ci.yml`).

## Map data

Map data © OpenStreetMap contributors, under the [ODbL](https://opendatacommons.org/licenses/odbl/). The credit appears on the title screen, the loading screen, the HUD and the Credits page, and it must stay there.
