// Shopkeepers' and vendors' call-outs (Phase 2 P5b): as you come near a stall or shop they keep
// calling you over to buy, in Vidarbha Marathi. Voice only (no text box); the shop's name is on
// the E-prompt. Mapped from the stall kind and the shop category.
//
// TODO-VERIFY: a Nagpur/Vidarbha speaker should read these over.

import { SHOP_CATEGORIES } from "../world/signs";

export interface Phrase {
  text: string;
  gloss: string;
}

export const VENDOR_CALLS: Record<string, Phrase[]> = {
  chai: [
    { text: "चहा घ्या साहेब, एकदम कडक!", gloss: "Have some tea, sir — really strong!" },
    { text: "गरमागरम चहा, या या!", gloss: "Piping hot tea, come, come!" },
    { text: "कटिंग चहा तयार हाय भाऊ!", gloss: "Cutting chai's ready, brother!" },
  ],
  snacks: [
    { text: "तर्री पोहा तयार हाय, घ्या!", gloss: "Tarri poha's ready, have some!" },
    { text: "समोसा गरम हाय साहेब!", gloss: "Samosas are hot, sir!" },
    { text: "ताजे पोहे, लय भारी!", gloss: "Fresh poha, really good!" },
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

/** Vendor stall kinds (vendorModels.ts): 0 fruit cart, 1 chai & snacks, 2 pani puri, 3 veg. */
export function callKeyForStall(kind: number): string {
  switch (kind) {
    case 0:
      return "fruit";
    case 1:
      return Math.random() < 0.5 ? "chai" : "snacks";
    case 2:
      return "panipuri";
    case 3:
      return "veg";
    default:
      return "store";
  }
}

/** Shop category (signs.ts) -> a call-out key. */
export function callKeyForShop(cat: number): string {
  switch (SHOP_CATEGORIES[cat]) {
    case "restaurant":
      return "restaurant";
    case "tea-snacks":
      return Math.random() < 0.5 ? "chai" : "snacks";
    case "sweets-bakery":
      return "sweets";
    case "clothing":
      return "clothing";
    case "auto":
      return "auto";
    default:
      return "store";
  }
}

export function vendorCall(key: string): Phrase {
  const list = VENDOR_CALLS[key] ?? VENDOR_CALLS.store;
  return list[Math.floor(Math.random() * list.length)];
}
