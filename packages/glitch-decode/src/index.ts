export { GlitchDecodeText } from "./GlitchDecodeText.tsx";
export type { GlitchDecodeTextProps } from "./GlitchDecodeText.tsx";
export { useGlitchDecode } from "./useGlitchDecode.ts";
export type { GlitchDecodeState } from "./useGlitchDecode.ts";
export type { DecoderOptions, GlitchDecodeOptions } from "./types.ts";
export { createDecoder, DEFAULT_MAX_LAG_MS } from "./decoder.ts";
export type { Decoder, DecoderSnapshot, Scheduler } from "./decoder.ts";
export { DEFAULT_CHARSET, toPlainText } from "./engine.ts";
export type { Cell, ChipData, GlitchSegment, GlitchSlice, Highlight } from "./engine.ts";
export type { ChipPhase } from "./chroma.ts";
export { CHARSET_PRESETS, CHROMA_CHARSET, MIXED_CHARSET, unionCharsets } from "./charsets.ts";
export {
  CHROMA_PALETTE,
  CYBERPUNK_PALETTE,
  DECODE_STYLES,
  DECODE_STYLE_ORDER,
  DEFAULT_STYLE,
  resolvePreset,
} from "./styles.ts";
export type { DecodeStyleId, StylePreset } from "./styles.ts";
