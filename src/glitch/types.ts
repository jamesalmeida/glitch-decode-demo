import type { DecodeStyleId } from "./styles.ts";

export type GlitchDecodeOptions = {
  /** Named preset. Chroma split is the default. */
  style?: DecodeStyleId;
  /** Thin palette lines across the scramble. Defaults from the style preset. */
  lines?: boolean;
  /** Occasional sideways tear through a line. Defaults from the style preset. */
  splitGlitch?: boolean;
  /** Milliseconds between revealing the next character. Default 16. */
  charIntervalMs?: number;
  /** How many leading characters stay in the scramble. Default comes from the style preset. */
  scrambleWidth?: number;
  /** Milliseconds between scramble re-rolls. Default 40. */
  scrambleIntervalMs?: number;
  /** Glyphs used while a character is still scrambling. */
  charset?: string;
  /** Chance a scramble cell gets a color block on each roll. Default 0.3. */
  highlightChance?: number;
  /** Skip the scramble. Defaults to the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean;
  /** Set true once the upstream stream has emitted its last character. */
  streamComplete?: boolean;
  /** Change this to restart the reveal from the first character. */
  resetKey?: string | number;
};
