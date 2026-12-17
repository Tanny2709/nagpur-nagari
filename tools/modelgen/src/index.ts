#!/usr/bin/env tsx
// Nagpur Nagari model generator.
//
// Usage:
//   pnpm --filter @nagari/modelgen generate
//
// Outputs .glb files to apps/game/public/models/characters/ and
// apps/game/public/models/vehicles/, creating the directories as needed.
// The game loads these at startup via modelLoader.ts.

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CHARACTER_MODELS } from "./characters.ts";
import { VEHICLE_MODELS } from "./vehicles.ts";
import { exportGlb } from "./export.ts";

const __dir = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dir, "../../../apps/game/public/models");

function generate() {
  let ok = 0, fail = 0;

  console.log("▸ Characters …");
  for (const [name, build] of Object.entries(CHARACTER_MODELS)) {
    const path = join(OUT, "characters", `${name}.glb`);
    try {
      const geo = build();
      exportGlb(geo, path);
      geo.dispose();
      console.log(`  ✓ ${name}.glb`);
      ok++;
    } catch (e) {
      console.error(`  ✗ ${name}:`, e);
      fail++;
    }
  }

  console.log("▸ Vehicles …");
  for (const [name, build] of Object.entries(VEHICLE_MODELS)) {
    const path = join(OUT, "vehicles", `${name}.glb`);
    try {
      const geo = build();
      exportGlb(geo, path);
      geo.dispose();
      console.log(`  ✓ ${name}.glb`);
      ok++;
    } catch (e) {
      console.error(`  ✗ ${name}:`, e);
      fail++;
    }
  }

  console.log(`\n${ok} models generated${fail ? `, ${fail} failed` : ""}.`);
  if (fail) process.exit(1);
}

generate();
