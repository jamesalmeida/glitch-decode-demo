import { expect, test } from "@playwright/test";
import { SAMPLE, mount, open, settled } from "./helpers.ts";

const STYLES = ["chroma", "cyberpunk", "classic", "terminal", "soft", "typewriter"] as const;

test.beforeEach(({ page }) => open(page));

for (const variant of STYLES) {
  test(`${variant} does no work after settling, and wakes for new text`, async ({ page }) => {
    await mount(page, { text: SAMPLE, variant, streamComplete: true, charIntervalMs: 4 });
    await settled(page);
    // The accessible copy hands over a second after settling, which is one last commit.
    await page.waitForTimeout(1300);
    const before = await page.evaluate(() => ({ ...window.stats }));
    await page.waitForTimeout(1000);
    const after = await page.evaluate(() => ({ ...window.stats }));
    expect(after.commits - before.commits).toBe(0);
    expect(after.frames - before.frames).toBe(0);

    await page.evaluate((text) => window.setProps({ text: `${text} And more.` }), SAMPLE);
    await expect(page.locator(".glitch-layer").first()).toContainText("And more.");
  });
}

test("a stalled stream keeps animating", async ({ page }) => {
  await mount(page, { text: SAMPLE, variant: "cyberpunk", charIntervalMs: 4 });
  await page.waitForTimeout(1200);
  const before = await page.evaluate(() => window.stats.commits);
  await page.waitForTimeout(500);
  expect((await page.evaluate(() => window.stats.commits)) - before).toBeGreaterThan(4);
});

test("a settled reply is in the accessibility tree once", async ({ page }) => {
  await mount(page, { text: "Short reply about coffee.", streamComplete: true, charIntervalMs: 4, variant: "classic" });
  await settled(page);
  await page.waitForTimeout(1200);
  const tree = await page.locator("#root").ariaSnapshot();
  expect(tree.match(/Short reply about coffee\./g)).toHaveLength(1);
});

test("mid-stream the accessibility tree has the finished sentences", async ({ page }) => {
  await mount(page, { text: `${SAMPLE}and more`, charIntervalMs: 4, variant: "classic" });
  await page.waitForTimeout(800);
  expect(await page.locator("#root").ariaSnapshot()).toContain("The quick brown fox");
});

test("the paint layer lines up inside a scaled parent", async ({ page }) => {
  await page.evaluate(() => {
    const root = document.getElementById("root");
    if (root) root.style.cssText = "transform: scale(.6); transform-origin: 0 0; width: 640px; padding: 20px";
  });
  await mount(page, { text: SAMPLE, variant: "classic", charIntervalMs: 12 });
  await page.waitForTimeout(900);
  const rects = await page.evaluate(() => {
    const pending = [...document.querySelectorAll(".glitch-pending")].at(-1);
    if (!pending) throw new Error("no scramble");
    const range = document.createRange();
    range.selectNodeContents(pending);
    const text = range.getBoundingClientRect();
    const cells = [...document.querySelectorAll(".glitch-cell")].map((cell) => cell.getBoundingClientRect());
    return {
      text: { left: text.left, right: text.right, top: text.top },
      cells: {
        left: Math.min(...cells.map((cell) => cell.left)),
        right: Math.max(...cells.map((cell) => cell.right)),
        top: Math.min(...cells.map((cell) => cell.top)),
      },
    };
  });
  // Highlighted cells bleed a pixel or so past their box on purpose.
  expect(Math.abs(rects.cells.left - rects.text.left)).toBeLessThan(3);
  expect(Math.abs(rects.cells.right - rects.text.right)).toBeLessThan(3);
  expect(Math.abs(rects.cells.top - rects.text.top)).toBeLessThan(8);
});

