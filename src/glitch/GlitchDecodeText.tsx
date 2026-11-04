"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { GlitchSegment, GlitchSlice } from "./engine.ts";
import "./glitch.css";
import type { DecodeStyleId } from "./styles.ts";
import type { GlitchDecodeOptions } from "./types.ts";
import { useGlitchDecode } from "./useGlitchDecode.ts";

export type GlitchDecodeTextProps = GlitchDecodeOptions & {
  /** Append-only streaming string. Chips use `{{emoji|label|#hex}}`. */
  text: string;
  /** Named preset. Defaults to Cyberpunk glitch. */
  style?: DecodeStyleId;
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

type PlacedSlice = {
  id: number;
  left: number;
  top: number;
  width: number;
  height: number;
  color: string;
  opacity: number;
  hatch: boolean;
};

function placeSlices(segments: GlitchSegment[], boxes: Box[], slices: GlitchSlice[]): PlacedSlice[] {
  if (slices.length === 0 || boxes.length === 0) return [];
  const byGlobal: Array<Box | undefined> = [];
  for (const segment of segments) {
    if (segment.type !== "scramble") continue;
    for (let index = 0; index < segment.text.length; index += 1) {
      byGlobal.push(boxes.find((box) => box.id === segment.id && box.index === index));
    }
  }
  const placed: PlacedSlice[] = [];
  for (const slice of slices) {
    const covered: Box[] = [];
    const end = Math.min(byGlobal.length, slice.start + slice.span);
    for (let index = Math.max(0, slice.start); index < end; index += 1) {
      const box = byGlobal[index];
      if (box) covered.push(box);
    }
    if (covered.length === 0) continue;
    const left = Math.min(...covered.map((box) => box.left));
    const right = Math.max(...covered.map((box) => box.left + box.width));
    const lineTop = Math.min(...covered.map((box) => box.top));
    const lineHeight = Math.max(...covered.map((box) => box.height));
    placed.push({
      id: slice.id,
      left: left + slice.offsetX,
      top: lineTop + lineHeight * slice.top,
      width: Math.max(6, right - left),
      height: slice.thickness && slice.thickness > 0 ? slice.thickness : Math.max(3, lineHeight * slice.height),
      color: slice.color,
      opacity: slice.opacity,
      hatch: slice.hatch,
    });
  }
  return placed;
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
  style: decodeStyle = "cyberpunk",
  glow = 0.85,
  className,
  onSettled,
  charIntervalMs,
  scrambleWidth,
  scrambleIntervalMs,
  charset,
  highlightChance,
  lines,
  splitGlitch,
  reducedMotion,
  streamComplete,
  resetKey,
}: GlitchDecodeTextProps) {
  const { segments, slices, settled, settledText, reducedMotion: motionOff } = useGlitchDecode(text, {
    style: decodeStyle,
    lines,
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
  const layerRef = useRef<HTMLDivElement>(null);
  const splitOn = (splitGlitch ?? decodeStyle === "cyberpunk") && !motionOff;
  const split = useLineSplit(containerRef, layerRef, splitOn && !settled);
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

  const cssVars = {
    "--glitch-glow": glowAmount,
    "--glow-pct": `${Math.round(glowAmount * 78)}%`,
  } as CSSProperties;

  const sliceBoxes = placeSlices(segments, boxes, slices);

  return (
    <div
      className={rootClass}
      style={cssVars}
      data-style={decodeStyle}
      data-glow={glowAmount < 0.04 ? "off" : "on"}
      data-settled={settled ? "true" : "false"}
      aria-busy={settled ? undefined : true}
    >
      <div className="glitch-sr" aria-live="polite">
        {settled ? settledText : ""}
      </div>
      <div ref={containerRef} className="glitch-flow" aria-hidden={settled ? undefined : true}>
        <div className="glitch-layer" ref={layerRef}>
          {renderSegments(segments, scrambleRefs, false)}
        </div>
        {split ? (
          <div
            className="glitch-split"
            style={{
              clipPath: `inset(${split.top}px 0 ${split.bottom}px 0)`,
              transform: `translateX(${split.shift}px)`,
            }}
          >
            <div className="glitch-layer">{renderSegments(segments, scrambleRefs, true)}</div>
            {renderPaint(segments, boxes, sliceBoxes, true)}
          </div>
        ) : null}
        {renderPaint(segments, boxes, sliceBoxes, false)}
      </div>
    </div>
  );
}

function renderSegments(
  segments: GlitchSegment[],
  scrambleRefs: { current: Map<number, HTMLSpanElement> },
  mirror: boolean,
) {
  return segments.map((segment, index) => {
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
        ref={
          mirror
            ? undefined
            : (node) => {
                if (node) scrambleRefs.current.set(segment.id, node);
                else scrambleRefs.current.delete(segment.id);
              }
        }
      >
        {segment.text}
      </span>
    );
  });
}

type LineSplit = { top: number; bottom: number; shift: number };

function useLineSplit(
  hostRef: { current: HTMLDivElement | null },
  layerRef: { current: HTMLDivElement | null },
  enabled: boolean,
): LineSplit | null {
  const [split, setSplit] = useState<LineSplit | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const signal = { stop: false };
    const shifts = [4, -5, 3, -4, 2, -3, 0];
    let waitTimer = 0;
    let stepTimer = 0;

    const bandsOf = () => {
      const host = hostRef.current;
      const layer = layerRef.current;
      if (!host || !layer) return [];
      const origin = host.getBoundingClientRect();
      const range = document.createRange();
      const bands: { top: number; height: number }[] = [];
      const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const value = node.textContent ?? "";
        const step = Math.max(1, Math.floor(value.length / 6));
        for (let index = 0; index < value.length; index += step) {
          const end = Math.min(value.length, index + 1);
          if (end <= index) continue;
          range.setStart(node, index);
          range.setEnd(node, end);
          for (const rect of range.getClientRects()) {
            if (rect.width < 1 || rect.height < 4) continue;
            const top = rect.top - origin.top;
            const found = bands.find((band) => Math.abs(band.top - top) < 5);
            if (found) found.height = Math.max(found.height, rect.height);
            else bands.push({ top, height: rect.height });
          }
        }
      }
      bands.sort((a, b) => a.top - b.top);
      return bands;
    };

    const arm = () => {
      if (signal.stop) return;
      waitTimer = window.setTimeout(() => {
        if (signal.stop) return;
        const host = hostRef.current;
        const bands = bandsOf();
        const band =
          bands.length > 1 && Math.random() < 0.4 ? bands[bands.length - 2] : bands[bands.length - 1];
        if (!host || !band) {
          arm();
          return;
        }
        let step = 0;
        const tick = () => {
          if (signal.stop) return;
          const shift = shifts[step] ?? 0;
          const bottom = Math.max(0, host.clientHeight - (band.top + band.height / 2));
          setSplit({ top: band.top, bottom, shift });
          step += 1;
          if (step < shifts.length) stepTimer = window.setTimeout(tick, 42);
          else {
            setSplit(null);
            arm();
          }
        };
        tick();
      }, 650 + Math.random() * 1200);
    };
    arm();
    return () => {
      signal.stop = true;
      window.clearTimeout(waitTimer);
      window.clearTimeout(stepTimer);
      setSplit(null);
    };
  }, [enabled, hostRef, layerRef]);

  return split;
}

