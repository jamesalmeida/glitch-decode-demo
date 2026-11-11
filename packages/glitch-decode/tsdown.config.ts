import { defineConfig } from "tsdown";

/** Entries that use React hooks. The bundler drops `"use client"` from sources, so it goes back on here. */
const CLIENT_ENTRIES = new Set(["index", "stream", "markdown"]);

export default defineConfig({
  entry: {
    index: "src/index.ts",
    core: "src/core.ts",
    stream: "src/stream.tsx",
    markdown: "src/markdown.tsx",
    dom: "src/dom.ts",
    element: "src/element.ts",
  },
  format: "esm",
  platform: "neutral",
  dts: true,
  deps: { neverBundle: ["react", "react-dom", "react/jsx-runtime", "react-markdown", "remark-gfm", "remend"] },
  outputOptions: { banner: (chunk) => (CLIENT_ENTRIES.has(chunk.name) ? '"use client";' : "") },
  copy: [{ from: "src/glitch.css", to: "dist", rename: "styles.css" }],
});
