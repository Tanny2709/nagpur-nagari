// Real shop locations, from Overture Maps Places and OSM shop points, sorted into the sign
// categories the game draws (apps/game/src/world/signs.ts has 4 invented names per category,
// in this order). Only the position and the category are used: every sign name is invented.

import { hash01 } from "./buildings.ts";
import type { OverturePlace } from "./fetch-places.ts";
import type { OverpassResult } from "./fetch.ts";
import type { Projection, XY } from "./geo.ts";

/** Sign categories, in atlas row order. Keep in step with SHOP_CATEGORIES in the game's signs.ts. */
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
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];
/** Invented names per category in the game's sign atlas. */
export const SIGN_VARIANTS = 4;

/** A shop to put on a wall. cat -1 is a shop of unknown trade (any sign). */
export interface ShopPoint {
  at: XY;
  cat: number;
  variant: number;
  source: "overture" | "osm";
}

/** Overture places below this confidence are often stale or misplaced. */
export const PLACE_MIN_CONFIDENCE = 0.5;

// Substrings of Overture taxonomy terms, tried on the most specific term first.
const OVERTURE_RULES: [ShopCategory, string[]][] = [
  ["jewellery-optical", ["jewelry", "watch", "optic", "eyewear"]],
  ["medical", ["pharmacy", "drug", "chemist", "clinic", "dental", "diagnostic", "laboratory", "doctor", "medical", "surgical"]],
  ["sweets-bakery", ["bakery", "dessert", "sweet", "candy", "confection", "ice_cream", "dairy"]],
  ["tea-snacks", ["cafe", "coffee", "tea", "juice", "smoothie", "paan", "snack"]],
  ["restaurant", ["restaurant", "eatery", "fast_food", "food_court", "dhaba", "food_service", "food_delivery", "bar", "lounge", "pub"]],
  ["general", ["grocery", "supermarket", "convenience", "food_and_beverage_store", "general_store", "department_store", "warehouse_club", "sporting_goods"]],
  ["clothing", ["fashion", "apparel", "clothing", "shoe", "footwear", "textile", "fabric", "saree", "tailor", "bag"]],
  ["electronics", ["electronics", "mobile_phone", "computer", "appliance", "camera", "telecom"]],
  ["hardware", ["hardware", "home_and_garden", "paint", "building_supply", "plumbing", "sanitary", "furniture", "kitchen"]],
  ["bank", ["bank", "atm", "credit_union", "financial", "insurance"]],
  ["hotel", ["hotel", "lodging", "resort", "hostel", "guest_house", "motel"]],
  ["beauty", ["beauty", "salon", "barber", "hair", "spa", "cosmetic", "personal_care"]],
  ["books-print", ["book", "stationery", "print", "photo", "arts_crafts", "office_supplies", "copy", "music_and_video", "toy", "gift", "flower"]],
  ["auto", ["auto", "vehicle", "motorcycle", "car_", "tire", "bicycle"]],
  ["coaching", ["educational_service", "tutoring", "test_preparation", "specialty_school", "coaching", "language_school"]],
  ["services", ["travel_service", "travel_agent", "real_estate", "professional_service", "technical_service", "event", "media_service", "courier", "legal", "accountant"]],
];

// Institutions and big venues: real, but not a ground-floor shop with a painted board.
const NOT_A_SHOPFRONT = [
  "hospital",
  "college_university",
  "high_school",
  "primary_school",
  "elementary_school",
  "preschool",
  "place_of_worship",
  "religious_organization",
  "government",
  "police",
  "park",
  "public_plaza",
  "shopping_mall",
  "movie_theater",
  "historic",
  "library",
  "museum",
  "public_transit",
  "research_institute",
  "campus_building",
];

/** Sign category for an Overture place: an index, -1 for a shop of unknown trade, undefined for no shopfront. */
export function overtureCategory(p: Pick<OverturePlace, "hierarchy" | "category">): number | undefined {
  const terms = p.hierarchy.length ? p.hierarchy : p.category ? [p.category] : [];
  if (terms.some((t) => NOT_A_SHOPFRONT.some((n) => t.includes(n)))) return undefined;
  for (const term of [...terms].reverse())
    for (const [cat, keys] of OVERTURE_RULES) if (keys.some((k) => term.includes(k))) return SHOP_CATEGORIES.indexOf(cat);
  return terms[0] === "shopping" ? -1 : undefined;
}

