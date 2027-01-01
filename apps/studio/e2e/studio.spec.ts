import { expect, test, type Page } from "@playwright/test";
import { statSync } from "node:fs";

async function at(page: Page, x: number, y: number) {
  const stage = page.locator("#stage"), box = (await stage.boundingBox())!;
  await expect(stage).toHaveAttribute("data-view", /,/);
  const [scale, ox, oy] = (await stage.getAttribute("data-view"))!.split(",").map(Number);
  return { x: box.x + ox + x * scale, y: box.y + oy - y * scale };
}
type Spot = [number, number];
async function drag(page: Page, from: Spot, to: Spot) {
  const a = await at(page, ...from), b = await at(page, ...to);
  if (test.info().project.name !== "phone") {
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [a] });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
async function tap(page: Page, spot: Spot) {
  const p = await at(page, ...spot);
  await (test.info().project.name === "phone" ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
}
async function king(page: Page, h: number) {
  await drag(page, [0, 0], [50, h]); await drag(page, [100, 0], [50, h]); await drag(page, [50, 0], [50, h]);
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => { throw e; });
  await page.goto("/play/#c=river");
  await expect(page.locator("#stage")).toHaveAttribute("data-view", /,/);      // first paint
  await expect(page.locator("#length")).toHaveText("10.000 m");
});

test("a first visit starts on the footbridge and is won by tracing", async ({ browser }) => {
  const page = await (await browser.newContext(test.info().project.use)).newPage();
  await page.goto("/play/");
  await expect(page.locator("#level-name")).toHaveText("Footbridge");
  for (const [from, to] of [[[0, 0], [30, 20]], [[60, 0], [30, 20]], [[30, 0], [30, 20]]] as [Spot, Spot][]) {
    await expect(page.locator("#advice-text")).toContainText("dotted line");
    await drag(page, from, [to[0] + 2, to[1] - 2]);                  // a shaky finger still lands on the joint
  }
  await expect(page.locator("#advice-text")).toContainText("Run the load test");
  await page.click("#test");
  await expect(page.locator("#outcome-title")).toContainText("It held", { timeout: 12000 });
  await page.click("#next");
  await expect(page.locator("#level-name")).toHaveText("River bridge");
  await page.context().close();
});

test("a failed bridge shows the fix, and the fix holds", async ({ page }) => {
  await drag(page, [0, 0], [50, 30]); await drag(page, [100, 0], [50, 30]);
  await expect(page.locator("#advice-text")).toContainText("circled joint");
  await page.click("#test");
  await expect(page.locator("#outcome-title")).toHaveText("It fell", { timeout: 12000 });
  await page.click("#show-fix");
  await expect(page.locator("#advice-text")).toHaveText("Add this beam and it will hold.");
  await page.click("#advice-do");
  await expect(page.locator("#length")).toHaveText("24.660 m");
  await page.click("#test");
  await expect(page.locator("#outcome-title")).toContainText("It held", { timeout: 12000 });
});

test("Hint builds an example, then hands over to the player", async ({ page }) => {
  await page.click("#hint");
  await expect(page.locator("#advice-text")).toContainText("Start with a slope");
  await page.click("#hint");                                         // Skip
  await expect(page.locator("#outcome-title")).toHaveText("That is one way to do it", { timeout: 12000 });
  await expect(page.locator("#best")).toHaveText("None yet");
  await page.click("#again");
  await expect(page.locator("#advice-text")).toContainText("dotted line");
  await expect(page.locator("#length")).toHaveText("10.000 m");
});

test("the crane is a different challenge, with its own link and best", async ({ page, browser }) => {
  await page.click("#challenges");
  await expect(page.locator("#levels li")).toHaveCount(5);
  await page.click("[data-level=crane]");
  await drag(page, [0, 40], [60, 0]); await drag(page, [0, 0], [60, 0]);
  await expect(page.locator("#advice-text")).toContainText("squeezed");
  await page.click("#undo");
  await drag(page, [0, 0], [30, 0]); await drag(page, [30, 0], [60, 0]); await drag(page, [0, 40], [30, 0]);
  await page.click("#test");
  await expect(page.locator("#outcome-title")).toContainText("It held", { timeout: 12000 });
  await page.click("#outcome-share");
  const link = await page.locator("#share-link").inputValue(), other = await browser.newPage();
  await other.goto(link);
  await expect(other.locator("#level-name")).toHaveText("Crane arm");
  await expect(other.locator("#advice-text")).toContainText("Run the load test");
  await other.close();
});

