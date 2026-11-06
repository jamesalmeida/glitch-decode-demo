import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createDecoder, type Decoder } from "./decoder.ts";
import { toPlainText, type GlitchSegment, type GlitchSlice } from "./engine.ts";
import { resolveLook, type ColorScheme, type StylePreset } from "./styles.ts";
import type { DecoderOptions, GlitchDecodeOptions, GlitchProgress } from "./types.ts";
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
  /** The preset in use, with `colorScheme` and `palette` applied. */
  preset: StylePreset;
  /** For `skip`, `replay`, and streaming with `append`. */
  decoder: Decoder;
};

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeTo(query: string) {
  return (onChange: () => void) => {
    const media = window.matchMedia?.(query);
    media?.addEventListener("change", onChange);
    return () => media?.removeEventListener("change", onChange);
  };
}

const subscribeToMotion = subscribeTo(MOTION_QUERY);
const subscribeToScheme = subscribeTo(DARK_QUERY);
const motionSnapshot = () => window.matchMedia?.(MOTION_QUERY).matches ?? false;
const darkSnapshot = () => window.matchMedia?.(DARK_QUERY).matches ?? true;
const serverMotionSnapshot = () => false;
const serverDarkSnapshot = () => true;

function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribeToMotion, motionSnapshot, serverMotionSnapshot);
}

function useResolvedScheme(scheme: ColorScheme | "auto" | undefined): ColorScheme {
  const systemDark = useSyncExternalStore(subscribeToScheme, darkSnapshot, serverDarkSnapshot);
  if (scheme === "auto") return systemDark ? "dark" : "light";
  return scheme ?? "dark";
}

function toDecoderOptions(options: GlitchDecodeOptions, reducedMotion: boolean, colorScheme: ColorScheme): DecoderOptions {
  return {
    variant: options.variant,
    colorScheme,
    palette: options.palette,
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
    sparks: options.sparks,
  };
}

/**
 * Reveal `text` one character at a time. The last `scrambleWidth` characters
 * stay in a re-rolling scramble until the stream is complete and the tail
 * catches up. The cursor never moves past the characters received so far.
 */
export function useGlitchDecode(text: string | undefined, options: GlitchDecodeOptions = {}): GlitchDecodeState {
  const systemReduced = useSystemReducedMotion();
  const reducedMotion = options.reducedMotion ?? systemReduced;
  const colorScheme = useResolvedScheme(options.colorScheme);
  const resetKey = options.resetKey ?? 0;
  const decoderOptions = toDecoderOptions(options, reducedMotion, colorScheme);
  const controlled = text !== undefined;
  // Uncontrolled replies end through `finish()`, which an unset prop must not undo.
  if (!controlled && options.streamComplete === undefined) delete decoderOptions.streamComplete;

  const [decoder] = useState(() => createDecoder({ ...decoderOptions, text }));
  const lastResetKey = useRef(resetKey);

  useIsomorphicLayoutEffect(() => {
    if (lastResetKey.current !== resetKey) {
      lastResetKey.current = resetKey;
      decoder.setOptions(decoderOptions);
      decoder.reset(text ?? "");
    } else if (controlled) {
      decoder.update(text, decoderOptions);
    } else {
      decoder.setOptions(decoderOptions);
    }
  });

  useEffect(() => {
    decoder.start();
    return () => decoder.stop();
  }, [decoder]);

  const snapshot = useSyncExternalStore(decoder.subscribe, decoder.getSnapshot, decoder.getSnapshot);

  const callbacks = useRef({ onSettled: options.onSettled, onProgress: options.onProgress });
  useIsomorphicLayoutEffect(() => {
    callbacks.current = { onSettled: options.onSettled, onProgress: options.onProgress };
  });

  const wasSettled = useRef(snapshot.settled);
  useEffect(() => {
    if (snapshot.settled && !wasSettled.current) callbacks.current.onSettled?.();
    wasSettled.current = snapshot.settled;
  }, [snapshot.settled]);

  // After layout, so reading `scrollHeight` inside the callback is accurate.
  const { revealed, total, settled } = snapshot;
  const lastProgress = useRef<GlitchProgress>({ revealed, total, settled });
  useIsomorphicLayoutEffect(() => {
    const last = lastProgress.current;
    if (last.revealed === revealed && last.settled === settled) return;
    lastProgress.current = { revealed, total, settled };
    callbacks.current.onProgress?.(lastProgress.current);
  }, [revealed, total, settled]);

  const chips = options.chips;
  const source = text ?? decoder.getText();
  const plainText = useMemo(() => toPlainText(source, chips), [source, chips]);
  const preset = useMemo(
    () => resolveLook(options.variant, colorScheme, options.palette),
    [options.variant, colorScheme, options.palette],
  );

  return {
    segments: snapshot.segments,
    slices: snapshot.slices,
    settled,
    plainText,
    settledText: settled ? plainText : snapshot.settledText,
    revealed,
    total,
    reducedMotion,
    preset,
    decoder,
  };
}
