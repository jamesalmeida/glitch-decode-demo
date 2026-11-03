"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CHAR_INTERVAL_MS,
  DEFAULT_CHARSET,
  DEFAULT_HIGHLIGHT_CHANCE,
  DEFAULT_SCRAMBLE_INTERVAL_MS,
  DEFAULT_SCRAMBLE_WIDTH,
  buildFrame,
  countChars,
  isSettled,
  parsePieces,
  sanitizeCharset,
  scrambleSlice,
  slideCells,
  splitUnits,
  toPlainText,
  type Cell,
  type GlitchSegment,
} from "./engine.ts";
import type { GlitchDecodeOptions } from "./types.ts";

export type GlitchDecodeState = {
  segments: GlitchSegment[];
  /** True once the scramble has cleared after the stream finishes. */
  settled: boolean;
  /** Source with chip markers replaced by their labels. */
  plainText: string;
  /** Settled prose only, for assistive tech while the edge is still scrambling. */
  settledText: string;
};

type Snapshot = {
  resetKey: string | number;
  cursor: number;
  cells: Cell[];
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
  const optionsRef = useRef({
    charIntervalMs: options.charIntervalMs ?? DEFAULT_CHAR_INTERVAL_MS,
    scrambleWidth: options.scrambleWidth ?? DEFAULT_SCRAMBLE_WIDTH,
    scrambleIntervalMs: options.scrambleIntervalMs ?? DEFAULT_SCRAMBLE_INTERVAL_MS,
    charset: sanitizeCharset(options.charset ?? DEFAULT_CHARSET),
    highlightChance: options.highlightChance ?? DEFAULT_HIGHLIGHT_CHANCE,
    streamComplete: options.streamComplete ?? false,
    reducedMotion,
  });

  useLayoutEffect(() => {
    piecesRef.current = pieces;
    optionsRef.current = {
      charIntervalMs: options.charIntervalMs ?? DEFAULT_CHAR_INTERVAL_MS,
      scrambleWidth: options.scrambleWidth ?? DEFAULT_SCRAMBLE_WIDTH,
      scrambleIntervalMs: options.scrambleIntervalMs ?? DEFAULT_SCRAMBLE_INTERVAL_MS,
      charset: sanitizeCharset(options.charset ?? DEFAULT_CHARSET),
      highlightChance: options.highlightChance ?? DEFAULT_HIGHLIGHT_CHANCE,
      streamComplete: options.streamComplete ?? false,
      reducedMotion,
    };
  });

  const cursorRef = useRef(0);
  const cellsRef = useRef<Cell[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>({ resetKey, cursor: 0, cells: [] });

  if (snapshot.resetKey !== resetKey) {
    setSnapshot({ resetKey, cursor: 0, cells: [] });
  }

  useEffect(() => {
    const signal = { stop: false };
    cursorRef.current = 0;
    cellsRef.current = [];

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

      let cells = cellsRef.current;
      if (!current.reducedMotion && (cursorChanged || forceRoll)) {
        const chars = splitUnits(scrambleSlice(source, cursor, width, current.streamComplete));
        cells =
          chars.length === 0
            ? []
            : slideCells(cellsRef.current, chars, current.charset, current.highlightChance, forceRoll);
      } else if (current.reducedMotion && cells.length > 0) {
        cells = [];
      }

      if (cursorChanged || cells !== cellsRef.current) {
        cursorRef.current = cursor;
        cellsRef.current = cells;
        const key = resetKey;
        setSnapshot((prev) => {
          if (signal.stop || prev.resetKey !== key) return prev;
          return { resetKey: key, cursor, cells };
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

  const width = options.scrambleWidth ?? DEFAULT_SCRAMBLE_WIDTH;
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
    settled,
    plainText,
    settledText: settled ? plainText : settledPlain(segments),
  };
}
