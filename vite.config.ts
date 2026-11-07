import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const packageSource = (file: string) => fileURLToPath(new URL(`packages/glitch-decode/src/${file}`, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // The demo runs against the package source, so hot reload works with no package build first.
    alias: [
      { find: /^glitch-decode\/styles\.css$/, replacement: packageSource("glitch.css") },
      { find: /^glitch-decode\/core$/, replacement: packageSource("core.ts") },
      { find: /^glitch-decode\/stream$/, replacement: packageSource("stream.tsx") },
      { find: /^glitch-decode\/markdown$/, replacement: packageSource("markdown.tsx") },
      { find: /^glitch-decode\/dom$/, replacement: packageSource("dom.ts") },
      { find: /^glitch-decode\/element$/, replacement: packageSource("element.ts") },
      { find: /^glitch-decode$/, replacement: packageSource("index.ts") },
    ],
  },
});
