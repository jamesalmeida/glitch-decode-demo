import { useEffect, useState, type RefObject } from "react";
import type { SplitBand } from "./geometry.ts";
import { startLineTear, type TearOptions } from "./tear.ts";

/** Now and then, pick a line and return the strips of it to shift sideways. */
export function useLineTear(
  hostRef: RefObject<HTMLElement | null>,
  layerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  { kind, random, rate, reach }: TearOptions = {},
): SplitBand[] {
  const [bands, setBands] = useState<SplitBand[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const stop = startLineTear(
      () => hostRef.current,
      () => layerRef.current,
      setBands,
      { kind, random, rate, reach },
    );
    return () => {
      stop();
      setBands([]);
    };
  }, [enabled, hostRef, layerRef, kind, random, rate, reach]);

  return bands;
}
