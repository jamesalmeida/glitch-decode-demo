"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CHAR_INTERVAL_MS,
  DEFAULT_SCRAMBLE_INTERVAL_MS,
  buildFrame,
  caretSlice,
  countChars,
  isSettled,
  parsePieces,
  plainCells,
  sanitizeCharset,
  scrambleSlice,
  shiftSlices,
  slideCells,
  softCells,
  splitUnits,
  stepSlices,
  toPlainText,
  windowShift,
  type Cell,
  type GlitchSegment,
  type GlitchSlice,
} from "./engine.ts";
import { DECODE_STYLES, lookFor, type DecodeStyleId } from "./styles.ts";
import type { GlitchDecodeOptions } from "./types.ts";

export type GlitchDecodeState = {
  segments: GlitchSegment[];
  slices: GlitchSlice[];
  /** True once the scramble has cleared after the stream finishes. */
  settled: boolean;
  /** Source with chip markers replaced by their labels. */
  plainText: string;
  /** Settled prose only, for assistive tech while the edge is still scrambling. */
  settledText: string;
  reducedMotion: boolean;
};

type Snapshot = {
  resetKey: string | number;
  cursor: number;
  cells: Cell[];
  slices: GlitchSlice[];
};

function useSystemReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined") return false;
    return (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.classList.contains("reduce-motion")
    );
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return reduced;
}

