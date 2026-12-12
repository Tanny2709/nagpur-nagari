import { describe, expect, it } from "vitest";
import { createSaveStore, localStorageKV, memoryKV, newGame, parseSave, parseSettings, SAVE_VERSION } from "./save";

class FakeStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

describe.each([
  ["memory", () => memoryKV()],
  ["localStorage", () => localStorageKV(new FakeStorage())],
])("save store on %s", (_name, makeKV) => {
  it("has no save on first run, so the title screen shows Start", async () => {
    const saves = createSaveStore(makeKV());
    expect(await saves.loadGame()).toBeNull();
  });

  it("round-trips a save, so Continue restores progress", async () => {
    const saves = createSaveStore(makeKV());
    const game = { ...newGame(1000), coins: 42, unlocks: ["helmet-orange"] };
    await saves.saveGame(game);
    const loaded = await saves.loadGame();
    expect(loaded?.coins).toBe(42);
    expect(loaded?.unlocks).toEqual(["helmet-orange"]);
    expect(loaded?.createdAt).toBe(1000);
    expect(loaded!.updatedAt).toBeGreaterThanOrEqual(1000);
  });

  it("New game erases progress but keeps settings", async () => {
    const saves = createSaveStore(makeKV());
    await saves.saveGame({ ...newGame(), coins: 99 });
    await saves.saveSettings({ quality: "low", sound: false, auto: false });
    await saves.deleteGame();
    expect(await saves.loadGame()).toBeNull();
    expect((await saves.loadSettings()).quality).toBe("low");
    expect((await saves.loadSettings()).sound).toBe(false);
  });
});

describe("parseSave", () => {
  it("rejects saves from an unknown version or with broken fields", () => {
    expect(parseSave({ ...newGame(), version: SAVE_VERSION + 1 })).toBeNull();
    expect(parseSave({ ...newGame(), coins: "lots" })).toBeNull();
    expect(parseSave("garbage")).toBeNull();
    expect(parseSave(null)).toBeNull();
  });

  it("cleans up bad values inside an otherwise valid save", () => {
    const s = parseSave({ ...newGame(), coins: -5.7, unlocks: ["a", 3, null] });
    expect(s?.coins).toBe(0);
    expect(s?.unlocks).toEqual(["a"]);
  });
});

describe("parseSettings", () => {
  it("falls back to a valid quality", () => {
    expect(["low", "medium", "high"]).toContain(parseSettings({ quality: "potato" }).quality);
    expect(parseSettings({ quality: "medium" }).quality).toBe("medium");
    expect(parseSettings({ quality: "high" }).quality).toBe("high");
    expect(parseSettings({ quality: "high" }).sound).toBe(true); // settings saved before M3
  });
});

describe("localStorage backend", () => {
  it("treats corrupt JSON as no save instead of crashing", async () => {
    const storage = new FakeStorage();
    storage.setItem("nagari:save", "{not json");
    expect(await createSaveStore(localStorageKV(storage)).loadGame()).toBeNull();
  });
});