const OSM_SHOP: Record<string, ShopCategory> = {
  clothes: "clothing", fashion: "clothing", boutique: "clothing", shoes: "clothing", bag: "clothing", fabric: "clothing", tailor: "clothing",
  mobile_phone: "electronics", electronics: "electronics", computer: "electronics", appliance: "electronics",
  tea: "tea-snacks", coffee: "tea-snacks", beverages: "tea-snacks",
  bakery: "sweets-bakery", confectionery: "sweets-bakery", pastry: "sweets-bakery", dairy: "sweets-bakery",
  chemist: "medical", medical_supply: "medical",
  jewelry: "jewellery-optical", optician: "jewellery-optical", watches: "jewellery-optical",
  hardware: "hardware", doityourself: "hardware", paint: "hardware", furniture: "hardware", houseware: "hardware", bathroom_furnishing: "hardware",
  beauty: "beauty", hairdresser: "beauty", cosmetics: "beauty",
  books: "books-print", stationery: "books-print", copyshop: "books-print", photo: "books-print", gift: "books-print", toys: "books-print", art: "books-print", music: "books-print",
  car: "auto", car_repair: "auto", car_parts: "auto", motorcycle: "auto", bicycle: "auto", tyres: "auto",
  travel_agency: "services",
  supermarket: "general", convenience: "general", general: "general", greengrocer: "general", variety_store: "general", department_store: "general", kiosk: "general",
};
const OSM_AMENITY: Record<string, ShopCategory> = {
  restaurant: "restaurant", fast_food: "restaurant", food_court: "restaurant", bar: "restaurant", pub: "restaurant",
  cafe: "tea-snacks", ice_cream: "sweets-bakery",
  pharmacy: "medical", clinic: "medical", doctors: "medical", dentist: "medical",
  bank: "bank", atm: "bank", bureau_de_change: "bank",
};

/** Sign category for OSM tags, as overtureCategory. */
export function osmCategory(t: Record<string, string>): number | undefined {
  const cat = (t.shop && OSM_SHOP[t.shop]) || (t.amenity && OSM_AMENITY[t.amenity]) || (t.tourism === "hotel" || t.tourism === "guest_house" ? "hotel" : undefined);
  if (cat) return SHOP_CATEGORIES.indexOf(cat);
  if (t.shop || t.craft) return -1;
  if (t.office) return SHOP_CATEGORIES.indexOf("services");
  return undefined;
}

/** Same trade this close to an OSM point: the Overture place is taken as the same shop. */
const DUPLICATE_M = 8;

/** Every shop in the raw data with a sign category, in local metres. */
export function collectShops(osm: OverpassResult, places: OverturePlace[] | undefined, proj: Projection): ShopPoint[] {
  const shops: ShopPoint[] = [];
  for (const e of osm.elements) {
    if (e.type !== "node" || !e.tags || e.lat === undefined || e.lon === undefined) continue;
    const cat = osmCategory(e.tags);
    if (cat === undefined) continue;
    shops.push({ at: proj.toLocal(e.lat, e.lon), cat, variant: Math.floor(hash01(e.id) * SIGN_VARIANTS), source: "osm" });
  }
  const fromOsm = shops.length;
  for (const p of places ?? []) {
    if (p.confidence < PLACE_MIN_CONFIDENCE) continue;
    const cat = overtureCategory(p);
    if (cat === undefined) continue;
    const at = proj.toLocal(p.lat, p.lon);
    if (shops.slice(0, fromOsm).some((s) => s.cat === cat && Math.hypot(s.at[0] - at[0], s.at[1] - at[1]) < DUPLICATE_M)) continue;
    shops.push({ at, cat, variant: Math.floor(hash01(idSeed(p.id)) * SIGN_VARIANTS), source: "overture" });
  }
  return shops;
}

/** A stable number from an Overture id (a GERS UUID). */
function idSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 1_000_003;
  return h;
}
