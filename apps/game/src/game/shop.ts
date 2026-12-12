// What coins buy (the phone's Shop): shirts for the player and paint for their own scooter. Some
// can't be bought, only earned: they come free with an achievement. Brands are invented.

export interface Item {
  id: string;
  slot: "shirt" | "paint";
  name: string;
  /** Colour (hex). */
  value: string;
  price: number;
  /** Earned, not bought: the unlock that gives it. */
  needs?: string;
  needsLabel?: string;
}

export const SHOP_NAME = "Santra Bazaar";

export const ITEMS: Item[] = [
  { id: "shirt-orange", slot: "shirt", name: "Orange shirt (yours)", value: "#ff8c1a", price: 0 },
  { id: "shirt-white", slot: "shirt", name: "Crisp white shirt", value: "#f2f2ee", price: 40 },
  { id: "shirt-sky", slot: "shirt", name: "Sky blue shirt", value: "#7ab8e8", price: 40 },
  { id: "shirt-maroon", slot: "shirt", name: "Maroon shirt", value: "#8f2b3b", price: 60 },
  { id: "shirt-green", slot: "shirt", name: "Leaf green shirt", value: "#3e8f4f", price: 60 },
  { id: "shirt-jersey", slot: "shirt", name: "Gully cricket jersey", value: "#1d4fb8", price: 0, needs: "gully-legend", needsLabel: "Score 30 runs in an innings" },
  { id: "shirt-patang", slot: "shirt", name: "Patang pink", value: "#e0368a", price: 0, needs: "patang-ustad", needsLabel: "Cut 3 kites in a round" },
  { id: "shirt-foodie", slot: "shirt", name: "Turmeric yellow", value: "#f2b21b", price: 0, needs: "foodie", needsLabel: "Taste everything on the street" },
  { id: "shirt-explorer", slot: "shirt", name: "Explorer's khaki", value: "#b49a62", price: 0, needs: "all-challenges", needsLabel: "Finish all five challenges" },
  { id: "paint-red", slot: "paint", name: "Scooter: red (yours)", value: "#d9381e", price: 0 },
  { id: "paint-blue", slot: "paint", name: "Scooter: royal blue", value: "#1e5aa8", price: 80 },
  { id: "paint-white", slot: "paint", name: "Scooter: pearl white", value: "#eeeeea", price: 100 },
  { id: "paint-black", slot: "paint", name: "Scooter: matt black", value: "#232427", price: 120 },
  { id: "paint-mint", slot: "paint", name: "Scooter: mint", value: "#8fd6bd", price: 150 },
  { id: "paint-gold", slot: "paint", name: "Scooter: racing gold", value: "#c9a227", price: 0, needs: "trial-par", needsLabel: "Beat par in a time trial" },
];

/** Whether an item is the player's (bought, earned, or one of the starting two). */
export const owns = (item: Item, unlocks: string[]) => (item.needs ? unlocks.includes(item.needs) : item.price === 0 || unlocks.includes(item.id));
