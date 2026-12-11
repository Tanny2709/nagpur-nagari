import { expect, test } from "@playwright/test";

// A pretend gamepad (standard mapping): the test sets its sticks and buttons.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const pad = {
      id: "Test pad (STANDARD GAMEPAD)",
      index: 0,
      connected: true,
      mapping: "standard",
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { testPad: typeof pad }).testPad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
});

type Player = { x: number; z: number; anim: string };
const player = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { nagariPlayer: Player }).nagariPlayer);
const setPad = (page: import("@playwright/test").Page, axes: number[], pressed: number[] = []) =>
  page.evaluate(
    ([axes, pressed]) => {
      const pad = (window as unknown as { testPad: { axes: number[]; buttons: { pressed: boolean; value: number }[] } }).testPad;
      pad.axes = axes;
      pad.buttons.forEach((b, i) => ((b.pressed = pressed.includes(i)), (b.value = pressed.includes(i) ? 1 : 0)));
    },
    [axes, pressed] as const,
  );

test("a gamepad walks, runs, jumps and rides, and the body animates to match", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?debug&traffic=0&people=0");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId("ride-prompt")).toContainText("Y to ride", { timeout: 30_000 });

  // Y: on the scooter; the body sits.
  await setPad(page, [0, 0, 0, 0], [3]);
  await expect.poll(async () => (await player(page)).anim, { timeout: 30_000 }).toBe("ride");
  await setPad(page, [0, 0, 0, 0]);
  // RT: ride forward a little.
  const start = await player(page);
  await setPad(page, [0, 0, 0, 0], [7]);
  await expect.poll(async () => Math.hypot((await player(page)).x - start.x, (await player(page)).z - start.z), { timeout: 30_000 }).toBeGreaterThan(2);
  await setPad(page, [0, 0, 0, 0], [6]); // LT: brake
  await page.waitForTimeout(1500);
  // Y again: off.
  await setPad(page, [0, 0, 0, 0], [3]);
  await expect.poll(async () => (await player(page)).anim, { timeout: 30_000 }).toBe("locomotion");
  await setPad(page, [0, 0, 0, 0]);

  // Left stick forward with B held: running away from where we stood.
  const off = await player(page);
  await setPad(page, [0, -1, 0, 0], [1]);
  await expect.poll(async () => Math.hypot((await player(page)).x - off.x, (await player(page)).z - off.z), { timeout: 30_000 }).toBeGreaterThan(3);
  // A: jump; the body goes through jump or fall and back to its feet.
  await setPad(page, [0, 0, 0, 0], [0]);
  await expect.poll(async () => (await player(page)).anim, { timeout: 30_000 }).toMatch(/jump|fall/);
  await setPad(page, [0, 0, 0, 0]);
  await expect.poll(async () => (await player(page)).anim, { timeout: 30_000 }).toBe("locomotion");
  expect(errors).toEqual([]);
});
