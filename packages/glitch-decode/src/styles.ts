import { CHROMA_CHARSET, MIXED_CHARSET } from "./charsets.ts";
import type { RollLook } from "./engine.ts";

export type DecodeStyleId = "chroma" | "cyberpunk" | "classic" | "terminal" | "soft" | "typewriter";

export type StyleMode = "chroma" | "bars" | "glyphs" | "soft" | "typewriter";

export const DEFAULT_STYLE: DecodeStyleId = "chroma";

export type StylePreset = {
  id: DecodeStyleId;
  label: string;
  /** Swatch colors, in order. Highlight blocks and bars use these exact values. */
  palette: readonly string[];
  /** Foreground for a highlight block filled with the matching palette color. */
  foregrounds: readonly string[];
  /** Glyph tints. Empty when the style does not recolor loose glyphs. */
  tints: readonly string[];
  mode: StyleMode;
  charset: string;
  scrambleWidth: number;
  glow: number;
  highlightChance: number;
  realBias: number;
  leadingHot: number;
  leadingBlock: boolean;
  /** Hairline slices across the scramble. */
  lines: boolean;
  /** Occasional sideways split of a line. */
  splitGlitch: boolean;
};

/**
 * Sampled from the reference clip: the left fringe, the right fringe, then the
 * white core they split away from. The first two also color the flat blocks.
 */
export const CHROMA_PALETTE = ["#d2fc36", "#8a5afc", "#e4e4e4"] as const;

/**
 * Cool tint measured on the clip's highlight edges sits near #c5d6d6.
 * The cyan swatch is that same hue, deepened so a bar reads on the dark card.
 * The clip also blooms yellow-green (#d3f84f) and a purple-blue (#734fc5);
 * Cyberpunk leaves both out.
 */
export const CYBERPUNK_PALETTE = ["#2c2c31", "#8a8a90", "#243e78", "#7ec8d2"] as const;

const CLASSIC_PALETTE = ["#e4ff3a", "#ff4ec8", "#7dff6b", "#f7f7f7", "#3c3c3c"] as const;
const TERMINAL_PALETTE = ["#07140d", "#163d28", "#1f8f4e", "#b6ff9a"] as const;
const SOFT_PALETTE = ["#f7f7f5", "#c8c8c8", "#8e8e8e"] as const;
const TYPEWRITER_PALETTE = ["#ececec", "#5c5c60"] as const;

export const DECODE_STYLES: Record<DecodeStyleId, StylePreset> = {
  chroma: {
    id: "chroma",
    label: "Chroma split",
    palette: CHROMA_PALETTE,
    foregrounds: ["#1a1a1a", "#f4f4f4", "#1a1a1a"],
    tints: [],
    mode: "chroma",
    charset: CHROMA_CHARSET,
    scrambleWidth: 26,
    glow: 0,
    highlightChance: 0,
    realBias: 0,
    leadingHot: 0,
    leadingBlock: false,
    lines: false,
    splitGlitch: true,
  },
  cyberpunk: {
    id: "cyberpunk",
    label: "Cyberpunk glitch",
    palette: CYBERPUNK_PALETTE,
    foregrounds: ["#e6e6e4", "#141416", "#e7eef8", "#102226"],
    tints: ["#d7e6e8", "#e4e4e2"],
    mode: "bars",
    charset: MIXED_CHARSET,
    scrambleWidth: 9,
    glow: 0.8,
    highlightChance: 0.2,
    realBias: 0.26,
    leadingHot: 0.42,
    leadingBlock: true,
    lines: true,
    splitGlitch: true,
  },
  classic: {
    id: "classic",
    label: "Scramble (classic)",
    palette: CLASSIC_PALETTE,
    foregrounds: ["#1a1a1a", "#1a1014", "#10210e", "#1a1a1a", "#f3f3f3"],
    tints: ["#e9ff6a", "#ff8adf", "#ffffff", "#b6ff7a"],
    mode: "glyphs",
    charset: MIXED_CHARSET,
    scrambleWidth: 8,
    glow: 0.85,
    highlightChance: 0.3,
    realBias: 0.34,
    leadingHot: 0.62,
    leadingBlock: true,
    lines: false,
    splitGlitch: false,
  },
  terminal: {
    id: "terminal",
    label: "Terminal",
    palette: TERMINAL_PALETTE,
    foregrounds: ["#b6ff9a", "#d8ffe4", "#04140c", "#04140c"],
    tints: ["#8dffb0", "#d8ffe4"],
    mode: "bars",
    charset: "01█▓░#",
    scrambleWidth: 10,
    glow: 0.7,
    highlightChance: 0.22,
    realBias: 0.08,
    leadingHot: 0.4,
    leadingBlock: false,
    lines: false,
    splitGlitch: false,
  },
  soft: {
    id: "soft",
    label: "Soft blur",
    palette: SOFT_PALETTE,
    foregrounds: ["#1a1a1a", "#1a1a1a", "#1a1a1a"],
    tints: [],
    mode: "soft",
    charset: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    scrambleWidth: 12,
    glow: 0.4,
    highlightChance: 0,
    realBias: 1,
    leadingHot: 0,
    leadingBlock: false,
    lines: false,
    splitGlitch: false,
  },
  typewriter: {
    id: "typewriter",
    label: "Typewriter",
    palette: TYPEWRITER_PALETTE,
    foregrounds: ["#1a1a1a", "#f4f4f4"],
    tints: [],
    mode: "typewriter",
    charset: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    scrambleWidth: 1,
    glow: 0.15,
    highlightChance: 0,
    realBias: 1,
    leadingHot: 0,
    leadingBlock: false,
    lines: false,
    splitGlitch: false,
  },
};

export const DECODE_STYLE_ORDER: readonly DecodeStyleId[] = [
  "chroma",
  "cyberpunk",
  "classic",
  "terminal",
  "soft",
  "typewriter",
];

export function lookFor(preset: StylePreset): RollLook {
  return {
    highlights: preset.palette.map((bg, index) => ({
      bg,
      fg: preset.foregrounds[index] ?? "#111111",
    })),
    tints: [...preset.tints],
    realBias: preset.realBias,
    leadingHot: preset.leadingHot,
    leadingBlock: preset.leadingBlock,
  };
}
