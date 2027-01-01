import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => { page.on("pageerror", (e) => { throw e; }); await page.goto("/"); });

test("the example is accepted, rejected when overloaded, and the code follows it", async ({ page }) => {
  const verdict = page.locator("#verdict"), id = page.locator("#design-id");
  await expect(verdict).toHaveText("Accepted");
  await expect(page.locator("#score")).toHaveText("24660");
  await expect(id).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.locator("#code mark")).toHaveText(["-10000", "[50, 30]"]);
  const first = await id.textContent();
  await page.locator("#load").fill("30");
  await expect(verdict).toHaveText(/^Rejected/);
  await expect(page.locator("#code")).toContainText("loads: [[50, 0, 0, -30000]]");
  await page.locator("#load").fill("10");
  await page.locator("#grip").focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator("#score")).toHaveText("23680");
  await expect(verdict).toHaveText("Accepted");
  expect(await id.textContent()).not.toBe(first);
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowDown");
  await expect(verdict).toHaveText("Rejected: a beam bends");
});

test("the joint can be dragged", async ({ page }) => {
  await page.locator("#grip").scrollIntoViewIfNeeded();
  const b = (await page.locator("#grip").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y + 25, { steps: 4 }); await page.mouse.up();
  await expect(page.locator("#code mark").nth(1)).not.toHaveText("[50, 30]");
});

test("old shared links still open the bridge, and Play opens the game", async ({ page }) => {
  await page.goto("about:blank");
  await page.goto("/#c=crane");
  await expect(page).toHaveURL(/\/play\//);
  await expect(page.locator("#level-name")).toHaveText("Crane arm");
  await page.goto("/");
  await page.getByRole("link", { name: "Try the demo app" }).first().click();
  await expect(page.locator("#stage")).toBeVisible();
});

test("nothing is cut off, and the warning is there", async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator("footer")).toContainText("not safe to build");
  for (const [name, href] of [["GitHub", "https://github.com/Strussa/strussa"], ["X", "https://x.com/marrnueldev"], ["Email", "mailto:emekamanuel.work@gmail.com"]])
    await expect(page.locator("footer").getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  const grip = (await page.locator("#grip").boundingBox())!, pitch = (await page.locator(".pitch .row").boundingBox())!, panel = (await page.locator(".panel").boundingBox())!;
  const hits = (a: typeof grip, b: typeof grip) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect([hits(grip, pitch), hits(grip, panel)]).toEqual([false, false]);
});

test("each code example opens", async ({ page }) => {
  for (const [file, text] of [["enter.ts", "commitEntry"], ["contest.ts", "createChallenge"], ["program.rs", "strussa_bridge_check"], ["check.ts", "canonicalize"]]) {
    await page.getByRole("tab", { name: file }).click();
    await expect(page.locator("#code")).toContainText(text);
  }
});
