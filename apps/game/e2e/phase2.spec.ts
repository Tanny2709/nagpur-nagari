import { expect, test, type Page } from "@playwright/test";

async function start(page: Page, query = "") {
  await page.goto(`/?debug&area=m1&traffic=0&people=0&weather=clear&time=11${query}`);
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
}

const teleport = (page: Page, x: number, z: number) => page.evaluate(([x, z]) => (window as never as { nagariTeleport: (x: number, z: number) => void }).nagariTeleport(x, z), [x, z]);

test("walk into a food place and buy a meal with coins", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await start(page);
  // The nearest food shop to spawn, from shops.json.
  const shops = await page.evaluate(async () => {
    const d = (await (await fetch("/city/m1/shops.json")).json()) as { shops: number[] };
    const out: { x: number; z: number }[] = [];
    for (let k = 0; k < d.shops.length; k += 4) if ([3, 4, 5].includes(d.shops[k + 2])) out.push({ x: d.shops[k], z: d.shops[k + 1] });
    return out.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 8);
  });
  let opened = false;
  for (const s of shops) {
    await teleport(page, s.x + 2, s.z);
    try {
      await expect(page.getByTestId("activity-prompt")).toContainText(/eat at|shop at/, { timeout: 6000 });
      opened = true;
      break;
    } catch {
      /* try the next */
    }
  }
  expect(opened).toBe(true);
  await page.keyboard.press("KeyE");
  await expect(page.getByTestId("shop")).toBeVisible();
  const before = Number((await page.getByTestId("coins").textContent())!.replace(/\D/g, ""));
  await page.getByTestId("shop").locator("button.stall-row:not(:disabled)").first().click();
  await expect.poll(async () => Number((await page.getByTestId("coins").textContent())!.replace(/\D/g, ""))).toBeLessThan(before);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("shop")).toBeHidden();
  expect(errors).toEqual([]);
});

test("buy a Metro ticket and fast-travel to another station", async ({ page }) => {
  await start(page);
  const stations = await page.evaluate(async () => {
    const m = (await (await fetch("/city/m1/metro.json")).json()) as { stations: { name: string; x: number; z: number }[] };
    const by = new Map<string, { name: string; x: number; z: number }>();
    for (const s of m.stations) if (!by.has(s.name)) by.set(s.name, s);
    return [...by.values()];
  });
  expect(stations.length).toBeGreaterThanOrEqual(2);
  // Start from the most central station (interior, away from the map edge).
  const origin = [...stations].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
  await teleport(page, origin.x, origin.z - 8);
  await expect(page.getByTestId("activity-prompt")).toContainText("Metro", { timeout: 15_000 });
  await page.keyboard.press("KeyE");
  await expect(page.getByTestId("metro")).toBeVisible();
  await page.getByTestId("metro").locator("button.phone-row").first().click();
  await page.getByTestId("metro-fast-btn").click();
  // The player ends up at a different station's position.
  await expect
    .poll(async () => page.evaluate(() => Math.round((window as never as { nagariPlayer: { x: number } }).nagariPlayer.x)))
    .not.toBe(Math.round(origin.x));
});

test("shove someone (wanted stars) and the heat shows", async ({ page }) => {
  await page.goto("/?debug&area=m1&traffic=0&people=150&weather=clear&time=11");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as never as { nagariWalkers?: () => { near: number } }).nagariWalkers?.()?.near ?? 0), { timeout: 20_000 }).toBeGreaterThan(0);
  let gotStar = false;
  for (let i = 0; i < 12 && !gotStar; i++) {
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(400);
    gotStar = await page.getByTestId("wanted").isVisible().catch(() => false);
    if (!gotStar) {
      await page.mouse.move(550, 340);
      await page.mouse.down();
      await page.mouse.move(650, 340, { steps: 4 });
      await page.mouse.up();
    }
  }
  expect(gotStar).toBe(true);
});