test("line tears land on a real line inside a scaled parent", async ({ page }) => {
  await page.evaluate(() => {
    const root = document.getElementById("root");
    if (root) root.style.cssText = "transform: scale(.6); transform-origin: 0 0; width: 640px; padding: 20px";
  });
  await mount(page, { text: SAMPLE, variant: "chroma", charIntervalMs: 12 });
  await page.waitForSelector(".glitch-split", { timeout: 8000 });
  const inside = await page.evaluate(() => {
    const flow = document.querySelector<HTMLElement>(".glitch-flow");
    const split = document.querySelector<HTMLElement>(".glitch-split");
    if (!flow || !split) return false;
    const match = /inset\((-?[\d.]+)px/.exec(split.style.clipPath);
    return Number(match?.[1]) <= flow.offsetHeight;
  });
  expect(inside).toBe(true);
});

test("cells stay under a host header with z-index 1", async ({ page }) => {
  await page.evaluate(() => {
    const header = document.createElement("div");
    header.style.cssText = "position: fixed; inset: 0 0 auto; height: 60px; background: #f00; z-index: 1";
    document.body.prepend(header);
  });
  await mount(page, { text: SAMPLE, variant: "cyberpunk", charIntervalMs: 12 });
  await page.waitForTimeout(500);
  const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 800, height: 58 } });
  const clean = await page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.drawImage(bitmap, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] !== 255 || pixels[index + 1] !== 0) return false;
    }
    return true;
  }, shot.toString("base64"));
  expect(clean).toBe(true);
});

test("the typewriter caret never drops out on spaces", async ({ page }) => {
  await mount(page, { text: "a b c d e f g h i j k l m n o p q r s t", variant: "typewriter", charIntervalMs: 60 });
  const frames = await page.evaluate(
    () =>
      new Promise<{ on: number; off: number }>((resolve) => {
        const counts = { on: 0, off: 0 };
        const start = performance.now();
        const check = () => {
          if (document.querySelector(".glitch-slice")) counts.on += 1;
          else counts.off += 1;
          if (performance.now() - start < 1000) requestAnimationFrame(check);
          else resolve(counts);
        };
        setTimeout(check, 200);
      }),
  );
  expect(frames.off).toBe(0);
  expect(frames.on).toBeGreaterThan(20);
});

test("a selection in finished text survives the stream", async ({ page }) => {
  await mount(page, { text: SAMPLE.repeat(5), variant: "chroma", charIntervalMs: 11, maxLagMs: 100_000 });
  await page.waitForTimeout(6000);
  const selected = await page.evaluate(() => {
    const text = [...document.querySelectorAll(".glitch-layer span")]
      .map((span) => span.firstChild)
      .find((node) => node?.nodeType === Node.TEXT_NODE && (node.textContent?.length ?? 0) > 100);
    if (!text) throw new Error("no finished text");
    const range = document.createRange();
    range.setStart(text, 4);
    range.setEnd(text, 40);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return selection?.toString().length;
  });
  expect(selected).toBe(36);
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => document.getSelection()?.toString().length)).toBe(36);
});

test("no text node ever holds half an emoji", async ({ page }) => {
  await page.evaluate(() => {
    const text = "Great news 🎉🎉 this worked 👨‍👩‍👧 for the team 🇵🇹 today ✅ ok";
    window.mount([{ text: "", variant: "chroma", charIntervalMs: 8 }]);
    let end = 0;
    const timer = setInterval(() => {
      end += 3;
      window.setProps({ text: text.slice(0, end), streamComplete: end >= text.length });
      if (end >= text.length) clearInterval(timer);
    }, 30);
  });
  const broken = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let bad = 0;
        const start = performance.now();
        const check = () => {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            if (!(walker.currentNode.textContent ?? "").isWellFormed()) bad += 1;
          }
          if (performance.now() - start < 2500) requestAnimationFrame(check);
          else resolve(bad);
        };
        check();
      }),
  );
  expect(broken).toBe(0);
});

test("reduced motion shows the text on the first frame", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await mount(page, { text: "Plain from the start.", streamComplete: true });
  await expect(page.locator(".glitch-layer")).toHaveText("Plain from the start.");
  expect(await page.evaluate(() => window.stats.frames)).toBeLessThan(2);
});

