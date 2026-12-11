# ADR 0002: pnpm workspace with apps/ and tools/

11 Dec 2026 · Accepted

## Context

v1 used npm workspaces with `client/`, `server/` and `shared/`. The v2 brief names `pnpm citygen` and an `apps/game` + `tools/citygen` layout.

## Decision

- pnpm 9 workspaces. The version is pinned in `packageManager`, and the lockfile is `pnpm-lock.yaml`.
- `apps/game`: the static game (Vite, React, React Three Fiber, Rapier, Zustand).
- `tools/*`: offline pipelines. `tools/citygen` arrives in M1. Until then the v1 tile script stays at `tools/osm` (`pnpm osm:sitabuldi`).
- Root scripts: `dev`, `build`, `typecheck`, `test`, `e2e`.

## Consequences

Contributors need pnpm (`corepack enable` or `npm i -g pnpm`). CI installs it through `pnpm/action-setup`.
