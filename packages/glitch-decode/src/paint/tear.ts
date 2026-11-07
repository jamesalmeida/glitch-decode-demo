import type { Random } from "../engine.ts";
import { firstSplitWait, measureLines, pickLine, splitPlan, type SplitBand, type SplitKind } from "./geometry.ts";

export type TearOptions = {
  kind?: SplitKind;
  random?: Random;
  /** Divides the wait between tears. Defaults to 1. */
  rate?: number;
  /** Scales how far a tear shifts. Defaults to 1. */
  reach?: number;
};

/** Now and then, pick a line and report the strips of it to shift sideways. Returns a stop function. */
export function startLineTear(
  getHost: () => HTMLElement | null,
  getLayer: () => HTMLElement | null,
  onBands: (bands: SplitBand[]) => void,
  { kind = "tear", random = Math.random, rate = 1, reach = 1 }: TearOptions = {},
): () => void {
  const signal = { stop: false };
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let stepTimer: ReturnType<typeof setTimeout> | undefined;

  const arm = (waitMs: number) => {
    if (signal.stop) return;
    waitTimer = setTimeout(() => {
      if (signal.stop) return;
      const host = getHost();
      const layer = getLayer();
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
          onBands([]);
          arm(nextWait / rate);
          return;
        }
        onBands(frame);
        step += 1;
        stepTimer = setTimeout(tick, holdMs);
      };
      tick();
    }, waitMs);
  };

  arm(firstSplitWait(kind, random) / rate);
  return () => {
    signal.stop = true;
    clearTimeout(waitTimer);
    clearTimeout(stepTimer);
  };
}
