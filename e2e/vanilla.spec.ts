import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    view: { append(text: string): void; finish(): void };
  }
}

test("the web component paints a scramble and settles", async ({ page }) => {
  await page.goto("/e2e/vanilla.html");
  await expect(page.locator("#reply .glitch-cell").first()).toBeAttached();
  await expect(page.locator("#reply")).toHaveAttribute("data-settled", "true", { timeout: 10_000 });
  await expect(page.locator("#reply .glitch-layer")).toHaveText("This page has no framework and no build step for the markup.");
  await expect(page.locator("#reply .glitch-cell")).toHaveCount(0);
});

test("mount streams with chroma cells and tears", async ({ page }) => {
  await page.goto("/e2e/vanilla.html");
  await page.waitForFunction(() => window.view);
  await page.evaluate(() => window.view.append("The quick brown fox jumps over the lazy dog. ".repeat(6)));
  await expect(page.locator("#mounted .glitch-cell").first()).toBeAttached();
  await page.waitForSelector("#mounted .glitch-split", { timeout: 8000, state: "attached" });
  await page.evaluate(() => window.view.finish());
  await expect(page.locator("#mounted")).toHaveAttribute("data-settled", "true", { timeout: 15_000 });
  await expect(page.locator("#mounted .glitch-split")).toHaveCount(0);
});
