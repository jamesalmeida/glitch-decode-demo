import { CHROMA_CHARSET, MIXED_CHARSET } from "./charsets.ts";
import type { RollLook } from "./engine.ts";

export type DecodeStyleId = "chroma" | "cyberpunk" | "classic" | "terminal" | "soft" | "typewriter";

export type StyleMode = "chroma" | "bars" | "glyphs" | "soft" | "typewriter";

export const DEFAULT_STYLE: DecodeStyleId = "chroma";

export type ColorScheme = "dark" | "light";

/** The parts of a preset that change on a light background. */
export type PresetColors = {
  palette: readonly string[];
  foregrounds: readonly string[];
  tints: readonly string[];
  glowColors?: readonly [string, string];
};

export type StylePreset = {
  /** One of the built-in ids, or your own for a custom preset. */
  id: DecodeStyleId | (string & {});
  label: string;
  /** Swatch colors, in order. Highlight blocks and bars use these exact values. */
  palette: readonly string[];
  /** Foreground for a highlight block filled with the matching palette color. */
  foregrounds: readonly string[];
  /** Glyph tints. Empty when the style does not recolor loose glyphs. */
  tints: readonly string[];
  mode: StyleMode;
  charset: string;
  /** Milliseconds between revealing the next character. */
  charIntervalMs: number;
  scrambleWidth: number;
  /** Milliseconds between scramble re-rolls. */
  scrambleIntervalMs: number;
  glow: number;
  highlightChance: number;
  realBias: number;
  leadingHot: number;
  leadingBlock: boolean;
  /** Hairline slices across the scramble. */
  lines: boolean;
  /** Occasional sideways split of a line. */
  splitGlitch: boolean;
  /** Near and far bloom colors. */
  glowColors?: readonly [string, string];
  /** Colors for a light background. Without it, the dark ones are used. */
  light?: PresetColors;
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
    // Tuned frame by frame against the reference clip, and the lifetime of a character comes from it.
    charIntervalMs: 11,
    scrambleWidth: 26,
    scrambleIntervalMs: 50,
    glow: 0,
    highlightChance: 0,
    realBias: 0,
    leadingHot: 0,
    leadingBlock: false,
    lines: false,
    splitGlitch: true,
    light: { palette: ["#5f8a00", "#6a3df0", "#1a1a1a"], foregrounds: ["#f4f4f4", "#f4f4f4", "#f4f4f4"], tints: [] },
  },
  cyberpunk: {
    id: "cyberpunk",
    label: "Cyberpunk glitch",
    palette: CYBERPUNK_PALETTE,
    foregrounds: ["#e6e6e4", "#141416", "#e7eef8", "#102226"],
    tints: ["#d7e6e8", "#e4e4e2"],
    mode: "bars",
    charset: MIXED_CHARSET,
    charIntervalMs: 16,
    scrambleWidth: 9,
    scrambleIntervalMs: 40,
    glow: 0.8,
    highlightChance: 0.2,
    realBias: 0.26,
    leadingHot: 0.42,
    leadingBlock: true,
    lines: true,
    splitGlitch: true,
    glowColors: ["#7ec8d2", "#8a8a90"],
    light: {
      palette: ["#d4d4da", "#6b6b72", "#2f4f94", "#1f7f8c"],
      foregrounds: ["#1a1a1c", "#f4f4f6", "#eef2fa", "#f0fafb"],
      tints: ["#2a3f44", "#33363a"],
      glowColors: ["#1f7f8c", "#6b6b72"],
    },
  },
  classic: {
    id: "classic",
    label: "Scramble (classic)",
    palette: CLASSIC_PALETTE,
    foregrounds: ["#1a1a1a", "#1a1014", "#10210e", "#1a1a1a", "#f3f3f3"],
    tints: ["#e9ff6a", "#ff8adf", "#ffffff", "#b6ff7a"],
    mode: "glyphs",
    charset: MIXED_CHARSET,
    charIntervalMs: 16,
    scrambleWidth: 8,
    scrambleIntervalMs: 40,
    glow: 0.85,
    highlightChance: 0.3,
    realBias: 0.34,
    leadingHot: 0.62,
    leadingBlock: true,
    lines: false,
    splitGlitch: false,
    glowColors: ["#fff6c2", "#ffffff"],
    light: {
      palette: ["#8a9a00", "#c2188f", "#1f8f2e", "#1a1a1a", "#d8d8d8"],
      foregrounds: ["#ffffff", "#ffffff", "#ffffff", "#ffffff", "#1a1a1a"],
      tints: ["#6a7a00", "#b0107f", "#1a1a1a", "#2a7a1a"],
      glowColors: ["#8a9a00", "#c2188f"],
    },
  },
  terminal: {
    id: "terminal",
    label: "Terminal",
    palette: TERMINAL_PALETTE,
    foregrounds: ["#b6ff9a", "#d8ffe4", "#04140c", "#04140c"],
    tints: ["#8dffb0", "#d8ffe4"],
    mode: "bars",
    charset: "01█▓░#",
    charIntervalMs: 16,
    scrambleWidth: 10,
    scrambleIntervalMs: 40,
    glow: 0.7,
    highlightChance: 0.22,
    realBias: 0.08,
    leadingHot: 0.4,
    leadingBlock: false,
    lines: false,
    splitGlitch: false,
    glowColors: ["#1f8f4e", "#b6ff9a"],
    light: {
      palette: ["#e4f4ea", "#b4dcc4", "#1f8f4e", "#0a5c2e"],
      foregrounds: ["#0a3d20", "#0a3d20", "#f2fff6", "#f2fff6"],
      tints: ["#0f6b38", "#0a3d20"],
      glowColors: ["#1f8f4e", "#0a5c2e"],
    },
  },
  soft: {
    id: "soft",
    label: "Soft blur",
    palette: SOFT_PALETTE,
    foregrounds: ["#1a1a1a", "#1a1a1a", "#1a1a1a"],
    tints: [],
    mode: "soft",
    charset: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    charIntervalMs: 16,
    scrambleWidth: 12,
    scrambleIntervalMs: 40,
    glow: 0.4,
    highlightChance: 0,
    realBias: 1,
    leadingHot: 0,
    leadingBlock: false,
    lines: false,
    splitGlitch: false,
    light: { palette: ["#1a1a1a", "#555555", "#8e8e8e"], foregrounds: ["#f4f4f4", "#f4f4f4", "#1a1a1a"], tints: [] },
  },
  typewriter: {
    id: "typewriter",
    label: "Typewriter",
    palette: TYPEWRITER_PALETTE,
    foregrounds: ["#1a1a1a", "#f4f4f4"],
    tints: [],
    mode: "typewriter",
    charset: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    charIntervalMs: 16,
    scrambleWidth: 1,
    scrambleIntervalMs: 40,
    glow: 0.15,
    highlightChance: 0,
    realBias: 1,
    leadingHot: 0,
    leadingBlock: false,
    lines: false,
    splitGlitch: false,
    light: { palette: ["#1a1a1a", "#9a9aa0"], foregrounds: ["#f4f4f4", "#1a1a1a"], tints: [] },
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

function isPreset(value: unknown): value is StylePreset {
  return typeof value === "object" && value !== null && "mode" in value;
}

/** Turn a preset id or object into a preset. Anything unusable falls back to the default style. */
export function resolvePreset(variant: DecodeStyleId | StylePreset | undefined): StylePreset {
  if (isPreset(variant)) return variant;
  if (variant === undefined) return DECODE_STYLES[DEFAULT_STYLE];
  const preset = DECODE_STYLES[variant];
  if (preset) return preset;
  warnOnce(`Unknown variant "${String(variant)}". Falling back to "${DEFAULT_STYLE}".`);
  return DECODE_STYLES[DEFAULT_STYLE];
}

/** The preset as it will actually be drawn, with the color scheme and any palette override applied. */
export function resolveLook(
  variant: DecodeStyleId | StylePreset | undefined,
  scheme: ColorScheme = "dark",
  palette?: readonly string[],
): StylePreset {
  const preset = resolvePreset(variant);
  const colors = scheme === "light" ? preset.light : undefined;
  if (!colors && !palette) return preset;
  return { ...preset, ...colors, ...(palette ? { palette } : null) };
}

export type DecodeStyleOverrides = Partial<Omit<StylePreset, "id" | "mode">> & {
  /** The built-in preset to start from. */
  extends: DecodeStyleId;
  /** Defaults to the label, or to the preset it extends. */
  id?: string;
};

/** Build a preset from an existing one, keeping its mode and timing unless you change them. */
export function defineDecodeStyle({ extends: base, id, ...overrides }: DecodeStyleOverrides): StylePreset {
  const preset = DECODE_STYLES[base];
  return {
    ...preset,
    ...overrides,
    id: id ?? overrides.label?.toLowerCase().replace(/\W+/g, "-") ?? base,
    // Colors that are not overridden still come from the base, but a new palette replaces its light one too.
    light: overrides.palette && !overrides.light ? undefined : (overrides.light ?? preset.light),
  };
}

const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[glitch-decode] ${message}`);
}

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
