import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createDecoder } from "./decoder.ts";
import { toPlainText, type GlitchSegment, type GlitchSlice } from "./engine.ts";
import type { DecoderOptions, GlitchDecodeOptions } from "./types.ts";
import { useIsomorphicLayoutEffect } from "./useIsomorphicLayoutEffect.ts";

export type GlitchDecodeState = {
  segments: GlitchSegment[];
  slices: GlitchSlice[];
  /** True once the scramble has cleared after the stream finishes. */
  settled: boolean;
  /** Source with chip markers replaced by their labels. */
  plainText: string;
  /** Finished prose so far, for assistive tech while the edge is still scrambling. */
  settledText: string;
  /** Characters revealed so far. */
  revealed: number;
  /** Characters received so far. */
  total: number;
  reducedMotion: boolean;
};

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeToMotion(onChange: () => void): () => void {
  const media = window.matchMedia?.(MOTION_QUERY);
  media?.addEventListener("change", onChange);
  return () => media?.removeEventListener("change", onChange);
}

const motionSnapshot = () => window.matchMedia?.(MOTION_QUERY).matches ?? false;
const serverMotionSnapshot = () => false;

function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribeToMotion, motionSnapshot, serverMotionSnapshot);
}

function toDecoderOptions(options: GlitchDecodeOptions, reducedMotion: boolean): DecoderOptions {
  return {
    variant: options.variant,
    lines: options.lines,
    charIntervalMs: options.charIntervalMs,
    scrambleWidth: options.scrambleWidth,
    scrambleIntervalMs: options.scrambleIntervalMs,
    charset: options.charset,
    highlightChance: options.highlightChance,
    reducedMotion,
    streamComplete: options.streamComplete,
    animate: options.animate,
    maxLagMs: options.maxLagMs,
    chips: options.chips,
    seed: options.seed,
  };
}

/**
 * Reveal `text` one character at a time. The last `scrambleWidth` characters
 * stay in a re-rolling scramble until the stream is complete and the tail
 * catches up. The cursor never moves past the characters received so far.
 */
export function useGlitchDecode(text: string, options: GlitchDecodeOptions = {}): GlitchDecodeState {
  const systemReduced = useSystemReducedMotion();
  const reducedMotion = options.reducedMotion ?? systemReduced;
  const resetKey = options.resetKey ?? 0;
  const decoderOptions = toDecoderOptions(options, reducedMotion);

  const [decoder] = useState(() => createDecoder({ ...decoderOptions, text }));
  const lastResetKey = useRef(resetKey);

  useIsomorphicLayoutEffect(() => {
    if (lastResetKey.current !== resetKey) {
      lastResetKey.current = resetKey;
      decoder.setOptions(decoderOptions);
      decoder.reset(text);
    } else {
      decoder.update(text, decoderOptions);
    }
  });

  useEffect(() => {
    decoder.start();
    return () => decoder.stop();
  }, [decoder]);

  const snapshot = useSyncExternalStore(decoder.subscribe, decoder.getSnapshot, decoder.getSnapshot);

  const onSettled = useRef(options.onSettled);
  useIsomorphicLayoutEffect(() => {
    onSettled.current = options.onSettled;
  });
  const wasSettled = useRef(snapshot.settled);
  useEffect(() => {
    if (snapshot.settled && !wasSettled.current) onSettled.current?.();
    wasSettled.current = snapshot.settled;
  }, [snapshot.settled]);

  const chips = options.chips;
  const plainText = useMemo(() => toPlainText(text, chips), [text, chips]);

  return {
    segments: snapshot.segments,
    slices: snapshot.slices,
    settled: snapshot.settled,
    plainText,
    settledText: snapshot.settled ? plainText : snapshot.settledText,
    revealed: snapshot.revealed,
    total: snapshot.total,
    reducedMotion,
  };
}
