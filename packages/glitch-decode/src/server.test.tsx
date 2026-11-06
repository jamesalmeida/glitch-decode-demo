// @vitest-environment node
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import { GlitchDecodeText } from "./GlitchDecodeText.tsx";

test("finished text is in the server output, and exposed", () => {
  const html = renderToString(<GlitchDecodeText text="Finished reply." animate={false} />);
  assert.ok(html.includes("Finished reply."));
  assert.ok(!html.includes("aria-hidden"));
  assert.ok(html.includes('data-settled="true"'));
});

test("a live reply renders on the server without a window", () => {
  const html = renderToString(<GlitchDecodeText text="Live reply." />);
  assert.ok(html.includes('data-settled="false"'));
});

test("a triggered heading has its text in the server output", () => {
  const html = renderToString(<GlitchDecodeText as="h1" text="Decode the future" trigger="inView" />);
  assert.ok(html.includes("Decode the future"));
  assert.ok(html.startsWith("<h1"));
});
