import { useEffect, useState, type RefObject } from "react";
import type { StreamProfile } from "./playground.ts";

type StreamState = {
  runId: number;
  text: string;
  done: boolean;
  failed: boolean;
};

const STALL_MS = 3000;
const THINKING_MS = 1100;
/** How far through the reply the Error profile gives up. */
const FAILS_AT = 0.55;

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

/** How a profile cuts the next token, and how long it waits first. */
function nextToken(profile: StreamProfile, source: string, index: number) {
  if (profile === "raw") {
    // Any boundary at all, including inside a chip marker or an emoji.
    const chunk = source.slice(index, index + 1 + Math.floor(Math.random() * 4));
    return { size: chunk.length, pause: 8 + Math.random() * 16 };
  }
  if (profile === "fast") {
    return { size: 20 + Math.floor(Math.random() * 60), pause: 30 + Math.random() * 40 };
  }
  const size = chunkSize(source, index);
  return { size, pause: pauseMs(source.slice(index, index + size), source.charAt(index + size) === "\n") };
}

/**
 * Emit `source` the way a profile says to. Playback speed scales the pauses and
 * is read live, so the slider doesn't restart the run.
 */
export function useSimulatedStream(
  source: string,
  runId: number,
  speedRef: RefObject<number>,
  profile: StreamProfile,
  thinking: boolean,
): { text: string; done: boolean; failed: boolean } {
  const [state, setState] = useState<StreamState>({ runId, text: "", done: false, failed: false });

  useEffect(() => {
    const signal = { stop: false };
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const run = async () => {
      let acc = "";
      let index = 0;
      let stalled = false;
      if (thinking) await sleep(THINKING_MS);
      while (index < source.length) {
        if (signal.stop) return;
        const { size, pause } = nextToken(profile, source, index);
        const chunk = source.slice(index, index + size);
        index += size;
        const speed = Math.max(0.25, speedRef.current || 1);
        await sleep(pause / speed);
        if (profile === "stall" && !stalled && index >= source.length / 2) {
          stalled = true;
          await sleep(STALL_MS / speed);
        }
        if (signal.stop) return;
        acc += chunk;
        if (profile === "error" && index >= source.length * FAILS_AT) {
          setState({ runId, text: acc, done: true, failed: true });
          return;
        }
        setState({ runId, text: acc, done: false, failed: false });
      }
      if (!signal.stop) setState({ runId, text: source, done: true, failed: false });
    };

    void run();
    return () => {
      signal.stop = true;
    };
  }, [source, runId, speedRef, profile, thinking]);

  if (state.runId !== runId) return { text: "", done: false, failed: false };
  return state;
}