test("draw, test, improve and remember the best", async ({ page }) => {
  await king(page, 30);
  await expect(page.locator("#advice")).toContainText("Run the load test");
  await page.click("#test");
  await expect(page.locator("#outcome-title")).toHaveText("It held, with 24.660 m of beam", { timeout: 12000 });
  await page.click("#again");
  await page.click("[data-tool=move]");
  await tap(page, [50, 30]);
  for (let i = 0; i < 5; i++) await page.click("[aria-label='Move joint down']");
  await page.click("#test");
  await expect(page.locator("#outcome-text")).toContainText("New best", { timeout: 12000 });
  const best = await page.locator("#best").textContent();
  await page.reload();
  await expect(page.locator("#best")).toHaveText(best!);
  await expect(page.locator("#length")).toHaveText(best!);
});

test("a weak bridge falls and sets no best", async ({ page }) => {
  await king(page, 10);
  await expect(page.locator("#advice")).toContainText("red beam");
  await page.click("#test");
  await expect(page.locator("#outcome-title")).toHaveText("It fell", { timeout: 12000 });
  await expect(page.locator("#best")).toHaveText("None yet");
});

test("taps draw beams, delete removes them, undo brings them back", async ({ page }) => {
  await tap(page, [0, 0]); await tap(page, [30, 30]);
  await expect(page.locator("#length")).toHaveText("14.242 m");
  await page.click("[data-tool=delete]");
  await tap(page, [15, 15]);
  await expect(page.locator("#length")).toHaveText("10.000 m");
  await page.click("#undo");
  await expect(page.locator("#length")).toHaveText("14.242 m");
  await tap(page, [25, 0]);
  await expect(page.locator("#toast")).toHaveText("That part is fixed.");
});

test("a shared link opens the same bridge and keeps the visitor's own", async ({ page, context }) => {
  await king(page, 30);
  await page.click("#share");
  const link = await page.locator("#share-link").inputValue();
  const visitor = await context.browser()!.newContext(), other = await visitor.newPage();
  await other.goto(link);
  await expect(other.locator("#length")).toHaveText("24.660 m");
  await other.click("#undo");
  await expect(other.locator("#length")).toHaveText("10.000 m");
  await other.goto(link.slice(0, -4));
  await expect(other.locator("#toast")).toContainText("damaged");
  await visitor.close();
});

test("two fingers zoom without drawing, and Fit resets the view", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "touch only");
  const scale = async () => Number((await page.locator("#stage").getAttribute("data-view"))!.split(",")[0]);
  const before = await scale(), cdp = await page.context().newCDPSession(page);
  const a = await at(page, 0, 0), b = await at(page, 50, 20);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number; id: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", [{ ...a, id: 0 }]);
  await send("touchStart", [{ ...a, id: 0 }, { ...b, id: 1 }]);
  for (let i = 1; i <= 5; i++) await send("touchMove", [{ ...a, id: 0 }, { x: b.x + i * 20, y: b.y - i * 15, id: 1 }]);
  await send("touchEnd", []);
  await expect.poll(scale).toBeGreaterThan(before * 1.3);
  await expect(page.locator("#length")).toHaveText("10.000 m");
  await expect(page.locator("#undo")).toBeDisabled();
  await page.click("#fit");
  await expect.poll(scale).toBe(before);
});

test("records a replay clip", async ({ page }) => {
  await king(page, 10);
  await page.click("#share");
  await page.click("#clip");
  await expect(page.locator("#share-note")).toHaveText("Your clip is ready.", { timeout: 15000 });
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#clip-file")]);
  expect(file.suggestedFilename()).toMatch(/^strussa-bridge\.(mp4|webm)$/);
  expect(statSync(await file.path()).size).toBeGreaterThan(20_000);
});

test("the warning is visible and nothing is cut off", async ({ page }) => {
  await expect(page.getByText("is not safe to build")).toBeInViewport({ ratio: 1 });
  for (const id of ["test", "share", "undo"]) await expect(page.locator(`#${id}`)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
