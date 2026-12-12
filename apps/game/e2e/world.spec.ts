import { expect, test } from "@playwright/test";

test("map pauses the world and sets a route; phone gives directions, radio and weather", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?debug&traffic=20&people=20&weather=rain&time=19");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId("minimap")).toBeVisible({ timeout: 30_000 });

  // M opens the map, and the clock stops while it's open.
  await page.keyboard.press("KeyM");
  await expect(page.getByTestId("pause-map")).toBeVisible();
  const clock = await page.getByTestId("clock").textContent();
  await page.waitForTimeout(2500); // 2.5 game minutes if it were running
  expect(await page.getByTestId("clock").textContent()).toBe(clock);

  // Tap a street a little way off (the map opens centred on the player): a route.
  const box = (await page.getByTestId("pause-map").boundingBox())!;
  await page.mouse.click(box.width / 2 + 60, box.height / 2 + 40);
  await expect(page.locator(".pause-map-bar .hint")).toContainText(/To /, { timeout: 5000 });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pause-map")).toBeHidden();
  await expect(page.getByTestId("gps")).toContainText(/to /, { timeout: 10_000 });

  // The phone: directions to the nearest place, a radio station, the weather.
  await page.keyboard.press("KeyP");
  await page.getByTestId("app-directions").click();
  const first = page.locator(".phone-row:not(.clear)").first();
  const name = (await first.locator("strong").textContent())!;
  await first.click();
  await expect(page.getByTestId("phone")).toBeHidden();
  await expect(page.getByTestId("gps")).toContainText(name, { timeout: 10_000 });

  await page.getByTestId("phone-btn").click();
  await page.getByTestId("app-radio").click();
  await page.getByTestId("station-0").click();
  await expect(page.getByTestId("radio")).toContainText("Nagari FM");
  await page.getByRole("button", { name: "‹ Back" }).click();
  await page.getByTestId("app-weather").click();
  await expect(page.getByTestId("phone")).toContainText("Rain");
  await page.keyboard.press("Escape");

  expect(errors).toEqual([]);
  await page.screenshot({ path: "test-results/world.png" });
});
