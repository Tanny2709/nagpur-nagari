// Named shops from citygen (shops.json: [x, z, cat, variant] per shop). Food places (restaurant,
// tea stall, sweet shop) and stores you can walk into and buy from. Names are invented in-game
// from the category and variant (signs.ts), the same ones on the shop boards.
//
// This is the game side of Phase 2 P4. The list can be hundreds of shops, so we keep them in a
// coarse grid for a quick nearest-within-reach lookup.

import { SHOP_CATEGORIES, SHOP_NAMES_BY_CATEGORY } from "../world/signs";
import { cityFile } from "../world/cityData";
import { FOODS } from "./activities";
import { ITEMS } from "./shop";

export interface Shop {
  x: number;
  z: number;
  cat: number;
  name: string;
  /** A place to eat (restaurant / tea stall / sweet shop). */
  food: boolean;
}

/** What a shop sells: a list of things to buy. Food grants energy and joins the diary; a wearable
 * is unlocked and put on (reusing the M8 wardrobe). */
export type Buyable = { kind: "food"; food: string } | { kind: "wear"; item: string };

const CAT = (c: string) => (SHOP_CATEGORIES as readonly string[]).indexOf(c);
const FOOD_CATS = new Set([CAT("restaurant"), CAT("tea-snacks"), CAT("sweets-bakery")]);

/** The menu for a shop category. Food shops sell food; clothing/auto sell from the wardrobe; the
 * rest are a general store with a snack and water. */
export function shopMenu(cat: number): Buyable[] {
  const name = SHOP_CATEGORIES[cat];
  switch (name) {
    case "restaurant":
      return [food("thali"), food("poha"), food("samosa")];
    case "tea-snacks":
      return [food("chai"), food("poha"), food("panipuri")];
    case "sweets-bakery":
      return [food("sweets"), food("samosa")];
    case "clothing":
      return ITEMS.filter((i) => i.slot === "shirt" && i.price > 0).map((i) => ({ kind: "wear" as const, item: i.id }));
    case "auto":
      return ITEMS.filter((i) => i.slot === "paint" && i.price > 0).map((i) => ({ kind: "wear" as const, item: i.id }));
    default:
      // A general store: something to eat and drink.
      return [food("samosa"), food("banana"), food("chai")];
  }
}

const food = (id: string): Buyable => ({ kind: "food", food: id });

/** The name on the board for a shop (invented, from signs.ts). */
export function shopName(cat: number, variant: number): string {
  const names = SHOP_NAMES_BY_CATEGORY[SHOP_CATEGORIES[cat]];
  return names[variant % names.length];
}

export interface ShopIndex {
  list: Shop[];
  grid: Map<string, number[]>;
}

const CELL = 50;
const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

const cache = new Map<string, Promise<ShopIndex>>();

export function loadShops(area: string): Promise<ShopIndex> {
  let p = cache.get(area);
  if (!p) {
    p = cityFile(area, "shops.json")
      .then((d) => buildIndex(d?.shops ?? []))
      .catch(() => buildIndex([]));
    cache.set(area, p);
  }
  return p;
}

export function buildIndex(flat: number[]): ShopIndex {
  const list: Shop[] = [];
  const grid = new Map<string, number[]>();
  for (let k = 0; k < flat.length; k += 4) {
    const cat = flat[k + 2];
    if (cat < 0 || cat >= SHOP_CATEGORIES.length) continue;
    const shop: Shop = { x: flat[k], z: flat[k + 1], cat, name: shopName(cat, flat[k + 3]), food: FOOD_CATS.has(cat) };
    const i = list.length;
    list.push(shop);
    const g = key(shop.x, shop.z);
    const cell = grid.get(g);
    if (cell) cell.push(i);
    else grid.set(g, [i]);
  }
  return { list, grid };
}

/** The nearest shop to (x, z) within `reach` m. */
export function nearestShop(idx: ShopIndex, x: number, z: number, reach: number): Shop | undefined {
  let best: Shop | undefined;
  let bestD = reach;
  const ci = Math.floor(x / CELL);
  const cj = Math.floor(z / CELL);
  for (let i = ci - 1; i <= ci + 1; i++)
    for (let j = cj - 1; j <= cj + 1; j++)
      for (const n of idx.grid.get(`${i},${j}`) ?? []) {
        const s = idx.list[n];
        const d = Math.hypot(s.x - x, s.z - z);
        if (d < bestD) [best, bestD] = [s, d];
      }
  return best;
}

/** Food places near (x, z), nearest first, within `within` m (for the phone's food guide). */
export function foodNear(idx: ShopIndex, x: number, z: number, within: number, max: number): Shop[] {
  return idx.list
    .filter((s) => s.food)
    .map((s) => ({ s, d: Math.hypot(s.x - x, s.z - z) }))
    .filter((e) => e.d <= within)
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map((e) => e.s);
}
