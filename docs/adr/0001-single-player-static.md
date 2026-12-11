# ADR 0001: Single player, static files, no backend

11 Dec 2026 · Accepted

## Context

v1 was a multiplayer prototype: a Colyseus game server, a Spring Boot guest login, and MySQL and Redis in docker-compose. The v2 brief makes the game single-player, with no accounts, and hosted as static files on a CDN.

## Decision

- Delete `server/`, `services/platform/`, `shared/`, `docker-compose.yml` and `.env.example`. The v1 code stays in git at the tag `v1`.
- Progress and settings are saved in the browser: IndexedDB, then localStorage if that's unavailable, then memory (`apps/game/src/save.ts`). Saves are versioned, and malformed or unknown-version data counts as no save.
- The title screen loads as its own small chunk. The 3D engine (Three.js and Rapier) is lazy-loaded behind it.

## Consequences

- Hosting is a static bucket plus a CDN, with no servers to run or secure.
- Clearing site data loses progress. There's no cloud save. If we ever need one, it'll be an optional export/import, not an account system.
- Without user-to-user content, the 16+ age gate and chat moderation are no longer needed.
