import { expect, test } from "@playwright/test";

test("a reply streams in and settles", async ({ page }) => {
  await page.goto("/e2e/harness.html");
  await page.waitForFunction(() => typeof window.mount === "function");
  await page.evaluate(() => window.mount([{ text: "A short reply.", streamComplete: true, charIntervalMs: 4 }]));
  await page.waitForFunction(() => window.stats.settled > 0);
  await expect(page.locator(".glitch-layer")).toHaveText("A short reply.");
});
