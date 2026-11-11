import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

const { resolve } = viteConfig;

export default mergeConfig(
  { resolve },
  defineConfig({
    test: {
      projects: [
        {
          resolve,
          test: {
            name: "core",
            environment: "node",
            include: ["packages/glitch-decode/src/**/*.test.ts", "src/**/*.test.ts"],
          },
        },
        {
          resolve,
          test: {
            name: "react",
            environment: "jsdom",
            include: ["packages/glitch-decode/src/**/*.test.tsx"],
          },
        },
      ],
    },
  }),
);
