import type { Page } from "@playwright/test";
import type { GlitchDecodeTextProps } from "glitch-decode";

export const SAMPLE = "The quick brown fox jumps over the lazy dog. ".repeat(4);

export async function open(page: Page): Promise<void> {
  await page.goto("/e2e/harness.html");
  await page.waitForFunction(() => typeof window.mount === "function");
}

export async function mount(page: Page, ...list: GlitchDecodeTextProps[]): Promise<void> {
  await page.evaluate((props) => window.mount(props), list);
}

export const settled = (page: Page) => page.waitForFunction(() => window.stats.settled > 0, null, { timeout: 30_000 });
