// Renders the fixed spoken lines (apps/game/src/world/voiceLines.ts) to small audio clips with a
// real Hindi voice, for the game's 3D audio (world/voiceClips.ts). macOS only (uses `say` and
// `afconvert`). Run: node --import tsx tools/voices/render.mjs
//
// LICENCE: these placeholder clips use the macOS system voice; swap the voice/engine for an
// open or licensed one before any public release.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { VOICE_LINES } from "../../apps/game/src/world/voiceLines.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../apps/game/public/audio/voices");
mkdirSync(root, { recursive: true });
const VOICE = process.env.SAY_VOICE || "Lekha"; // hi_IN; reads Marathi Devanagari

const manifest = {};
for (const l of VOICE_LINES) {
  const aiff = join(root, l.id + ".aiff");
  const m4a = join(root, l.id + ".m4a");
  // A touch slower reads more clearly.
  execFileSync("say", ["-v", VOICE, "-r", "165", "-o", aiff, l.text]);
  execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "48000", aiff, m4a]);
  rmSync(aiff);
  manifest[l.id] = { text: l.text, voice: l.voice };
  console.log("rendered", l.id, "·", l.text);
}
writeFileSync(join(root, "manifest.json"), JSON.stringify({ voice: VOICE, lines: manifest }, null, 2));
console.log("\n" + VOICE_LINES.length + " clips ->", root);
