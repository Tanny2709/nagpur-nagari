// Shop sign boards for the facade shader: 64 invented shop names drawn once into a 1024 x 1024
// canvas (4 columns x 16 rows of 256 x 64 boards) with the device's own fonts, so there is no
// font file or image to license.
//
// Each row is one trade (SHOP_CATEGORIES, the same order as tools/citygen/src/shops.ts). Real
// shops (from Overture Maps Places and OSM) get a board from their trade's row, so a chemist's
// really is where Nagpur has one; other shopfronts get any board.
//
// The names are made up and generic: a trade plus an everyday name, with Nagpur flavour (santra,
// tarri poha, Saoji food). They are not real shops or brands; if one turns out to match a real
// business, rename it.

import { CanvasTexture, SRGBColorSpace } from "three";

export const SIGN_COLUMNS = 4;
export const SIGN_ROWS = 16;
const CELL_W = 256;
const CELL_H = 64;

/** Atlas rows. Keep in step with SHOP_CATEGORIES in tools/citygen/src/shops.ts. */
export const SHOP_CATEGORIES = [
  "general",
  "clothing",
  "electronics",
  "restaurant",
  "tea-snacks",
  "sweets-bakery",
  "medical",
  "jewellery-optical",
  "hardware",
  "bank",
  "hotel",
  "beauty",
  "books-print",
  "auto",
  "coaching",
  "services",
] as const;

/** SIGN_COLUMNS invented names per category, row by row. */
export const SHOP_NAMES_BY_CATEGORY: Record<(typeof SHOP_CATEGORIES)[number], string[]> = {
  general: ["गजानन किराणा", "Laxmi General Stores", "जय अंबे प्रोव्हिजन", "Mahalaxmi Kirana"],
  clothing: ["नवरंग कापड दुकान", "Royal Tailors", "विदर्भ साडी सेंटर", "Kesari Fashion Hub"],
  electronics: ["Orange City Mobiles", "साई इलेक्ट्रॉनिक्स", "Gajanan Electricals", "गणेश मोबाईल रिपेअर"],
  restaurant: ["सावजी भोजनालय", "Annapurna Tiffin", "वऱ्हाडी थाळी", "Hotel Santra Bhavan"],
  "tea-snacks": ["ओम चहा", "Santra Juice Centre", "तर्री पोहा कॉर्नर", "Morya Paan Bhandar"],
  "sweets-bakery": ["केसरी स्वीट्स", "Sunrise Bakery", "कृष्णा डेअरी", "Gokul Sweet Mart"],
  medical: ["माऊली मेडिकल", "Sanjeevani Medicals", "आरोग्य क्लिनिक", "City Care Chemist"],
  "jewellery-optical": ["Rangoli Bangles", "सुवर्ण अलंकार", "Sunrise Opticals", "श्री ज्वेलर्स"],
  hardware: ["शुभम हार्डवेअर", "Tirupati Steel Utensils", "विठ्ठल सॅनिटरी", "Rang Mahal Paints"],
  bank: ["Santra Nagari Sahakari Bank", "संत्रानगरी सहकारी बँक", "Orange City Credit Society", "सीताबर्डी पतसंस्था"],
  hotel: ["Hotel Vidarbha Residency", "हॉटेल संत्रा पॅलेस", "Shivneri Lodging", "हॉटेल नंदनवन"],
  beauty: ["Pinky Beauty Parlour", "स्टाईल हेअर सलून", "Glow Ladies Salon", "रूपाली ब्युटी पार्लर"],
  "books-print": ["Deccan Book Depot", "प्रगती झेरॉक्स", "Zing Photo Studio", "विद्या स्टेशनरी"],
  auto: ["Swaraj Auto Parts", "लकी सायकल मार्ट", "Speed Two Wheeler Garage", "गणेश ऑटो गॅरेज"],
  coaching: ["Ekalavya Coaching Classes", "प्रज्ञा क्लासेस", "Toppers Tuition Centre", "ज्ञानदीप अकॅडमी"],
  services: ["Shree Tours & Travels", "साई प्रॉपर्टी कन्सल्टंट", "Om Computer Services", "मंगल इव्हेंट्स"],
};

/** All names in atlas order: cell i is column i % 4 of row floor(i / 4). */
export const SHOP_NAMES: string[] = SHOP_CATEGORIES.flatMap((c) => SHOP_NAMES_BY_CATEGORY[c]);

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
