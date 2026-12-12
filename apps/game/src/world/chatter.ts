// Street chatter and shopkeepers' call-outs (Phase 2 P5/P5b): short, friendly lines in the
// Marathi/Hindi you hear around Nagpur, shown as little speech bubbles with a synthesised voice
// (voices.ts — no recordings, no real words spoken). A fixed, curated database, not random noise:
// passers-by chat, and vendors call you over to buy in Vidarbha Marathi.
//
// TODO-VERIFY: these are common, friendly everyday phrases (greetings, oranges, tarri poha, Saoji,
// cricket) and vendor patter. They are deliberately gentle — nothing offensive, nothing aimed at
// any real person or group. Worth a check by a Nagpur/Vidarbha speaker before release.

import { CanvasTexture, Group, Sprite, SpriteMaterial } from "three";
import { speak, type Voice } from "./voices";

export interface Phrase {
  /** The line as shown. */
  text: string;
  /** A plain-English gloss, kept for notes (not shown in game). */
  gloss: string;
}

/** Passers-by: greetings and small talk. */
export const PHRASES: Phrase[] = [
  { text: "काय मग, कसं चाललंय?", gloss: "So, how's it going?" },
  { text: "राम राम मंडळी!", gloss: "Greetings, everyone!" },
  { text: "भो, काय भारी हाय ना!", gloss: "Man, isn't that great!" },
  { text: "चला, निघतो आता", gloss: "Alright, I'll head off now" },
  { text: "तर्री पोहा खाल्ला का सकाळी?", gloss: "Did you have tarri poha this morning?" },
  { text: "चहा पिऊ या का जरा?", gloss: "Shall we grab some tea?" },
  { text: "आज लय गरमी हाय राव", gloss: "It's really hot today, man" },
  { text: "कुठं निघाले एवढ्या घाईत?", gloss: "Where off to in such a hurry?" },
  { text: "अरे व्वा, एकदम झक्कास!", gloss: "Oh wow, first-class!" },
  { text: "संध्याकाळी क्रिकेट खेळतो का?", gloss: "Playing cricket in the evening?" },
  { text: "जरा सांभाळून रे भाऊ", gloss: "Watch out a bit, brother" },
  { text: "क्या भाऊ, मजेत ना?", gloss: "How's it, friend — all good?" },
  { text: "बस, चाललंय आपलं इकडंच", gloss: "Eh, just getting by around here" },
  { text: "संत्रानगरीची शान हाय ही", gloss: "This is the pride of the orange city" },
  { text: "सावकाश जा रे, घाई नको", gloss: "Go slow, no rush" },
  { text: "सिताबर्डीला जायचंय का?", gloss: "Heading to Sitabuldi?" },
  { text: "आज संत्रे एकदम गोड हायेत", gloss: "The oranges are really sweet today" },
  { text: "मेट्रोनं जाऊ, लवकर पोहोचू", gloss: "Let's take the Metro, we'll get there faster" },
  { text: "अरे ऐक ना जरा इकडं", gloss: "Hey, listen here a sec" },
  { text: "झालं का जेवण?", gloss: "Had your meal yet?" },
];

/**
 * Vendors and shopkeepers calling you over, by what they sell. Keyed so a stall or shop maps to
 * the right patter (game/vendorLines.ts does the mapping).
 */
export const VENDOR_CALLS: Record<string, Phrase[]> = {
  chai: [
    { text: "चहा घ्या साहेब, एकदम कडक!", gloss: "Have some tea, sir — really strong!" },
    { text: "गरमागरम चहा, या या!", gloss: "Piping hot tea, come, come!" },
  ],
  snacks: [
    { text: "तर्री पोहा तयार हाय, घ्या!", gloss: "Tarri poha's ready, have some!" },
    { text: "समोसा गरम हाय साहेब!", gloss: "Samosas are hot, sir!" },
  ],
  panipuri: [
    { text: "पाणीपुरी खा ना भाऊ, तिखट!", gloss: "Have pani puri, brother — spicy!" },
    { text: "एक प्लेट पुरी लावू का?", gloss: "Shall I make you a plate of puri?" },
  ],
  fruit: [
    { text: "ताजे संत्रे घ्या, गोड हायेत!", gloss: "Take fresh oranges, they're sweet!" },
    { text: "केळी, संत्रे — एकदम ताजं!", gloss: "Bananas, oranges — totally fresh!" },
  ],
  veg: [{ text: "ताजी भाजी घ्या ताई!", gloss: "Take fresh vegetables, sister!" }],
  restaurant: [
    { text: "या साहेब, सावजी मटण तयार!", gloss: "Come in, sir — Saoji mutton's ready!" },
    { text: "वऱ्हाडी थाळी घ्या, पोटभर!", gloss: "Have the Varhadi thali, a full meal!" },
  ],
  sweets: [
    { text: "गोडाधोड घ्या, ताजे पेढे!", gloss: "Have something sweet — fresh pedhas!" },
    { text: "मिठाई घेऊन जा साहेब!", gloss: "Take some sweets with you, sir!" },
  ],
  clothing: [
    { text: "नवीन कापड आलंय, बघा ना!", gloss: "New cloth has come in, do have a look!" },
    { text: "या ताई, साड्या बघा!", gloss: "Come, sister, see the sarees!" },
  ],
  auto: [{ text: "गाडीचं काम हाय का साहेब?", gloss: "Any work on your vehicle, sir?" }],
  store: [
    { text: "या, काय पाहिजे सांगा!", gloss: "Come in, tell me what you need!" },
    { text: "सगळं मिळंल इथं, बघा!", gloss: "You'll get everything here, have a look!" },
  ],
};

