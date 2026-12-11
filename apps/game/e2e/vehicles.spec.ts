import { expect, test } from "@playwright/test";

type Player = { x: number; z: number; anim: string; vehicle?: string; speed: number };
type Parked = { id: number; kind: string; x: number; z: number; y: number; heading: number };
const player = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { nagariPlayer: Player }).nagariPlayer);

test("walk up to a parked car, drive it off, and leave it parked where you stop", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?debug&traffic=0&people=0");
  await page.getByRole("button", { name: "Start" }).click();
  await expect.poll(async () => Number(await page.getByTestId("fps").textContent()), { timeout: 60_000 }).toBeGreaterThan(0);

  // The nearest parked car citygen put on a side street, once it's on the ground.
  const nearestCar = () =>
    page.evaluate(() => {
      const w = window as unknown as { nagariParked: { list: Parked[] }; nagariPlayer: Player };
      const cars = w.nagariParked.list.filter((v) => v.kind === "car" && Number.isFinite(v.y));
      cars.sort((a, b) => Math.hypot(a.x - w.nagariPlayer.x, a.z - w.nagariPlayer.z) - Math.hypot(b.x - w.nagariPlayer.x, b.z - w.nagariPlayer.z));
      return cars[0];
    });
  await expect.poll(async () => !!(await nearestCar()), { timeout: 60_000 }).toBe(true);
  const car = (await nearestCar())!;
  // Step up to its left side (left of a heading h is (cos h, -sin h)), 0.85 m from its middle.
  const side = { x: car.x + Math.cos(car.heading) * 1.9, z: car.z - Math.sin(car.heading) * 1.9 };
  await page.evaluate(({ x, z }) => (window as unknown as { nagariTeleport: (x: number, z: number) => void }).nagariTeleport(x, z), side);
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
