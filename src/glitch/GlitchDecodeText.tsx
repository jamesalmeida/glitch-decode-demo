"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { GlitchSegment } from "./engine.ts";
import "./glitch.css";
import type { GlitchDecodeOptions } from "./types.ts";
import { useGlitchDecode } from "./useGlitchDecode.ts";

export type GlitchDecodeTextProps = GlitchDecodeOptions & {
  /** Append-only streaming string. Chips use `{{emoji|label|#hex}}`. */
  text: string;
  /** 0–1 bloom strength on the scramble zone. Default 0.85. */
  glow?: number;
  className?: string;
  /** Fires once the scramble has cleared after `streamComplete`. */
  onSettled?: () => void;
};

type Box = {
  id: number;
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
};

function layoutKey(segments: GlitchSegment[]): string {
  let key = "";
  for (const segment of segments) {
    if (segment.type === "text") key += `t:${segment.text}\n`;
    else if (segment.type === "scramble") key += `s:${segment.text}\n`;
    else key += `c:${segment.label}\n`;
  }
  return key;
}

function visibleScrambleCount(segments: GlitchSegment[]): number {
  let count = 0;
  for (const segment of segments) {
    if (segment.type !== "scramble") continue;
    for (let i = 0; i < segment.text.length; i += 1) {
      const ch = segment.text.charAt(i);
      if (ch !== " " && ch !== "\n" && ch !== "\t") count += 1;
    }
  }
  return count;
}

function boxesEqual(a: Box[], b: Box[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (left.id !== right.id || left.index !== right.index) return false;
    if (Math.abs(left.left - right.left) > 0.4) return false;
    if (Math.abs(left.top - right.top) > 0.4) return false;
    if (Math.abs(left.width - right.width) > 0.4) return false;
    if (Math.abs(left.height - right.height) > 0.4) return false;
  }
  return true;
}

export function GlitchDecodeText({
  text,
  glow = 0.85,
  className,
  onSettled,
  charIntervalMs,
  scrambleWidth,
  scrambleIntervalMs,
  charset,
  highlightChance,
  reducedMotion,
  streamComplete,
  resetKey,
}: GlitchDecodeTextProps) {
  const { segments, settled, settledText } = useGlitchDecode(text, {
    charIntervalMs,
    scrambleWidth,
    scrambleIntervalMs,
    charset,
    highlightChance,
    reducedMotion,
    streamComplete,
    resetKey,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const scrambleRefs = useRef(new Map<number, HTMLSpanElement>());
  const [boxes, setBoxes] = useState<Box[]>([]);
  const key = layoutKey(segments);
  const scrambleCount = visibleScrambleCount(segments);
  const measured = scrambleCount === 0 || boxes.length > 0;
  const glowAmount = Math.min(1, Math.max(0, glow));

  const onSettledRef = useRef(onSettled);
  useLayoutEffect(() => {
    onSettledRef.current = onSettled;
  });
  useEffect(() => {
    if (settled) onSettledRef.current?.();
  }, [settled, resetKey]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const signal = { stop: false, scheduled: 0 };

    const measure = () => {
      if (signal.stop) return;
      const host = containerRef.current;
      if (!host) return;
      if (scrambleCount === 0) {
        setBoxes((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      const hostRect = host.getBoundingClientRect();
      const next: Box[] = [];
      const range = document.createRange();
      for (const [id, node] of scrambleRefs.current) {
        const textNode = node.firstChild;
        if (!textNode || textNode.nodeType !== Node.TEXT_NODE) continue;
        const value = textNode.textContent ?? "";
        for (let index = 0; index < value.length; index += 1) {
          const ch = value.charAt(index);
          if (ch === " " || ch === "\n" || ch === "\t") continue;
          range.setStart(textNode, index);
          range.setEnd(textNode, index + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          next.push({
            id,
            index,
            left: rect.left - hostRect.left,
            top: rect.top - hostRect.top,
            width: rect.width,
            height: rect.height,
          });
        }
      }
      setBoxes((prev) => (boxesEqual(prev, next) ? prev : next));
    };

    const schedule = () => {
      cancelAnimationFrame(signal.scheduled);
      signal.scheduled = requestAnimationFrame(measure);
    };

    measure();
    const fonts = document.fonts;
    void fonts?.ready.then(() => {
      if (!signal.stop) measure();
    });
    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    return () => {
      signal.stop = true;
      cancelAnimationFrame(signal.scheduled);
      observer.disconnect();
    };
  }, [key, scrambleCount]);

  const rootClass = className
    ? `glitch-decode ${className}${measured ? " is-measured" : ""}`
    : `glitch-decode${measured ? " is-measured" : ""}`;

  const style = {
    "--glitch-glow": glowAmount,
    "--glow-pct": `${Math.round(glowAmount * 78)}%`,
  } as CSSProperties;

  return (
    <div
      className={rootClass}
      style={style}
      data-glow={glowAmount < 0.04 ? "off" : "on"}
      data-settled={settled ? "true" : "false"}
      aria-busy={settled ? undefined : true}
    >
      <div className="glitch-sr" aria-live="polite">
        {settled ? settledText : ""}
      </div>
      <div ref={containerRef} className="glitch-flow" aria-hidden={settled ? undefined : true}>
        {segments.map((segment, index) => {
          if (segment.type === "text") {
            return <span key={`t-${index}`}>{segment.text}</span>;
          }
          if (segment.type === "chip") {
            return (
              <span key={`c-${index}-${segment.label}`} className="glitch-chip">
                <span className="glitch-chip-icon" style={{ background: segment.color }} aria-hidden="true">
                  {segment.emoji}
                </span>
                {segment.label}
              </span>
            );
          }
          return (
            <span
              key={`s-${segment.id}`}
              className="glitch-pending"
              ref={(node) => {
                if (node) scrambleRefs.current.set(segment.id, node);
                else scrambleRefs.current.delete(segment.id);
              }}
            >
              {segment.text}
            </span>
          );
        })}
        <div className="glitch-overlays">
          {boxes.map((box) => {
            const segment = segments.find(
              (item) => item.type === "scramble" && item.id === box.id,
            );
            if (!segment || segment.type !== "scramble") return null;
            const cell = segment.cells[box.index];
            if (!cell || cell.glyph === " " || cell.glyph === "\n") return null;
            const hot = cell.highlight !== null;
            const bleed = hot ? 1.5 : 0;
            const inset = box.height * 0.14;
            return (
              <span
                key={`${box.id}-${box.index}`}
                className={hot ? "glitch-cell is-hot" : "glitch-cell"}
                style={{
                  left: box.left - bleed,
                  top: box.top + inset,
                  width: box.width + bleed * 2,
                  height: Math.max(1, box.height - inset * 2),
                  color: cell.highlight?.fg ?? cell.tint ?? "#f4f4f2",
                  background: cell.highlight?.bg ?? "transparent",
                  ["--cell-bg" as string]: cell.highlight?.bg ?? cell.tint ?? "#fff6c2",
                }}
              >
                {cell.glyph}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
