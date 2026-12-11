import { expect, test } from "@playwright/test";
import { BUDGETS } from "../src/debug";

// Plan R6: CI renders in software, so frame time means nothing here. Draw calls, triangles and
// GPU objects are exact, so CI fails on those. Frame time is measured on real phones.
test("the city with 100 vehicles stays inside the Medium budgets", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // At night: street-light pools and lit heads are extra draw calls.
  await page.goto("/?debug&traffic=100&time=21");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("debug-panel")).toBeVisible({ timeout: 30_000 });

  const num = async (id: string) => Number((await page.getByTestId(id).textContent())?.replace(/,/g, "") || 0);
  // Wait until every tile is in and a frame with traffic has been measured.
  await expect.poll(() => num("dbg-calls"), { timeout: 60_000 }).toBeGreaterThan(20);
  await page.waitForTimeout(2500);

  const stats = { calls: await num("dbg-calls"), triangles: await num("dbg-triangles"), geometries: await num("dbg-geometries"), textures: await num("dbg-textures") };
  console.log("render stats:", JSON.stringify(stats), "budgets:", JSON.stringify(BUDGETS));
  expect(stats.calls).toBeLessThanOrEqual(BUDGETS.drawCalls);
  expect(stats.triangles).toBeLessThanOrEqual(BUDGETS.triangles);
  expect(stats.geometries).toBeLessThanOrEqual(BUDGETS.geometries);
  expect(stats.textures).toBeLessThanOrEqual(BUDGETS.textures);
  expect(errors).toEqual([]);

  await page.screenshot({ path: "test-results/budget.png" });
});