function renderPaint(
  segments: GlitchSegment[],
  boxes: Box[],
  sliceBoxes: PlacedSlice[],
  mirror: boolean,
) {
  return (
    <div className="glitch-overlays">
      {boxes.map((box) => {
            const segment = segments.find(
              (item) => item.type === "scramble" && item.id === box.id,
            );
            if (!segment || segment.type !== "scramble") return null;
            const cell = segment.cells[box.index];
            if (!cell || cell.glyph === " " || cell.glyph === "\n") return null;
            const hot = cell.highlight !== null;
            const soft = (cell.blur ?? 0) > 0;
            const bleed = hot ? 1.5 : 0;
            const inset = soft ? 0 : box.height * 0.14;
            return (
              <span
                key={`${box.id}-${box.index}`}
                className={hot ? "glitch-cell is-hot" : soft ? "glitch-cell is-soft" : "glitch-cell"}
                style={{
                  left: box.left - bleed,
                  top: box.top + inset,
                  width: box.width + bleed * 2,
                  height: Math.max(1, box.height - inset * 2),
                  color: cell.highlight?.fg ?? cell.tint ?? "#e6e6e4",
                  background: cell.highlight?.bg ?? "transparent",
                  opacity: cell.opacity ?? 1,
                  filter: soft ? `blur(${cell.blur}px)` : undefined,
                  ["--cell-bg" as string]: cell.highlight?.bg ?? cell.tint ?? "#7ec8d2",
                }}
              >
                {cell.glyph}
              </span>
            );
          })}
          {sliceBoxes.map((slice) => (
            <span
              key={`${mirror ? "m" : "s"}-${slice.id}`}
              className="glitch-slice"
              style={{
                left: slice.left,
                top: slice.top,
                width: slice.width,
                height: slice.height,
                backgroundColor: slice.color,
                opacity: slice.opacity,
                ["--slice" as string]: slice.color,
              }}
            />
          ))}
    </div>
  );
}
