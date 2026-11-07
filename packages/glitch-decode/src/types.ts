import type { ChipData } from "./engine.ts";
import type { ColorScheme, DecodeStyleId, StylePreset } from "./styles.ts";

/** Options the reveal itself understands. They work the same with or without React. */
export type DecoderOptions = {
  /** A preset id or your own preset object. Chroma split is the default. */
  variant?: DecodeStyleId | StylePreset;
  /** Which palette to use. Dark is the default. The text itself follows the host's color either way. */
  colorScheme?: ColorScheme;
  /** Replace the preset's palette, which colors fringes, flat blocks, and bars. */
  palette?: readonly string[];
  /** Thin palette lines across the scramble, in styles with bars. Default comes from the preset. */
  lines?: boolean;
  /** Milliseconds between revealing the next character. Default comes from the preset. */
  charIntervalMs?: number;
  /** How many leading characters stay in the scramble. In Chroma split this sets how long a character stays live. Default comes from the preset. */
  scrambleWidth?: number;
  /** Milliseconds between scramble re-rolls. No visible effect in Soft blur and Typewriter. Default comes from the preset. */
  scrambleIntervalMs?: number;
  /** Glyphs used while a character is still scrambling. Ignored by Soft blur and Typewriter. Default comes from the preset. */
  charset?: string;
  /** Chance a scramble cell gets a color block on each roll. Only styles with blocks use it. Default comes from the preset. */
  highlightChance?: number;
  /** Skip the scramble. The React hook defaults this to the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean;
  /** Set true once the upstream stream has emitted its last character, including after an error or abort. */
  streamComplete?: boolean;
  /**
   * Set false for text that is already finished, such as chat history. It shows
   * at once, reports settled, and costs nothing per frame. `onSettled` does not
   * fire, because nothing played. Flipping from true to false mid-run jumps to the end.
   */
  animate?: boolean;
  /** The longest the reveal may trail the text, in milliseconds. Default 1500. `Infinity` keeps a fixed speed. */
  maxLagMs?: number;
  /** `false` treats `{{…}}` markers as plain text. An array adds chips that are not in the string. */
  chips?: boolean | readonly ChipData[];
  /** Makes every random choice repeatable. `resetKey` restarts the same sequence. */
  seed?: number;
  /** Let finished characters flare back up in Chroma split. Default true. */
  sparks?: boolean;
  /**
   * 0 to 1, for a calmer effect. It scales the scramble, sparks, tears, hairlines,
   * and glow together. 0 is a plain reveal, and 1, the default, is the full look.
   */
  intensity?: number;
  /**
   * What happens when `text` stops being an extension of what came before.
   * `reveal` rewinds to the shared start and reveals the rest again. `morph`
   * scrambles the old tail straight into the new one, which suits status labels.
   * With `morph`, `streamComplete` defaults to true.
   */
  transition?: "reveal" | "morph";
  /** Scramble this in place until the first text arrives, or `true` for a row of noise with no words. */
  placeholder?: string | boolean;
  /** Dissolve the text back into noise, in at most 400 ms. */
  exiting?: boolean;
  /** Keep space for text that has not been revealed yet, so nothing around it moves. */
  reserveSpace?: boolean;
  /** Character positions where a segment must end, for rendering one reply across several elements. */
  breaks?: readonly number[];
};

/** Where a reply is in its life. */
export type DecodePhase = "waiting" | "decoding" | "settled" | "exiting" | "gone";

export type GlitchTrigger = "mount" | "inView" | "hover" | "manual";

export type GlitchProgress = {
  /** Characters revealed so far. */
  revealed: number;
  /** Characters received so far. */
  total: number;
  settled: boolean;
};

export type GlitchDecodeOptions = Omit<DecoderOptions, "colorScheme"> & {
  /** Which palette to use. `auto` follows `prefers-color-scheme`. Dark is the default. */
  colorScheme?: ColorScheme | "auto";
  /** Change this to restart the reveal from the first character. */
  resetKey?: string | number;
  /** Fires once per run, when the scramble has cleared or `skip()` ended it. Not called when nothing played. */
  onSettled?: () => void;
  /**
   * When to play. `mount` plays at once. `inView` plays the first time it enters
   * the viewport, `hover` on pointer enter and on focus, and `manual` when you
   * call `replay()`. Until then the full text shows, and `streamComplete` defaults to true.
   */
  trigger?: GlitchTrigger;
  /** Fires once when `exiting` has finished. */
  onExited?: () => void;
  /** Fires after layout when the reveal moves, at most once a frame. Use it to keep a chat scrolled. */
  onProgress?: (progress: GlitchProgress) => void;
};
