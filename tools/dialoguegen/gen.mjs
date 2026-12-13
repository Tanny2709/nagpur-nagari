#!/usr/bin/env node
/**
 * Dialogue generator: calls the NVIDIA-hosted Nemotron model to expand the game's hardcoded
 * Vidarbha Marathi voice lines. Writes a JSON blob that can be pasted / merged into voiceLines.ts.
 *
 * Usage:
 *   # Load your NVIDIA API key from the secret file first:
 *   set +x; set -a; . ~/.config/nvidia/agent.env; set +a
 *
 *   # Then run:
 *   node tools/dialoguegen/gen.mjs
 *   node tools/dialoguegen/gen.mjs --cat greet --count 10
 *   node tools/dialoguegen/gen.mjs --cat chai --count 6
 *   node tools/dialoguegen/gen.mjs --all             # expand every category
 *
 * Output: tools/dialoguegen/out/<cat>.json  (also printed to stdout)
 *
 * The NVIDIA base URL is https://integrate.api.nvidia.com/v1 — no gateway needed, the endpoint
 * is OpenAI-compatible and we call it directly with fetch.
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, "out");

const API_KEY = process.env.NVIDIA_API_KEY;
if (!API_KEY) {
  console.error("Error: NVIDIA_API_KEY is not set.");
  console.error("Load it with:  set +x; set -a; . ~/.config/nvidia/agent.env; set +a");
  process.exit(1);
}

const BASE_URL = "https://integrate.api.nvidia.com/v1";
const MODEL = "nvidia/nemotron-ultra-253b-v1"; // Nemotron Ultra (OpenAI-compatible endpoint)

// All the vendor/NPC categories the game uses.
const CATEGORIES = {
  greet: { label: "passer-by greetings", voice: "both", context: "generic pedestrians on the street" },
  chai: { label: "chai / tea stall vendors", voice: "man", context: "selling cutting chai at a roadside stall" },
  snacks: { label: "snack stall vendors", voice: "man", context: "selling tarri poha, samosa, bhakar vadi" },
  panipuri: { label: "pani puri vendors", voice: "woman", context: "selling spicy pani puri at a chaat stall" },
  fruit: { label: "fruit vendors", voice: "man", context: "selling fresh oranges (Nagpur's famous crop) and other fruits" },
  veg: { label: "vegetable vendors", voice: "woman", context: "selling fresh vegetables at a morning sabzi mandi" },
  restaurant: { label: "restaurant callers", voice: "both", context: "outside a Saoji or Varhadi restaurant" },
  sweets: { label: "sweet shop vendors", voice: "man", context: "selling pedha, barfi, ladoo at a mithai shop" },
  clothing: { label: "clothing store", voice: "woman", context: "inviting people into a saree/garment shop" },
  auto: { label: "auto mechanic / garage", voice: "man", context: "auto workshop or spare parts shop in Nagpur" },
  store: { label: "general kirana store", voice: "both", context: "a small neighbourhood kirana (grocery) shop" },
  smart: { label: "storyteller at Zero Mile Stone", voice: "man", context: "wise old man at Zero Mile Stone narrating Nagpur history and life tips in Vidarbha Marathi slang" },
};

function buildPrompt(cat, { label, voice, context }, count) {
  const voiceNote = voice === "both"
    ? `Mix about half "man" and half "woman" voices.`
    : `Use voice "${voice}" for all lines.`;

  return `You are a native Vidarbha Marathi speaker helping a game developer create authentic NPC dialogue for an open-world game set in Nagpur, Maharashtra.

Write exactly ${count} short spoken lines for a "${label}" NPC (${context}).

RULES:
1. Write in authentic Vidarbha / Nagpur dialect Marathi (Devanagari script). Use real local words like: हाय (is), राव (buddy), भाऊ (brother), ताई (sister), साहेब (sir), लय (very/lot), तर्री (the spicy tarri poha), संत्रे (oranges), एकदम (completely), झक्कास (first class / excellent), काय (what/how), बघा (see/look), घ्या (take), या (come). NOT standard Pune Marathi.
2. Each line is 6-12 words — short, punchy, natural street-level speech.
3. Provide an English gloss (a natural translation, not word-for-word).
4. ${voiceNote}
5. Make each line feel different — vary the opening word, the emotion (inviting, joking, proud, urgent), and what is highlighted.
6. Do NOT repeat lines from the seed examples below.

Seed examples to avoid repeating (but match this style and authenticity):
- चहा घ्या साहेब, एकदम कडक! (Have tea, sir — really strong!)
- तर्री पोहा तयार हाय, घ्या! (Tarri poha's ready!)
- ताजे संत्रे घ्या, गोड हायेत! (Fresh sweet oranges!)

Return ONLY a JSON array — no extra text, no markdown fences. Each element:
{ "text": "<Devanagari>", "gloss": "<English>", "voice": "man"|"woman" }`;
}

async function generate(cat, meta, count) {
  const prompt = buildPrompt(cat, meta, count);

  const resp = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.9,
      top_p: 0.95,
      max_tokens: 2048,
    }),
  });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`API error ${resp.status}: ${body}`);
  }

  const data = await resp.json();
  const raw = data.choices?.[0]?.message?.content ?? "";

  // Strip markdown fences if the model added them despite instructions.
  const cleaned = raw.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/, "").trim();

  let lines;
  try {
    lines = JSON.parse(cleaned);
  } catch {
    throw new Error(`Model returned non-JSON:\n${raw}`);
  }

  if (!Array.isArray(lines)) throw new Error("Expected a JSON array");

  // Assign stable IDs.
  return lines.map((l, i) => ({
    id: `${cat}-${i + 1}`,
    cat,
    text: l.text,
    gloss: l.gloss,
    voice: l.voice ?? meta.voice,
  }));
}

function toTs(lines) {
  return lines.map((l) =>
    `  { id: "${l.id}", cat: "${l.cat}", text: "${l.text}", gloss: "${l.gloss}", voice: "${l.voice}" },`
  ).join("\n");
}

// --- CLI parsing ---
const args = process.argv.slice(2);
const all = args.includes("--all");
const catArg = args.find((a, i) => args[i - 1] === "--cat");
const countArg = Number(args.find((a, i) => args[i - 1] === "--count") ?? "8");

const toRun = all
  ? Object.entries(CATEGORIES)
  : catArg
  ? [[catArg, CATEGORIES[catArg]]]
  : [["greet", CATEGORIES.greet]]; // default: just greetings as a demo

if (catArg && !CATEGORIES[catArg]) {
  console.error(`Unknown category "${catArg}". Available: ${Object.keys(CATEGORIES).join(", ")}`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });

for (const [cat, meta] of toRun) {
  console.log(`\n→ Generating ${countArg} lines for [${cat}] (${meta.label})...`);
  try {
    const lines = await generate(cat, meta, countArg);
    const outPath = resolve(OUT_DIR, `${cat}.json`);
    writeFileSync(outPath, JSON.stringify(lines, null, 2));
    console.log(`  ✓ Saved ${lines.length} lines → ${outPath}`);
    console.log("\n  TypeScript snippet (paste into VOICE_LINES in voiceLines.ts):\n");
    console.log(toTs(lines));
  } catch (err) {
    console.error(`  ✘ ${cat}: ${err.message}`);
  }
}

console.log("\nDone. Review the generated lines with a Vidarbha Marathi speaker before shipping (TODO-VERIFY).");
