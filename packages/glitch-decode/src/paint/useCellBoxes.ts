import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { GlitchSegment } from "../engine.ts";
import { useIsomorphicLayoutEffect } from "../useIsomorphicLayoutEffect.ts";
import { boxesEqual, layoutKey, measurableCount, measureBoxes, type Box } from "./geometry.ts";

export type CellBoxes = {
  boxes: Box[];
  /** Keeps the real text visible until the glyphs have somewhere to go. */
  measured: boolean;
  /** Pass to `GlitchText`, so measurement can find each scramble run. */
  register: (id: number, node: HTMLElement | null) => void;
};

/** Measure where each scramble character sits, relative to `hostRef`. Costs nothing while nothing is live. */
export function useCellBoxes(hostRef: RefObject<HTMLElement | null>, segments: GlitchSegment[]): CellBoxes {
  const nodes = useRef(new Map<number, HTMLElement>());
  const [boxes, setBoxes] = useState<Box[]>([]);
  const count = measurableCount(segments);
  const key = layoutKey(segments);
  const active = count > 0;

  const register = useCallback((id: number, node: HTMLElement | null) => {
    if (node) nodes.current.set(id, node);
    else nodes.current.delete(id);
  }, []);

  const measure = useRef(() => {});
  useIsomorphicLayoutEffect(() => {
    measure.current = () => {
      const host = hostRef.current;
      if (!host) return;
      if (count === 0) {
        setBoxes((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      const next = measureBoxes(host, segments, (id) => nodes.current.get(id));
      setBoxes((prev) => (boxesEqual(prev, next) ? prev : next));
    };
  });

  useIsomorphicLayoutEffect(() => {
    measure.current();
  }, [key]);

  useEffect(() => {
    const host = hostRef.current;
    if (!active || !host) return;
    const signal = { stop: false, frame: 0 };
    void document.fonts?.ready.then(() => {
      if (!signal.stop) measure.current();
    });
    if (typeof ResizeObserver === "undefined") {
      return () => {
        signal.stop = true;
      };
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(signal.frame);
      signal.frame = requestAnimationFrame(() => {
        if (!signal.stop) measure.current();
      });
    });
    observer.observe(host);
    return () => {
      signal.stop = true;
      cancelAnimationFrame(signal.frame);
      observer.disconnect();
    };
  }, [active, hostRef]);

  return { boxes, measured: count === 0 || boxes.length > 0, register };
}
