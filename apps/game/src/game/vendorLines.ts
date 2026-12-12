// Which call-out a stall or shop uses when you come near (Phase 2 P5b). Maps the vendor stall kind
// and the shop category to a key in VENDOR_CALLS, and picks a line.

import { VENDOR_CALLS, type Phrase } from "../world/chatter";
import { SHOP_CATEGORIES } from "../world/signs";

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
