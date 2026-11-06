export { GlitchDecodeText } from "./GlitchDecodeText.tsx";
export type { GlitchDecodeHandle, GlitchDecodeTextProps } from "./GlitchDecodeText.tsx";
export { GlitchPaint } from "./paint/GlitchPaint.tsx";
export type { GlitchPaintProps } from "./paint/GlitchPaint.tsx";
export { GlitchText } from "./paint/GlitchText.tsx";
export type { ChipRenderContext, GlitchTextProps, RenderChip } from "./paint/GlitchText.tsx";
export { useCellBoxes } from "./paint/useCellBoxes.ts";
export type { CellBoxes } from "./paint/useCellBoxes.ts";
export { useLineTear } from "./paint/useLineTear.ts";
export type { LineTearOptions } from "./paint/useLineTear.ts";
export type { Box, SplitBand, SplitKind } from "./paint/geometry.ts";
export { bandClip, clipOutBands } from "./paint/geometry.ts";
export type { AnnounceMode } from "./useAnnouncer.ts";
export { useGlitchDecode } from "./useGlitchDecode.ts";
export type { GlitchDecodeState } from "./useGlitchDecode.ts";
export type { DecodePhase, DecoderOptions, GlitchDecodeOptions, GlitchProgress, GlitchTrigger } from "./types.ts";
export { createDecoder, DEFAULT_MAX_LAG_MS } from "./decoder.ts";
export { mulberry32 } from "./random.ts";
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
  defineDecodeStyle,
  resolveLook,
  resolvePreset,
  scaleForIntensity,
} from "./styles.ts";
export type {
  ColorScheme,
  DecodeStyleId,
  DecodeStyleOverrides,
  IntensityTuning,
  PresetColors,
  StyleMode,
  StylePreset,
} from "./styles.ts";
