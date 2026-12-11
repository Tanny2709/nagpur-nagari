// Shop sign boards for the facade shader: 32 invented shop names drawn once into a 1024 x 512
// canvas (4 columns x 8 rows of 256 x 64 boards) with the device's own fonts, so there is no
// font file or image to license.
//
// The names are made up and generic: a trade plus an everyday name, with Nagpur flavour (santra,
// tarri poha, Saoji food). They are not real shops or brands; if one turns out to match a real
// business, rename it.

import { CanvasTexture, SRGBColorSpace } from "three";

export const SIGN_COLUMNS = 4;
export const SIGN_ROWS = 8;
const CELL_W = 256;
const CELL_H = 64;

export const SHOP_NAMES: string[] = [
  "Santra Juice Centre",
  "संत्रा ज्यूस सेंटर",
  "Orange City Mobiles",
  "सावजी भोजनालय",
  "Gajanan Electricals",
  "तर्री पोहा कॉर्नर",
  "Royal Tailors",
  "गजानन किराणा",
  "Sunrise Opticals",
  "मोरया पान भंडार",
  "Lucky Cycle Mart",
  "केसरी स्वीट्स",
  "Deccan Book Depot",
  "नवरंग कापड दुकान",
  "Rangoli Bangles",
  "ओम चहा",
  "Zing Photo Studio",
  "अन्नपूर्णा टिफिन सेवा",
  "Tirupati Steel Utensils",
  "माऊली मेडिकल",
  "Swaraj Auto Parts",
  "प्रगती झेरॉक्स",
  "Pinky Beauty Parlour",
  "शुभम हार्डवेअर",
  "Ganesh Mobile Repairs",
  "विदर्भ साडी सेंटर",
  "New Kesari Sweets",
  "जय अंबे फ्रूट्स",
  "Annapurna Tiffin",
  "कृष्णा डेअरी",
  "Shubham Hardware",
  "लकी सायकल मार्ट",
];

/** Board colour and text colour pairs common on Indian shop signs. */
const BOARDS: [string, string][] = [
  ["#b3201a", "#fff6e0"],
  ["#f1c21b", "#7a1010"],
  ["#1f4f9e", "#ffffff"],
  ["#25803f", "#fffbe8"],
  ["#f4f1e8", "#b3201a"],
  ["#ec7d1c", "#ffffff"],
  ["#5a2a82", "#ffe680"],
  ["#111111", "#f1c21b"],
];

let atlas: CanvasTexture | undefined;

export function signAtlas(): CanvasTexture {
  if (atlas) return atlas;
  const canvas = document.createElement("canvas");
  canvas.width = CELL_W * SIGN_COLUMNS;
  canvas.height = CELL_H * SIGN_ROWS;
  const g = canvas.getContext("2d")!;
  SHOP_NAMES.forEach((name, i) => {
    const x = (i % SIGN_COLUMNS) * CELL_W;
    const y = Math.floor(i / SIGN_COLUMNS) * CELL_H;
    const [board, ink] = BOARDS[(i * 5 + Math.floor(i / SIGN_COLUMNS) * 3) % BOARDS.length];
    g.fillStyle = board;
    g.fillRect(x, y, CELL_W, CELL_H);
    // A contrasting strip along the bottom edge, as painted boards often have.
    g.fillStyle = ink;
    g.globalAlpha = 0.35;
    g.fillRect(x + 6, y + CELL_H - 9, CELL_W - 12, 3);
    g.globalAlpha = 1;
    let size = 34;
    const font = (s: number) => `700 ${s}px "Noto Sans Devanagari", "Kohinoor Devanagari", "Devanagari Sangam MN", system-ui, sans-serif`;
    g.font = font(size);
    while (size > 14 && g.measureText(name).width > CELL_W - 20) g.font = font(--size);
    g.fillStyle = ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name, x + CELL_W / 2, y + CELL_H / 2 - 2);
  });
  atlas = new CanvasTexture(canvas);
  atlas.colorSpace = SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}
