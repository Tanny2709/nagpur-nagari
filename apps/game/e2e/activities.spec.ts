import { expect, test, type Page } from "@playwright/test";

async function start(page: Page, query = "") {
  await page.goto(`/?debug&traffic=0&people=0&weather=clear&time=11${query}`);
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
}

/** Walks (teleports) to spots of a kind until one offers to start: they're checked for room as you near them. */
async function goToSpot(page: Page, kind: "cricket" | "kite") {
  await expect.poll(() => page.evaluate(() => (window as never as { nagariSpots?: unknown[] }).nagariSpots?.length ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
  const spots = await page.evaluate(
    (k) =>
      (window as never as { nagariSpots: { kind: string; x: number; z: number }[] }).nagariSpots
        .filter((s) => s.kind === k)
        .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
        .slice(0, 8),
    kind,
  );
  for (const s of spots) {
    await page.evaluate(([x, z]) => (window as never as { nagariTeleport: (x: number, z: number) => void }).nagariTeleport(x, z), [s.x + 1.5, s.z]);
    try {
      await expect(page.getByTestId("activity-prompt")).toContainText(kind === "cricket" ? "cricket" : "kite", { timeout: 8000 });
      return;
    } catch {
      // Something in the way there: the next one.
    }
  }
  throw new Error(`no ${kind} spot within reach`);
}

test("buy chai with your pocket money, then play gully cricket and fly a kite", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await start(page);
  await expect(page.getByTestId("coins")).toContainText("50");

  // The chai tapri by the Zero Mile Stone.
  await page.evaluate(() => (window as never as { nagariTeleport: (x: number, z: number) => void }).nagariTeleport(1.6, 28.8));
  await expect(page.getByTestId("activity-prompt")).toContainText("buy food", { timeout: 15_000 });
  await page.keyboard.press("KeyE");
  await expect(page.getByTestId("stall")).toBeVisible();
  await page.getByTestId("buy-chai").click();
  await expect(page.getByTestId("coins")).toContainText("45");
  await expect(page.getByTestId("toast").first()).toContainText("Cutting chai");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stall")).toBeHidden();

  await goToSpot(page, "cricket");
  await page.keyboard.press("KeyE");
  await expect(page.getByTestId("minigame")).toContainText("Gully cricket");
  await expect(page.getByTestId("minigame-line-0")).toContainText("ball 1 of 12");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("minigame")).toBeHidden();

  await goToSpot(page, "kite");
  await page.keyboard.press("KeyE");
  await expect(page.getByTestId("minigame")).toContainText("Kite flying");
  await page.keyboard.down("Space");
  await page.waitForTimeout(1500);
  await page.keyboard.up("Space");
  await expect(page.getByTestId("minigame-line-1")).toContainText(/Line out|Pech/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("minigame")).toBeHidden();
  expect(errors).toEqual([]);
});

test("challenges start from the phone, coins buy a shirt, and the diary keeps score", async ({ page }) => {
  await start(page);
  await expect(page.getByTestId("minimap")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("KeyP");
  await page.getByTestId("app-challenges").click();
  await page.getByTestId("challenge-trial").click();
  await expect(page.getByTestId("phone")).toBeHidden();
  await expect(page.getByTestId("challenge")).toContainText("Time trial");
  await expect(page.getByTestId("challenge")).toContainText("par");
  await expect(page.getByTestId("gps")).toContainText(/to /, { timeout: 10_000 });

  await page.keyboard.press("KeyP");
  await page.getByTestId("app-challenges").click();
  await page.getByTestId("stop-challenge").click();
  await expect(page.getByTestId("challenge")).toBeHidden();
  await page.getByTestId("challenge-sights").click();
  await expect(page.getByTestId("challenge-goal")).toContainText("Zero Mile");
  // A photo by the stone ticks it off.
  await page.keyboard.press("KeyP");
  const download = page.waitForEvent("download");
  await page.getByTestId("app-camera").click();
  await download;
  await expect(page.getByTestId("challenge-goal")).not.toContainText("Zero Mile,");

  await page.getByRole("button", { name: "Close" }).click();
  await page.getByTestId("phone-btn").click();
  await page.getByTestId("app-shop").click();
  await page.getByTestId("item-shirt-white").click();
  await expect(page.getByTestId("coins")).toContainText("10");
  await expect(page.getByTestId("item-shirt-white")).toContainText("Wearing it");
  await expect(page.getByTestId("item-shirt-jersey")).toBeDisabled();
  await page.getByRole("button", { name: "‹ Back" }).click();
  await page.getByTestId("app-diary").click();
  await expect(page.getByTestId("diary")).toContainText("Tarri poha");

  // Saved: back to the title and Continue keeps the coins and the shirt.
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("coins")).toContainText("10");
});

test("Settings offers Auto quality, picked for the device", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("quality")).toHaveValue("auto");
  await expect(page.getByTestId("quality").locator("option").first()).toContainText("Auto (for this device: Low)"); // SwiftShader
  await page.getByTestId("quality").selectOption("high");
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("quality")).toHaveValue("high");
});

// The full benchmark takes a couple of minutes and means nothing on software WebGL: run it with
// NAGARI_BENCH=1 on a real GPU (or open /?bench in a browser, docs/perf-report.md).
test("the benchmark visits its stops and reports", async ({ page }) => {
  test.skip(!process.env.NAGARI_BENCH, "set NAGARI_BENCH=1 to run the benchmark");
  test.setTimeout(400_000);
  await page.goto("/?bench");
  await expect(page.getByTestId("bench-report")).toBeVisible({ timeout: 380_000 });
  const r = await page.evaluate(() => (window as never as { nagariBench: { stops: unknown[]; overall: { avgFps: number } } }).nagariBench);
  expect(r.stops.length).toBeGreaterThanOrEqual(5);
  expect(r.overall.avgFps).toBeGreaterThan(0);
});
