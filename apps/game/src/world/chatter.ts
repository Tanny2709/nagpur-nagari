// Street chatter (Phase 2 P5): short, friendly lines that pop up over people now and then, in the
// Marathi/Hindi you hear around Nagpur. Shown as little speech bubbles (Pedestrians.tsx); no voices
// are recorded or synthesised.
//
// TODO-VERIFY: these are common, friendly everyday phrases (greetings, small talk, Nagpur's orange
// and its food, gully cricket). They are deliberately gentle — nothing offensive, nothing aimed at
// any real person or group. Worth a check by a Nagpur speaker before release, and trimming any that
// read oddly out of context.

export interface Phrase {
  /** The line as shown. */
  text: string;
  /** A plain-English gloss, kept for the credits/notes (not shown in game). */
  gloss: string;
}

export const PHRASES: Phrase[] = [
  { text: "काय मग, कसं चाललंय?", gloss: "So, how's it going?" },
  { text: "चला, निघतो आता", gloss: "Alright, I'll head off now" },
  { text: "भो, काय भारी ना!", gloss: "Man, that's great!" },
  { text: "संत्रा घ्या, एकदम ताजा हाय", gloss: "Have an orange, it's really fresh" },
  { text: "तर्री पोहा खाल्ला का?", gloss: "Did you have tarri poha?" },
  { text: "चहा पिऊ या का?", gloss: "Shall we have some tea?" },
  { text: "आज लय गरमी हाय राव", gloss: "It's really hot today, man" },
  { text: "कुठं निघाले एवढ्या घाईत?", gloss: "Where off to in such a hurry?" },
  { text: "अरे व्वा, मस्त!", gloss: "Oh wow, lovely!" },
  { text: "क्रिकेट खेळायला येतो का?", gloss: "Coming to play cricket?" },
  { text: "जरा सांभाळून, भाऊ", gloss: "Watch out a bit, brother" },
  { text: "राम राम मंडळी", gloss: "Greetings, everyone" },
  { text: "क्या भाऊ, मजेत?", gloss: "How's it, friend — all good?" },
  { text: "बस, चाललंय आपलं", gloss: "Eh, getting by" },
  { text: "संत्रानगरीची शान हाय ही", gloss: "This is the pride of the orange city" },
  { text: "सावकाश जा रे", gloss: "Go slowly, take care" },
];

/** How often, on average, a new line starts (seconds). Fewer at night. */
export function chatterGap(hour: number): number {
  const night = hour < 6 || hour > 22;
  return night ? 7 : 2.5;
}

export const BUBBLE_SECONDS = 3.2;
/** Only people within this of the camera chatter. */
export const CHATTER_RANGE_M = 22;

import { CanvasTexture, Group, Sprite, SpriteMaterial } from "three";

interface Bubble {
  sprite: Sprite;
  walker: number;
  until: number;
}

/** A small pool of speech bubbles that hop between nearby people. Drawn with the device's own
 * fonts (so Devanagari renders); nothing is downloaded. */
export class Bubbles {
  readonly group = new Group();
  private readonly pool: Bubble[] = [];
  private nextAt = 0;
  private rng = () => Math.random();

  constructor(max = 4) {
    for (let i = 0; i < max; i++) {
      const sprite = new Sprite(new SpriteMaterial({ transparent: true, depthTest: true, depthWrite: false }));
      sprite.visible = false;
      sprite.center.set(0.5, 0);
      this.group.add(sprite);
      this.pool.push({ sprite, walker: -1, until: 0 });
    }
  }

  /**
   * @param candidates walker indices in range and worth talking (moving, near the camera)
   * @param posOf head position of a walker, or undefined if it's gone
   */
  update(nowS: number, hour: number, candidates: number[], posOf: (walker: number) => { x: number; y: number; z: number } | undefined) {
    for (const b of this.pool) {
      if (b.walker < 0) continue;
      const p = nowS < b.until && posOf(b.walker);
      if (!p) {
        b.walker = -1;
        b.sprite.visible = false;
        continue;
      }
      b.sprite.position.set(p.x, p.y + 2.15, p.z);
    }
    if (nowS < this.nextAt) return;
    this.nextAt = nowS + chatterGap(hour) * (0.5 + this.rng());
    const free = this.pool.find((b) => b.walker < 0);
    if (!free || !candidates.length) return;
    const walker = candidates[Math.floor(this.rng() * candidates.length)];
    if (this.pool.some((b) => b.walker === walker)) return;
    setBubbleText(free.sprite, PHRASES[Math.floor(this.rng() * PHRASES.length)].text);
    free.walker = walker;
    free.until = nowS + BUBBLE_SECONDS;
    free.sprite.visible = true;
  }

  dispose() {
    for (const b of this.pool) {
      (b.sprite.material as SpriteMaterial).map?.dispose();
      b.sprite.material.dispose();
    }
  }
}

const texCache = new Map<string, CanvasTexture>();

function setBubbleText(sprite: Sprite, text: string) {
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
    // Rounded speech bubble with a little tail at the bottom.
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
  // Keep the text legible: scale the sprite to the canvas aspect at ~2.4 m tall... a readable size.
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
