import type { ChipData } from "./engine.ts";
import type { DecodeStyleId, StylePreset } from "./styles.ts";

/** Options the reveal itself understands. They work the same with or without React. */
export type DecoderOptions = {
  /** A preset id or your own preset object. Chroma split is the default. */
  variant?: DecodeStyleId | StylePreset;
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
};

export type GlitchDecodeOptions = DecoderOptions & {
  /** Change this to restart the reveal from the first character. */
  resetKey?: string | number;
  /** Fires once the scramble has cleared after `streamComplete`, and once per `resetKey`. */
  onSettled?: () => void;
};
