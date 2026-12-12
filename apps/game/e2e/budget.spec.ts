import { expect, test } from "@playwright/test";
import { BUDGETS } from "../src/debug";

// Plan R6: CI renders in software, so frame time means nothing here. Draw calls, triangles and
// GPU objects are exact, so CI fails on those. Frame time is measured on real phones.
test("the city at Medium, with 100 vehicles, stays inside the Medium budgets", async ({ page }) => {
  // The Phase 2 area is large, and software WebGL streams it in slowly: give it room to settle.
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // At night, in the rain: street-light pools, lit heads, rain and the minimap are all drawn.
  await page.goto("/?debug&quality=medium&traffic=100&time=21&weather=rain");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("debug-panel")).toBeVisible({ timeout: 30_000 });

  const num = async (id: string) => Number((await page.getByTestId(id).textContent())?.replace(/,/g, "") || 0);
  // Wait until the tiles round the start are in (none still loading, the count steady) and a
  // frame with traffic has been measured.
  let last = -1;
  await expect
    .poll(
      async () => {
        const [n, loading] = [await num("dbg-tiles"), await num("dbg-loading")];
        const steady = n > 0 && loading === 0 && n === last;
        last = n;
        return steady;
      },
      { timeout: 180_000, intervals: [2000] },
    )
    .toBe(true);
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
