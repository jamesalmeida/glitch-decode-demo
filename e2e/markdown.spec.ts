import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers.ts";

const DOC = [
  "## Heading here",
  "",
  "Some **bold words** and a [link](https://example.com) in a sentence that runs along for a while.",
  "",
  "- first item",
  "- second item",
  "",
  "| Name | Ratio |",
  "| --- | --- |",
  "| Press | 1:15 |",
  "",
  "```js",
  "const dose = water / 16;",
  "```",
  "",
].join("\n");

/** Feed the document a few characters at a time, cut wherever that happens to land. */
async function stream(page: Page, variant: "chroma" | "classic"): Promise<void> {
  await page.evaluate(
    ([text, style]) => {
      window.mountMarkdown({ text: "", variant: style as "chroma", charIntervalMs: 8 });
      let end = 0;
      const timer = setInterval(() => {
        end += 3;
        window.setMarkdown({ text: text?.slice(0, end) ?? "", streamComplete: end >= (text?.length ?? 0) });
        if (end >= (text?.length ?? 0)) clearInterval(timer);
      }, 24);
    },
    [DOC, variant],
  );
}

test.beforeEach(({ page }) => open(page));

for (const variant of ["chroma", "classic"] as const) {
  test(`${variant} streams every block and never shows raw syntax`, async ({ page }) => {
    await stream(page, variant);
    const seen = await page.evaluate(
      () =>
        new Promise<{ raw: string[]; shrank: number; cells: number }>((resolve) => {
          const raw: string[] = [];
          let tallest = 0;
          let shrank = 0;
          let cells = 0;
          const check = () => {
            const root = document.querySelector<HTMLElement>(".glitch-markdown");
            const layer = root?.querySelector(".glitch-layer");
            if (root && layer) {
              const rows = layer.cloneNode(true) as HTMLElement;
              for (const code of rows.querySelectorAll("pre")) code.remove();
              const text = rows.textContent ?? "";
              if (/\*\*|##|\|/.test(text)) raw.push(text.slice(-40));
              if (root.offsetHeight < tallest - 2) shrank += 1;
              tallest = Math.max(tallest, root.offsetHeight);
              cells += root.querySelectorAll(".glitch-cell").length;
              if (root.dataset.settled === "true") {
                resolve({ raw, shrank, cells });
                return;
              }
            }
            requestAnimationFrame(check);
          };
          check();
        }),
    );
    expect(seen.raw).toEqual([]);
    expect(seen.shrank).toBe(0);
    expect(seen.cells).toBeGreaterThan(50);
    const layer = page.locator(".glitch-layer");
    await expect(layer.locator("h2")).toHaveText("Heading here");
    await expect(layer.locator("strong")).toHaveText("bold words");
    await expect(layer.locator("li")).toHaveCount(2);
    await expect(layer.locator("td").first()).toHaveText("Press");
    await expect(layer.locator("pre code")).toContainText("const dose = water / 16;");
    await expect(page.locator(".glitch-cell")).toHaveCount(0);
  });
}

test("glyphs line up with the text inside nested elements", async ({ page }) => {
  await page.evaluate((text) => window.mountMarkdown({ text, variant: "classic", charIntervalMs: 40, maxLagMs: 1e9 }), `- ${"nested list item ".repeat(30)}`);
  await page.waitForSelector(".glitch-cell");
  await page.waitForTimeout(500);
  const offsets = await page.evaluate(() => {
    const pending = [...document.querySelectorAll(".glitch-pending")].at(-1);
    const range = document.createRange();
    if (!pending) throw new Error("no scramble");
    range.selectNodeContents(pending);
    const text = range.getBoundingClientRect();
    const cells = [...document.querySelectorAll(".glitch-cell")].map((cell) => cell.getBoundingClientRect());
    return { right: Math.abs(Math.max(...cells.map((cell) => cell.right)) - text.right), top: Math.abs(Math.min(...cells.map((cell) => cell.top)) - text.top) };
  });
  expect(offsets.right).toBeLessThan(4);
  expect(offsets.top).toBeLessThan(30);
});

test("frames stay short on a long Markdown reply", async ({ page }) => {
  const long = Array.from({ length: 40 }, (_, index) => `Paragraph number ${index} has a few **bold** words in it.`).join("\n\n");
  await page.evaluate((text) => {
    window.mountMarkdown({ text, variant: "classic", charIntervalMs: 16, maxLagMs: 1e9 });
  }, long);
  await page.waitForTimeout(1500);
  const longTask = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let worst = 0;
        let last = performance.now();
        let frames = 0;
        const tick = (now: number) => {
          worst = Math.max(worst, now - last);
          last = now;
          frames += 1;
          if (frames < 90) requestAnimationFrame(tick);
          else resolve(worst);
        };
        requestAnimationFrame(tick);
      }),
  );
  expect(longTask).toBeLessThan(120);
});

test("the demo renders a Markdown reply", async ({ page }) => {
  await page.goto("/?stream=fast&speed=2.2");
  await page.getByRole("button", { name: "Show me a Markdown reply" }).click();
  await expect(page.locator(".card .glitch-markdown").last()).toHaveAttribute("data-settled", "true", { timeout: 20_000 });
  await expect(page.locator(".card .glitch-markdown table")).toBeVisible();
});
