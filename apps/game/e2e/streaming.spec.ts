import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";

type Player = { x: number; z: number; grounded: boolean };
const player = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { nagariPlayer: Player }).nagariPlayer);
const tiles = async (page: import("@playwright/test").Page) => Number(await page.getByTestId("dbg-tiles").textContent());

// Phase 1 isn't committed (README: build it with citygen); the small M1 city has no Futala.
const PHASE1 = existsSync(new URL("../public/city/phase1/manifest.json", import.meta.url));

test("the city streams in round the player: go to Futala, and Zero Mile's tiles make way", async ({ page }) => {
  test.skip(!PHASE1, "needs the Phase 1 city: pnpm --filter @nagari/citygen citygen --area phase1");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?debug&traffic=0&people=0");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
  // Only the tiles round Zero Mile, not all of Phase 1's.
  await expect.poll(() => tiles(page), { timeout: 60_000 }).toBeGreaterThan(10);
  const atStart = await tiles(page);
  const total = Number((await page.getByTestId("debug-panel").textContent())?.match(/\/ (\d+)/)?.[1]);
  expect(atStart).toBeLessThan(total / 4);

  // Futala Square, 4 km west.
  const futala = { x: -4141, z: 75 };
  await page.evaluate(({ x, z }) => (window as unknown as { nagariTeleport: (x: number, z: number) => void }).nagariTeleport(x, z), futala);
  // Its tiles come in, the player stands on them, and the ones back at Zero Mile go.
  await expect.poll(async () => (await player(page)).grounded && Math.hypot((await player(page)).x - futala.x, (await player(page)).z - futala.z) < 5, { timeout: 120_000 }).toBe(true);
  await expect.poll(() => tiles(page), { timeout: 60_000 }).toBeLessThan(total / 4);
  expect(errors).toEqual([]);
});
