import assert from "node:assert/strict";
import { act, cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, test } from "vitest";
import { GlitchMarkdown, numberRuns } from "./markdown.tsx";

afterEach(cleanup);

type HastTree = Parameters<typeof numberRuns>[0];

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

const SAMPLE = `# Title

Some **bold** text and a [link](https://example.com).

- one
- two

\`\`\`js
const a = 1;
\`\`\`

| A | B |
| - | - |
| 1 | 2 |
`;

test("numberRuns covers the text in reading order", () => {
  const text = (value: string) => ({ type: "text", value });
  const tree: HastTree = {
    type: "root",
    children: [
      { type: "element", tagName: "h1", children: [text("Hi")] },
      text("\n"),
      {
        type: "element",
        tagName: "p",
        children: [text("a "), { type: "element", tagName: "strong", children: [text("b")] }, text(" 🎉")],
      },
    ],
  };
  const plan = numberRuns(tree);
  assert.equal(plan.plain, "Hi\na b 🎉");
  assert.deepEqual(plan.breaks, [0, 3, 5, 6]);
  assert.equal(tree.children?.[0]?.children?.[0]?.type, "element");
  assert.equal(tree.children?.[1]?.type, "text", "the gap between blocks stays out of the count");
});

describe("GlitchMarkdown", () => {
  test("finished Markdown is in the server output", () => {
    const html = renderToString(<GlitchMarkdown text={SAMPLE} animate={false} />);
    for (const piece of ["<h1", "<strong>bold</strong>", "<li", "<table", "const a = 1;", 'href="https://example.com"']) {
      assert.ok(html.includes(piece), piece);
    }
    assert.ok(!html.includes("aria-hidden=\"true\">") || html.includes('data-settled="true"'));
  });

  test("streams to the same tree it would render at once", async () => {
    const { container } = render(<GlitchMarkdown text={SAMPLE} variant="classic" streamComplete charIntervalMs={4} maxLagMs={200} />);
    await wait(900);
    const layer = container.querySelector(".glitch-layer");
    assert.equal(container.querySelector(".glitch-decode")?.getAttribute("data-settled"), "true");
    assert.equal(layer?.querySelector("h1")?.textContent, "Title");
    assert.equal(layer?.querySelector("strong")?.textContent, "bold");
    assert.equal(layer?.querySelectorAll("li").length, 2);
    assert.equal(layer?.querySelector("td")?.textContent, "1");
    assert.equal(layer?.querySelector("pre code")?.textContent, "const a = 1;\n");
    assert.equal(container.querySelector(".glitch-pending"), null);
  });

  test("blocks stay out until the reveal reaches them", async () => {
    const { container } = render(
      <GlitchMarkdown text={"First paragraph here.\n\n- later item"} variant="classic" charIntervalMs={8} maxLagMs={1e9} />,
    );
    await wait(60);
    assert.ok(container.querySelector("p"));
    assert.equal(container.querySelector("li"), null);
  });

  test("code blocks never scramble by default", async () => {
    const { container } = render(<GlitchMarkdown text={"```\nsome code here\n```"} variant="classic" charIntervalMs={8} maxLagMs={1e9} />);
    await wait(80);
    assert.equal(container.querySelector("pre .glitch-pending"), null);
    assert.ok((container.querySelector("pre")?.textContent?.length ?? 0) > 0);
  });

  test("unfinished Markdown never shows raw markers", async () => {
    const full = "Some **bold words** and `code` end\n\n# Heading\n\n- item\n\n| A | B |\n| - | - |\n| 1 | 2 |\n";
    const { container, rerender } = render(<GlitchMarkdown text="" variant="classic" charIntervalMs={4} />);
    for (let end = 1; end <= full.length; end += 1) {
      rerender(<GlitchMarkdown text={full.slice(0, end)} variant="classic" charIntervalMs={4} />);
      await wait(4);
      const shown = container.querySelector(".glitch-layer")?.textContent ?? "";
      assert.ok(!/[*`#|]|^- /m.test(shown), shown);
    }
  });
});

describe("from the review", () => {
  test("finished Markdown is never trimmed by stream repair", () => {
    for (const [text, expected] of [
      ["Price: 5*", "Price: 5*"],
      ["Totals\n\n| a | b |", "| a | b |"],
      ["Done\n\n1.", "<ol"],
    ] as const) {
      const html = renderToString(<GlitchMarkdown text={text} animate={false} />);
      assert.ok(html.includes(expected), text);
    }
  });

  test("a live reply renders empty on the server, like plain text does", () => {
    const html = renderToString(<GlitchMarkdown text="# Hi there" streamComplete />);
    assert.ok(!html.includes("Hi there"));
    assert.ok(html.includes('data-settled="false"'));
  });

  test("a new chunk never flashes past the reveal", async () => {
    const props = { variant: "classic", charIntervalMs: 16, maxLagMs: 1e9, sparks: false } as const;
    const { container, rerender } = render(<GlitchMarkdown {...props} text="Short start." />);
    await wait(500);
    rerender(<GlitchMarkdown {...props} text={`Short start.${" And a lot more text arrives.".repeat(3)}`} />);
    const shown = container.querySelector(".glitch-layer")?.textContent ?? "";
    assert.ok(shown.length < 30, shown);
  });

  test("onSettled fires once for a reply that was complete from the start", async () => {
    let settles = 0;
    render(<GlitchMarkdown text="Hello" variant="classic" charIntervalMs={4} streamComplete onSettled={() => (settles += 1)} />);
    await wait(300);
    assert.equal(settles, 1);
  });
});
