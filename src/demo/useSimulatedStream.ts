import { DECODE_STYLES, type DecodeStyleId } from "glitch-decode";
import { useEffect, useState, type RefObject } from "react";

type StreamState = {
  runId: number;
  text: string;
  done: boolean;
};

/** 1× is the speed the preset was tuned at. */
export function charIntervalFor(style: DecodeStyleId, speed: number): number {
  return Math.round(DECODE_STYLES[style].charIntervalMs / Math.max(0.25, speed));
}

function chunkSize(source: string, index: number): number {
  if (source.startsWith("{{", index)) {
    const end = source.indexOf("}}", index);
    if (end !== -1) return end + 2 - index;
  }
  if (source.charAt(index) === "\n") {
    let size = 1;
    while (source.charAt(index + size) === "\n") size += 1;
    return size;
  }
  const max = 1 + Math.floor(Math.random() * 6);
  let size = 0;
  while (size < max && index + size < source.length) {
    if (source.startsWith("{{", index + size)) break;
    const ch = source.charAt(index + size);
    if (ch === "\n") break;
    size += 1;
    if (ch === "." || ch === "!" || ch === "?") break;
  }
  return Math.max(1, size);
}

function pauseMs(chunk: string, closesParagraph: boolean): number {
  let pause = 18 + Math.random() * 34;
  if (/[.!?]$/.test(chunk)) pause += 46 + Math.random() * 50;
  if (closesParagraph) pause += 620 + Math.random() * 160;
  if (chunk.startsWith("{{")) pause += 20;
  return pause;
}

/**
 * Emit `source` in uneven chunks. Chip markers travel as a single token.
 * Playback speed scales the pauses and is read live so the slider doesn't restart the run.
 */
export function useSimulatedStream(
  source: string,
  runId: number,
  speedRef: RefObject<number>,
): { text: string; done: boolean } {
  const [state, setState] = useState<StreamState>({ runId, text: "", done: false });

  useEffect(() => {
    const signal = { stop: false };
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const run = async () => {
      let acc = "";
      let index = 0;
      while (index < source.length) {
        const size = chunkSize(source, index);
        const chunk = source.slice(index, index + size);
        index += size;
        const speed = Math.max(0.25, speedRef.current || 1);
        await sleep(pauseMs(chunk, source.charAt(index) === "\n") / speed);
        if (signal.stop) return;
        acc += chunk;
        setState({ runId, text: acc, done: false });
      }
      if (!signal.stop) setState({ runId, text: source, done: true });
    };

    void run();
    return () => {
      signal.stop = true;
    };
  }, [source, runId, speedRef]);

  if (state.runId !== runId) return { text: "", done: false };
  return { text: state.text, done: state.done };
}
