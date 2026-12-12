import { expect, test } from "@playwright/test";

test("title screen → Start → ride the scooter for 30 s → Continue", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("/");

  // Fresh browser: no save, so Start (not Continue) and the OSM credit.
  await expect(page.getByRole("heading", { name: /Nagpur/ })).toBeVisible();
  await expect(page.getByText("Map data © OpenStreetMap contributors")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await page.getByRole("button", { name: "Start" }).click();

  // In game: canvas renders and the frame counter starts reporting.
  await expect(page.locator(".game canvas")).toBeVisible({ timeout: 30_000 });
  // Software rendering (SwiftShader) compiles shaders and builds colliders slowly: allow a minute.
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);

  // The scooter is parked within reach of the spawn point.
  await expect(page.getByTestId("ride-prompt")).toContainText("ride", { timeout: 30_000 });
  await page.keyboard.press("KeyE");
  // The key is handled on the next frame, which software rendering can take seconds to draw.
  await expect(page.getByTestId("ride-prompt")).toContainText("get off", { timeout: 30_000 });

  // Ride for 30 seconds, steering a little so we don't only test a straight line.
  await page.keyboard.down("KeyW");
  for (let s = 0; s < 30; s++) {
    const steer = s % 6 === 2 ? "KeyA" : s % 6 === 4 ? "KeyD" : null;
    if (steer) await page.keyboard.down(steer);
    await page.waitForTimeout(1000);
    if (steer) await page.keyboard.up(steer);
  }
  await page.keyboard.up("KeyW");
  await expect(page.getByTestId("ride-prompt")).toContainText("get off"); // still riding, didn't crash out

  // Back to the title: the save now exists, so Continue and New game appear.
  await page.getByRole("button", { name: "Menu" }).click();
  // Software rendering can take over a second a frame, so the click may wait for the frame to end.
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "New game" })).toBeVisible();

  // Continue survives a reload (saved in IndexedDB, not just memory).
  await page.reload();
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();

  expect(errors).toEqual([]);
});