/** How often, on average, a new line starts (seconds). Fewer at night. */
export function chatterGap(hour: number): number {
  const night = hour < 6 || hour > 22;
  return night ? 7 : 2.5;
}

export const BUBBLE_SECONDS = 3.2;
/** Only people within this of the camera chatter. */
export const CHATTER_RANGE_M = 22;

/** A speech-bubble sprite (its anchor at the bottom, so it sits above a head). */
export function makeBubbleSprite(): Sprite {
  const sprite = new Sprite(new SpriteMaterial({ transparent: true, depthTest: true, depthWrite: false }));
  sprite.visible = false;
  sprite.center.set(0.5, 0);
  return sprite;
}

interface Bubble {
  sprite: Sprite;
  walker: number;
  until: number;
}

/** A small pool of bubbles that hop between nearby people, each with a synthesised voice. */
export class Bubbles {
  readonly group = new Group();
  private readonly pool: Bubble[] = [];
  private nextAt = 0;
  private order: number[] = shuffle(PHRASES.length);
  private oi = 0;

  constructor(max = 4) {
    for (let i = 0; i < max; i++) {
      const sprite = makeBubbleSprite();
      this.group.add(sprite);
      this.pool.push({ sprite, walker: -1, until: 0 });
    }
  }

  update(nowS: number, hour: number, candidates: number[], infoOf: (walker: number) => { x: number; y: number; z: number; look: number } | undefined) {
    for (const b of this.pool) {
      if (b.walker < 0) continue;
      const p = nowS < b.until && infoOf(b.walker);
      if (!p) {
        b.walker = -1;
        b.sprite.visible = false;
        continue;
      }
      b.sprite.position.set(p.x, p.y + 2.15, p.z);
    }
    if (nowS < this.nextAt) return;
    this.nextAt = nowS + chatterGap(hour) * (0.5 + Math.random());
    const free = this.pool.find((b) => b.walker < 0);
    if (!free || !candidates.length) return;
    const walker = candidates[Math.floor(Math.random() * candidates.length)];
    if (this.pool.some((b) => b.walker === walker)) return;
    const info = infoOf(walker);
    if (!info) return;
    // Cycle through the phrases in a shuffled order (no immediate repeats), not pure random.
    const phrase = PHRASES[this.order[this.oi++ % this.order.length]];
    if (this.oi % this.order.length === 0) this.order = shuffle(PHRASES.length);
    setBubbleText(free.sprite, phrase.text);
    free.walker = walker;
    free.until = nowS + BUBBLE_SECONDS;
    free.sprite.visible = true;
    speak(info.x, info.y + 1.6, info.z, info.look === 1 ? "woman" : "man", 2 + Math.floor(Math.random() * 3));
  }

  dispose() {
    for (const b of this.pool) {
      (b.sprite.material as SpriteMaterial).map?.dispose();
      b.sprite.material.dispose();
    }
  }
}

/** A Fisher-Yates order of 0..n-1. */
function shuffle(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const texCache = new Map<string, CanvasTexture>();

export function setBubbleText(sprite: Sprite, text: string) {
  let tex = texCache.get(text);
  if (!tex) {
    const pad = 16;
    const font = "28px system-ui, 'Noto Sans Devanagari', sans-serif";
    const measure = document.createElement("canvas").getContext("2d")!;
    measure.font = font;
    const w = Math.ceil(measure.measureText(text).width) + pad * 2;
    const h = 44 + 14;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.font = font;
    g.textBaseline = "middle";
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.strokeStyle = "rgba(0,0,0,0.15)";
    roundRect(g, 1, 1, w - 2, 42, 10);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(w / 2 - 8, 42);
    g.lineTo(w / 2, 56);
    g.lineTo(w / 2 + 8, 42);
    g.closePath();
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.fill();
    g.fillStyle = "#1b1410";
    g.fillText(text, pad, 22);
    tex = new CanvasTexture(c);
    texCache.set(text, tex);
  }
  const m = sprite.material as SpriteMaterial;
  m.map = tex;
  m.needsUpdate = true;
  const aspect = (tex.image as HTMLCanvasElement).width / (tex.image as HTMLCanvasElement).height;
  const height = 1.1;
  sprite.scale.set(height * aspect, height, 1);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
