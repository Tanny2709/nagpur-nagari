// Local progress and settings. No accounts, no server: everything lives in the browser.
// IndexedDB first, localStorage if IndexedDB is unavailable (private mode, old WebViews),
// memory as a last resort so the game still runs.

import { deviceInfo, pickQuality } from "./autoQuality";

export type Quality = "low" | "medium" | "high";

export const SAVE_VERSION = 1;
/** Pocket money for a new game: enough for a chai and a samosa before earning any. */
export const STARTING_COINS = 50;

export interface SaveGame {
  version: typeof SAVE_VERSION;
  createdAt: number;
  updatedAt: number;
  coins: number;
  unlocks: string[];
  completedChallenges: string[];
  /** Best scores and times, and counts (M8): e.g. "cricket" runs, "race:sitabuldi" seconds. */
  stats?: Record<string, number>;
  /** What's worn and ridden, from the unlocks: shirt colour, the scooter's paint. */
  equipped?: Record<string, string>;
}

export interface Settings {
  quality: Quality;
  /** The preset is picked for the device and stepped down if it struggles (autoQuality.ts). */
  auto: boolean;
  /** Street sounds (horns so far). */
  sound: boolean;
}

export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

const PREFIX = "nagari:";
const GAME_KEY = "save";
const SETTINGS_KEY = "settings";

export function newGame(now = Date.now()): SaveGame {
  return { version: SAVE_VERSION, createdAt: now, updatedAt: now, coins: STARTING_COINS, unlocks: [], completedChallenges: [], stats: {}, equipped: {} };
}

export function defaultSettings(): Settings {
  return { quality: pickQuality(deviceInfo()), sound: true, auto: true };
}

/** Accepts only well-formed saves of a version we understand; anything else counts as no save. */
export function parseSave(raw: unknown): SaveGame | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<SaveGame>;
  if (s.version !== SAVE_VERSION) return null; // add migrations here when SAVE_VERSION changes
  if (typeof s.createdAt !== "number" || typeof s.updatedAt !== "number" || typeof s.coins !== "number") return null;
  if (!Array.isArray(s.unlocks) || !Array.isArray(s.completedChallenges)) return null;
  return {
    version: SAVE_VERSION,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    coins: Math.max(0, Math.floor(s.coins)),
    unlocks: s.unlocks.filter((u): u is string => typeof u === "string"),
    completedChallenges: s.completedChallenges.filter((c): c is string => typeof c === "string"),
    stats: record(s.stats, (v): v is number => typeof v === "number" && Number.isFinite(v)),
    equipped: record(s.equipped, (v): v is string => typeof v === "string"),
  };
}

/** A plain object's entries that pass `ok` (older saves have none: an empty record). */
function record<T>(raw: unknown, ok: (v: unknown) => v is T): Record<string, T> {
  const out: Record<string, T> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) for (const [k, v] of Object.entries(raw)) if (ok(v)) out[k] = v;
  return out;
}

export function parseSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!raw || typeof raw !== "object") return d;
  const { quality: q, sound, auto } = raw as Partial<Settings>;
  const quality = q === "low" || q === "medium" || q === "high" ? q : undefined;
  return {
    quality: quality ?? d.quality,
    sound: typeof sound === "boolean" ? sound : d.sound,
    // Saved before M8 with a preset in it: that was a choice, keep it.
    auto: typeof auto === "boolean" ? auto : !quality,
  };
}

export function createSaveStore(kv: KV) {
  return {
    async loadGame() {
      return parseSave(await kv.get(GAME_KEY));
    },
    async saveGame(game: SaveGame) {
      await kv.set(GAME_KEY, { ...game, updatedAt: Date.now() });
    },
    async deleteGame() {
      await kv.del(GAME_KEY);
    },
    async loadSettings() {
      return parseSettings(await kv.get(SETTINGS_KEY));
    },
    async saveSettings(settings: Settings) {
      await kv.set(SETTINGS_KEY, settings);
    },
  };
}

export type SaveStore = ReturnType<typeof createSaveStore>;

// ---------------------------------------------------------------------------
// Backends
// ---------------------------------------------------------------------------

export function memoryKV(): KV {
  const m = new Map<string, unknown>();
  return {
    get: async (k) => structuredClone(m.get(k)),
    set: async (k, v) => void m.set(k, structuredClone(v)),
    del: async (k) => void m.delete(k),
  };
}

export function localStorageKV(storage: Storage): KV {
  return {
    async get(k) {
      const v = storage.getItem(PREFIX + k);
      if (v === null) return undefined;
      try {
        return JSON.parse(v);
      } catch {
        return undefined;
      }
    },
    set: async (k, v) => storage.setItem(PREFIX + k, JSON.stringify(v)),
    del: async (k) => storage.removeItem(PREFIX + k),
  };
}

function req<T>(r: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function indexedDbKV(factory: IDBFactory, dbName = "nagari"): Promise<KV> {
  const open = factory.open(dbName, 1);
  open.onupgradeneeded = () => open.result.createObjectStore("kv");
  const db = await req(open);
  const store = (mode: IDBTransactionMode) => db.transaction("kv", mode).objectStore("kv");
  return {
    get: (k) => req(store("readonly").get(k)),
    set: async (k, v) => void (await req(store("readwrite").put(v, k))),
    del: async (k) => void (await req(store("readwrite").delete(k))),
  };
}

/** Picks the best storage the browser allows. */
export async function openSaveStore(): Promise<SaveStore> {
  try {
    if (typeof indexedDB !== "undefined") return createSaveStore(await indexedDbKV(indexedDB));
  } catch {
    // fall through: IndexedDB blocked (some private modes)
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PREFIX + "probe", "1");
      localStorage.removeItem(PREFIX + "probe");
      return createSaveStore(localStorageKV(localStorage));
    }
  } catch {
    // fall through: storage disabled
  }
  return createSaveStore(memoryKV());
}
