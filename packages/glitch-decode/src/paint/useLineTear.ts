import { useEffect, useState, type RefObject } from "react";
import type { Random } from "../engine.ts";
import { firstSplitWait, measureLines, pickLine, splitPlan, type SplitBand, type SplitKind } from "./geometry.ts";

export type LineTearOptions = {
  kind?: SplitKind;
  random?: Random;
  /** Divides the wait between tears. Defaults to 1. */
  rate?: number;
  /** Scales how far a tear shifts. Defaults to 1. */
  reach?: number;
};

/** Now and then, pick a line and return the strips of it to shift sideways. */
export function useLineTear(
  hostRef: RefObject<HTMLElement | null>,
  layerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  { kind = "tear", random = Math.random, rate = 1, reach = 1 }: LineTearOptions = {},
): SplitBand[] {
  const [bands, setBands] = useState<SplitBand[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const signal = { stop: false };
    let waitTimer = 0;
    let stepTimer = 0;

    const arm = (waitMs: number) => {
      if (signal.stop) return;
      waitTimer = window.setTimeout(() => {
        if (signal.stop) return;
        const host = hostRef.current;
        const layer = layerRef.current;
        const line = host && layer ? pickLine(measureLines(host, layer), random) : undefined;
        if (!line) {
          arm(waitMs);
          return;
        }
        const { frames, holdMs, waitMs: nextWait } = splitPlan(kind, line, random, reach);
        let step = 0;
        const tick = () => {
          if (signal.stop) return;
          const frame = frames[step];
          if (!frame) {
            setBands([]);
            arm(nextWait / rate);
            return;
          }
          setBands(frame);
          step += 1;
          stepTimer = window.setTimeout(tick, holdMs);
        };
        tick();
      }, waitMs);
    };
    arm(firstSplitWait(kind, random) / rate);
    return () => {
      signal.stop = true;
      window.clearTimeout(waitTimer);
      window.clearTimeout(stepTimer);
      setBands([]);
    };
  }, [enabled, hostRef, layerRef, kind, random, rate, reach]);

  return bands;
}
