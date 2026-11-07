import { expect, test, type Page } from "@playwright/test";

const reply = (page: Page) => page.locator(".card .reply").last();
const settle = (page: Page) => expect(reply(page)).toHaveAttribute("data-settled", "true", { timeout: 40_000 });

test.beforeEach(({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
});

test("the coffee reply plays and shows its actions", async ({ page }) => {
  await page.goto("/");
  await settle(page);
  await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
  await expect(reply(page).locator(".glitch-chip")).toHaveCount(2);
});

for (const stream of ["fast", "raw", "stall", "error"]) {
  test(`the ${stream} profile settles with no broken text`, async ({ page }) => {
    await page.goto(`/?stream=${stream}&speed=2.2`);
    await page.getByRole("button", { name: "Stress test the decoder" }).click();
    await page.waitForTimeout(400);
    const bad = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.querySelector(".card") as Node, NodeFilter.SHOW_TEXT);
      let count = 0;
      while (walker.nextNode()) if (!(walker.currentNode.textContent ?? "").isWellFormed()) count += 1;
      return count;
    });
    expect(bad).toBe(0);
    await settle(page);
    const text = await reply(page).locator(".glitch-base .glitch-layer").textContent();
    expect(text).not.toContain("{{☕");
    expect(text).not.toContain("|#");
    if (stream === "error") await expect(page.getByText("The stream failed here")).toBeVisible();
    else {
      expect(text).toContain("👨‍👩‍👧");
      expect(text).toContain("{{ name|upper }}");
    }
  });
}

test("a follow-up keeps the earlier turn, with no replay", async ({ page }) => {
  await page.goto("/?speed=2.2&stream=fast");
  await settle(page);
  await page.getByRole("button", { name: "Plan a slow weekend in Lisbon" }).click();
  await expect(page.locator(".turn")).toHaveCount(1);
  await expect(page.locator(".turn .reply")).toHaveAttribute("data-settled", "true");
  await expect(page.locator(".turn .glitch-cell")).toHaveCount(0);
  await settle(page);
});

test("regenerate dissolves the old take, then decodes a new one", async ({ page }) => {
  await page.goto("/?speed=2.2&stream=fast");
  await settle(page);
  const before = await reply(page).locator(".glitch-base .glitch-layer").textContent();
  await page.getByRole("button", { name: "Regenerate" }).click();
  await expect(reply(page)).toHaveAttribute("data-phase", /exiting|gone|decoding/);
  await page.waitForFunction(() => document.querySelector(".card .reply")?.getAttribute("data-settled") === "false");
  await settle(page);
  expect(await reply(page).locator(".glitch-base .glitch-layer").textContent()).not.toBe(before);
});

test("settings go in the URL, and a link restores them", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Cyberpunk glitch/ }).click();
  await page.getByRole("button", { name: "Raw tokens" }).click();
  await expect(page).toHaveURL(/variant=cyberpunk/);
  await expect(page).toHaveURL(/stream=raw/);
  await page.reload();
  await expect(page.getByRole("button", { name: /Cyberpunk glitch/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Raw tokens" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".code")).toContainText('variant="cyberpunk"');
});

test("reduced motion preview shows plain text, and the card can go light", async ({ page }) => {
  await page.goto("/?reduced=1&light=1&stream=fast");
  await settle(page);
  await expect(reply(page).locator(".glitch-cell")).toHaveCount(0);
  await expect(page.locator(".card")).toHaveAttribute("data-light", "true");
});

test("the placeholder hands over to the reply", async ({ page }) => {
  await page.goto("/?thinking=1");
  await expect(reply(page)).toHaveAttribute("data-phase", "waiting");
  await expect(reply(page)).toHaveAttribute("data-phase", "decoding", { timeout: 5000 });
});

test("a long reply keeps its end in view, until the reader scrolls up", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 420 });
  await page.goto("/?speed=2.2");
  await page.getByRole("button", { name: "Stress test the decoder" }).click();
  await page.waitForFunction(() => window.scrollY > 0, null, { timeout: 15_000 });
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(200);
  const position = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(position);
});
