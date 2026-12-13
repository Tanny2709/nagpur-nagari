#!/usr/bin/env node
/**
 * Merges all generated JSON files in tools/dialoguegen/out/ into the game's voiceLines.ts,
 * replacing the lines for each category that was regenerated (keeping announce lines and other
 * categories untouched).
 *
 * Usage:
 *   node tools/dialoguegen/merge.mjs              # dry run (prints diff)
 *   node tools/dialoguegen/merge.mjs --write      # writes voiceLines.ts in place
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, "out");
const TARGET = resolve(__dirname, "../../apps/game/src/world/voiceLines.ts");
const DRY = !process.argv.includes("--write");

if (!existsSync(OUT_DIR)) {
  console.error("No out/ directory found. Run gen.mjs first.");
  process.exit(1);
}

// Load all generated JSON files.
const generated = new Map(); // cat → VoiceLine[]
for (const f of readdirSync(OUT_DIR).filter((n) => n.endsWith(".json"))) {
  const cat = f.replace(".json", "");
  const lines = JSON.parse(readFileSync(resolve(OUT_DIR, f), "utf8"));
  generated.set(cat, lines);
}

if (generated.size === 0) {
  console.error("No JSON files in out/. Run gen.mjs first.");
  process.exit(1);
}

// Read the current file and extract the VOICE_LINES array region.
const src = readFileSync(TARGET, "utf8");
const start = src.indexOf("export const VOICE_LINES: VoiceLine[] = [");
const end = src.indexOf("];", start) + 2;
if (start === -1 || end === -1) {
  console.error("Could not locate VOICE_LINES array in voiceLines.ts");
  process.exit(1);
}

// Parse the existing lines section: keep announce + smart, replace the rest if regenerated.
const existing = [];
const lineRe = /\{ id: "([^"]+)", cat: "([^"]+)", text: "([^"]+)", gloss: "([^"]+)", voice: "([^"]+)" \}/g;
let m;
const before = src.slice(0, start);
const after = src.slice(end);
const middle = src.slice(start, end);

// Collect lines that are NOT in a regenerated category.
const kept = [];
while ((m = lineRe.exec(middle))) {
  const [, id, cat] = m;
  if (!generated.has(cat)) kept.push({ id, cat, text: m[3], gloss: m[4], voice: m[5] });
}

// Build the full new list: kept + generated (renumber generated ids to avoid collisions).
const all = [...kept];
for (const [cat, lines] of generated) {
  const startIdx = all.filter((l) => l.cat === cat).length;
  lines.forEach((l, i) => {
    all.push({ ...l, id: `${cat}-${startIdx + i + 1}`, cat });
  });
}

// Reconstruct the array block.
function fmt(l) {
  return `  { id: "${l.id}", cat: "${l.cat}", text: "${l.text}", gloss: "${l.gloss}", voice: "${l.voice}" },`;
}

// Group by category for readability.
const groups = new Map();
for (const l of all) {
  if (!groups.has(l.cat)) groups.set(l.cat, []);
  groups.get(l.cat).push(l);
}

const catOrder = ["greet", "chai", "snacks", "panipuri", "fruit", "veg", "restaurant", "sweets", "clothing", "auto", "store", "smart", "announce"];
const ordered = catOrder.flatMap((c) => groups.get(c) ?? []);
// Add any remaining categories not in the order list.
for (const [c, ls] of groups) if (!catOrder.includes(c)) ordered.push(...ls);

const newBlock =
  "export const VOICE_LINES: VoiceLine[] = [\n" +
  ordered.map(fmt).join("\n") +
  "\n];";

const newSrc = before + newBlock + after;

if (DRY) {
  console.log("DRY RUN — pass --write to apply.\n");
  console.log(`Categories to merge: ${[...generated.keys()].join(", ")}`);
  console.log(`Lines kept from existing file: ${kept.length}`);
  console.log(`Lines added from generated: ${[...generated.values()].flat().length}`);
  console.log(`New total: ${ordered.length}`);
} else {
  writeFileSync(TARGET, newSrc);
  console.log(`✓ Wrote ${ordered.length} lines to voiceLines.ts`);
  console.log("Re-render audio clips: cd tools/voices && node render.mjs");
}