function settledPlain(segments: GlitchSegment[]): string {
  let out = "";
  for (const segment of segments) {
    if (segment.type === "text") out += segment.text;
    else if (segment.type === "chip") out += segment.label;
  }
  return out;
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
  const pieces = useMemo(() => parsePieces(text), [text]);
  const piecesRef = useRef(pieces);
  const style: DecodeStyleId = options.style ?? "cyberpunk";
  const preset = DECODE_STYLES[style];
  const optionsRef = useRef({
    charIntervalMs: options.charIntervalMs ?? DEFAULT_CHAR_INTERVAL_MS,
    scrambleWidth: options.scrambleWidth ?? preset.scrambleWidth,
    scrambleIntervalMs: options.scrambleIntervalMs ?? DEFAULT_SCRAMBLE_INTERVAL_MS,
    charset: sanitizeCharset(options.charset ?? preset.charset),
    highlightChance: options.highlightChance ?? preset.highlightChance,
    streamComplete: options.streamComplete ?? false,
    reducedMotion,
    style,
    lines: options.lines ?? preset.lines,
  });

  useLayoutEffect(() => {
    const active = DECODE_STYLES[options.style ?? "cyberpunk"];
    piecesRef.current = pieces;
    optionsRef.current = {
      charIntervalMs: options.charIntervalMs ?? DEFAULT_CHAR_INTERVAL_MS,
      scrambleWidth: options.scrambleWidth ?? active.scrambleWidth,
      scrambleIntervalMs: options.scrambleIntervalMs ?? DEFAULT_SCRAMBLE_INTERVAL_MS,
      charset: sanitizeCharset(options.charset ?? active.charset),
      highlightChance: options.highlightChance ?? active.highlightChance,
      streamComplete: options.streamComplete ?? false,
      reducedMotion,
      style: active.id,
      lines: options.lines ?? active.lines,
    };
  });

  const cursorRef = useRef(0);
  const cellsRef = useRef<Cell[]>([]);
  const slicesRef = useRef<GlitchSlice[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>({ resetKey, cursor: 0, cells: [], slices: [] });

  if (snapshot.resetKey !== resetKey) {
    setSnapshot({ resetKey, cursor: 0, cells: [], slices: [] });
  }

  useEffect(() => {
    const signal = { stop: false };
    cursorRef.current = 0;
    cellsRef.current = [];
    slicesRef.current = [];

    const clock = { last: performance.now(), revealAcc: 0, rollAcc: 0, frame: 0 };

    const tick = (now: number) => {
      if (signal.stop) return;
      const dt = Math.min(48, now - clock.last);
      clock.last = now;
      const current = optionsRef.current;
      const source = piecesRef.current;
      const total = countChars(source);
      const width = Math.max(0, current.scrambleWidth);
      const cap = current.reducedMotion || !current.streamComplete ? total : total + width;
      let cursor = cursorRef.current;
      let cursorChanged = false;

      if (current.reducedMotion) {
        if (cursor !== total) {
          cursor = total;
          cursorChanged = true;
        }
        clock.revealAcc = 0;
      } else {
        clock.revealAcc += dt;
        const interval = Math.max(4, current.charIntervalMs);
        let steps = 0;
        while (clock.revealAcc >= interval && cursor < cap && steps < 3) {
          clock.revealAcc -= interval;
          cursor += 1;
          steps += 1;
        }
        if (cursor >= cap) clock.revealAcc = 0;
        if (steps > 0) cursorChanged = true;
      }

      clock.rollAcc += dt;
      const rollEvery = Math.max(16, current.scrambleIntervalMs);
      const forceRoll = clock.rollAcc >= rollEvery;
      if (forceRoll) clock.rollAcc = 0;

      const active = DECODE_STYLES[current.style];
      const look = lookFor(active);
      let cells = cellsRef.current;
      let slices = slicesRef.current;
      if (current.reducedMotion) {
        if (cells.length > 0) cells = [];
        if (slices.length > 0) slices = [];
      } else if (cursorChanged || forceRoll) {
        const chars = splitUnits(scrambleSlice(source, cursor, width, current.streamComplete));
        const prevReals = cellsRef.current.map((cell) => cell.real).join("");
        const shift = windowShift(prevReals, chars.join(""));
        if (active.mode === "soft") {
          cells = softCells(chars);
          slices = [];
        } else if (active.mode === "typewriter") {
          cells = plainCells(chars);
          const caret = active.palette[active.palette.length - 1] ?? "#5c5c60";
          slices = chars.length > 0 ? [caretSlice(chars.length - 1, caret)] : [];
        } else {
          cells =
            chars.length === 0
              ? []
              : slideCells(cellsRef.current, chars, current.charset, current.highlightChance, forceRoll, look);
          if (active.mode === "bars" && current.lines && !current.reducedMotion) {
            const shifted = shiftSlices(slicesRef.current, shift, chars.length);
            slices =
              chars.length === 0
                ? []
                : forceRoll || shifted.length === 0
                  ? stepSlices(shifted, chars.length, active.palette)
                  : shifted;
          } else {
            slices = [];
          }
        }
      }

      if (cursorChanged || cells !== cellsRef.current || slices !== slicesRef.current) {
        cursorRef.current = cursor;
        cellsRef.current = cells;
        slicesRef.current = slices;
        const key = resetKey;
        setSnapshot((prev) => {
          if (signal.stop || prev.resetKey !== key) return prev;
          return { resetKey: key, cursor, cells, slices };
        });
      }

      clock.frame = requestAnimationFrame(tick);
    };

    clock.frame = requestAnimationFrame(tick);
    return () => {
      signal.stop = true;
      cancelAnimationFrame(clock.frame);
    };
  }, [resetKey]);

  const width = options.scrambleWidth ?? preset.scrambleWidth;
  const streamComplete = options.streamComplete ?? false;
  const segments = useMemo(
    () =>
      buildFrame(
        pieces,
        snapshot.cursor,
        width,
        streamComplete,
        reducedMotion,
        snapshot.cells,
      ),
    [pieces, snapshot, width, streamComplete, reducedMotion],
  );

  const plainText = useMemo(() => toPlainText(text), [text]);
  const settled = isSettled(
    snapshot.cursor,
    countChars(pieces),
    width,
    streamComplete,
    reducedMotion,
  );

  return {
    segments,
    slices: reducedMotion ? [] : snapshot.slices,
    settled,
    plainText,
    settledText: settled ? plainText : settledPlain(segments),
    reducedMotion,
  };
}
