import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => { page.on("pageerror", (e) => { throw e; }); await page.goto("/"); });

test("the live bridge holds, falls when overloaded, and answers to the keyboard", async ({ page }) => {
  const verdict = page.locator("#verdict"), id = page.locator("#design-id");
  await expect(verdict).toHaveText("It holds");
  await expect(page.locator("#used")).toHaveText("24.660 m");
  await expect(id).toHaveText(/^[0-9a-f]{64}$/);
  const first = await id.textContent();
  await page.locator("#load").fill("30");
  await expect(verdict).toHaveText(/^It falls/);
  await page.locator("#load").fill("10");
  await page.locator("#grip").focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator("#used")).toHaveText("23.680 m");
  await expect(verdict).toHaveText("It holds");
  expect(await id.textContent()).not.toBe(first);
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowDown");
  await expect(verdict).toHaveText("It falls: a beam bends");
});

test("the joint can be dragged", async ({ page }) => {
  const b = (await page.locator("#grip").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y + 25, { steps: 4 }); await page.mouse.up();
  await expect(page.locator("#used")).not.toHaveText("24.660 m");
});

test("old shared links still open the bridge, and Play opens the game", async ({ page }) => {
  await page.goto("about:blank");
  await page.goto("/#c=crane");
  await expect(page).toHaveURL(/\/play\//);
  await expect(page.locator("#level-name")).toHaveText("Crane arm");
  await page.goto("/");
  await page.getByRole("link", { name: "Play the bridge challenge" }).first().click();
  await expect(page.locator("#stage")).toBeVisible();
});

test("nothing is cut off, and the warning is there", async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator("footer")).toContainText("not safe to build");
  const grip = (await page.locator("#grip").boundingBox())!, pitch = (await page.locator(".pitch .row").boundingBox())!, panel = (await page.locator(".panel").boundingBox())!;
  const hits = (a: typeof grip, b: typeof grip) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect([hits(grip, pitch), hits(grip, panel)]).toEqual([false, false]);
});
