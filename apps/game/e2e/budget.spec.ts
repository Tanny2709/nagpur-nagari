import { expect, test } from "@playwright/test";
import { BUDGETS } from "../src/debug";

// Plan R1 §"Checks": CI renders in software — frame time is meaningless, but draw calls,
// triangles and GPU object counts are exact. The plan also asks for screenshots at the five
// benchmark stops so look changes are caught by visual diff review (not automated threshold).

/** Wait until tiles near the spawn are loaded and steady. */
async function waitForCity(page: import("@playwright/test").Page, timeout = 180_000) {
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("debug-panel")).toBeVisible({ timeout: 30_000 });
  const num = async (id: string) => Number((await page.getByTestId(id).textContent())?.replace(/,/g, "") || 0);
  let last = -1;
  await expect
    .poll(
      async () => {
        const [n, loading] = [await num("dbg-tiles"), await num("dbg-loading")];
        const steady = n > 0 && loading === 0 && n === last;
        last = n;
        return steady;
      },
      { timeout, intervals: [2000] },
    )
    .toBe(true);
  await page.waitForTimeout(2500);
  return num;
}

test("city at Medium stays inside render budgets", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Night rain: light pools, lit heads, rain and minimap all drawn — the worst case.
  await page.goto("/?debug&quality=medium&traffic=100&time=21&weather=rain");
  const num = await waitForCity(page);

  const stats = {
    calls: await num("dbg-calls"),
    triangles: await num("dbg-triangles"),
    geometries: await num("dbg-geometries"),
    textures: await num("dbg-textures"),
  };
  console.log("render stats:", JSON.stringify(stats), "budgets:", JSON.stringify(BUDGETS));
  expect(stats.calls, "draw calls").toBeLessThanOrEqual(BUDGETS.drawCalls);
  expect(stats.triangles, "triangles").toBeLessThanOrEqual(BUDGETS.triangles);
  expect(stats.geometries, "geometries").toBeLessThanOrEqual(BUDGETS.geometries);
  expect(stats.textures, "textures").toBeLessThanOrEqual(BUDGETS.textures);
  expect(errors).toEqual([]);
});

// ── Screenshot stops (plan R1 §"screenshot tests at the five benchmark stops") ───────────
// These are visual-review screenshots, not pixel-threshold assertions — CI saves them as
// artefacts and a human reviewer checks for regressions in the look.

const STOPS: { name: string; at: string; time: number; weather: string }[] = [
  { name: "zero-mile",      at: "0,0,0",          time: 17,  weather: "clear" },
  { name: "sitabuldi",      at: "-200,-300,180",   time: 10,  weather: "hazy"  },
  { name: "futala-lake",    at: "-1800,900,90",    time: 18,  weather: "clear" },
  { name: "deekshabhoomi",  at: "-1425,2387,0",    time: 11,  weather: "cloudy"},
  { name: "night-rain",     at: "0,0,0",           time: 21,  weather: "rain"  },
];

for (const stop of STOPS) {
  test(`screenshot: ${stop.name}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(
      `/?quality=medium&traffic=75&at=${stop.at}&time=${stop.time}&weather=${stop.weather}`,
    );
    await waitForCity(page);
    await page.screenshot({
      path: `test-results/screenshot-${stop.name}.png`,
      fullPage: false,
    });
    // No pixel-level assertion: screenshot is saved for human review in CI artefacts.
  });
}
