import { expect, test } from "@playwright/test";

type Player = { x: number; z: number; anim: string; vehicle?: string; speed: number };
const player = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { nagariPlayer: Player }).nagariPlayer);

test("walk up to a parked car, drive it off, and leave it parked where you stop", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Beside a car citygen parks on a side street west of Zero Mile.
  await page.goto("/?debug&traffic=0&people=0&at=-46.05,3.04,0");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId("ride-prompt")).toContainText("drive the car", { timeout: 30_000 });

  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await player(page)).vehicle, { timeout: 30_000 }).toBe("car");
  await expect(page.getByTestId("ride-prompt")).toContainText("get out");
  await expect(page.getByTestId("speedo")).toContainText("km/h");

  const start = await player(page);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => Math.hypot((await player(page)).x - start.x, (await player(page)).z - start.z), { timeout: 30_000 }).toBeGreaterThan(4);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("KeyS");
  await expect.poll(async () => Math.abs((await player(page)).speed), { timeout: 30_000 }).toBeLessThan(1);
  await page.keyboard.up("KeyS");

  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await player(page)).vehicle, { timeout: 30_000 }).toBeUndefined();
  // Out beside it: the car is parked again, within reach.
  await expect(page.getByTestId("ride-prompt")).toContainText("drive the car", { timeout: 30_000 });
  expect(errors).toEqual([]);
});