test("100 finished messages ask for no frames", async ({ page }) => {
  const list = Array.from({ length: 100 }, (_, index) => ({ text: `Message ${index}`, animate: false }));
  await mount(page, ...list);
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => window.stats.frames);
  await page.waitForTimeout(300);
  expect((await page.evaluate(() => window.stats.frames)) - before).toBe(0);
});

test("toggling the OS motion setting takes effect while running", async ({ page }) => {
  await mount(page, { text: SAMPLE, variant: "classic", charIntervalMs: 16 });
  await page.waitForSelector(".glitch-cell");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".glitch-cell")).toHaveCount(0);
});

test("on a white page the scramble is readable", async ({ page }) => {
  await page.addStyleTag({ content: "html, body { background: #fff; color: #1a1a1a; }" });
  for (const variant of STYLES) {
    await page.evaluate(() => {
      document.getElementById("root")?.replaceChildren();
    });
    await page.reload();
    await page.addStyleTag({ content: "html, body { background: #fff; color: #1a1a1a; }" });
    await page.waitForFunction(() => typeof window.mount === "function");
    await mount(page, { text: SAMPLE, variant, colorScheme: "light", charIntervalMs: 12 });
    await page.waitForSelector(".glitch-cell:not(.is-fill):not(.is-hot)");
    const colors = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".glitch-cell")]
        .filter((cell) => !cell.className.includes("is-fill") && !cell.className.includes("is-hot"))
        .map((cell) => getComputedStyle(cell).color),
    );
    expect(colors.length, variant).toBeGreaterThan(0);
    for (const color of colors) {
      const [red = 0, green = 0, blue = 0] = (color.match(/\d+/g) ?? []).map(Number);
      expect((red + green + blue) / 3, `${variant} ${color}`).toBeLessThan(170);
    }
  }
});

test("hovering does not resize a trigger element", async ({ page }) => {
  await mount(page, { text: "Hover me please", trigger: "hover", variant: "classic", as: "span" as "div" });
  const root = page.locator(".glitch-decode");
  const before = await root.boundingBox();
  await root.hover();
  await expect(page.locator(".glitch-cell").first()).toBeVisible();
  const during = await root.boundingBox();
  expect(during?.width).toBe(before?.width);
  expect(during?.height).toBe(before?.height);
});

test("a replay in reserved space does not change the size", async ({ page }) => {
  await mount(page, { text: SAMPLE, trigger: "inView", variant: "chroma" });
  const root = page.locator(".glitch-decode");
  await page.waitForSelector(".glitch-cell");
  const during = await root.boundingBox();
  await page.waitForFunction(() => document.querySelector("[data-settled='true']"));
  const after = await root.boundingBox();
  expect(during?.height).toBe(after?.height);
});

test("morphing a status label keeps its height and resolves", async ({ page }) => {
  await mount(page, { text: "Searching the web", transition: "morph", variant: "terminal", animate: false });
  await page.evaluate(() => window.setProps({ text: "Reading 3 sources", animate: true }));
  await expect(page.locator(".glitch-cell").first()).toBeVisible();
  await expect(page.locator(".glitch-layer")).toHaveText("Reading 3 sources");
  await page.waitForFunction(() => document.querySelector("[data-settled='true']"));
});

test("a plain host stylesheet wins, with no !important", async ({ page }) => {
  await page.addStyleTag({
    content: ".glitch-chip { background: rgb(1, 2, 3); } .glitch-decode { --glitch-color-a: rgb(4, 5, 6); }",
  });
  await mount(page, { text: "Hi {{x|y|#fff}} there", animate: false });
  const colors = await page.evaluate(() => {
    const chip = document.querySelector(".glitch-chip");
    const root = document.querySelector(".glitch-decode");
    if (!chip || !root) throw new Error("not mounted");
    return { chip: getComputedStyle(chip).backgroundColor, fringe: getComputedStyle(root).getPropertyValue("--chroma-a") };
  });
  expect(colors.chip).toBe("rgb(1, 2, 3)");
  expect(colors.fringe).toContain("rgb(4, 5, 6)");
});
