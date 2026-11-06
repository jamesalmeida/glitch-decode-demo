import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { SHADE_GLYPHS } from "./chroma.ts";
import type { Cell, GlitchSegment, GlitchSlice } from "./engine.ts";
import { DECODE_STYLES, DEFAULT_STYLE, type DecodeStyleId } from "./styles.ts";
import type { GlitchDecodeOptions } from "./types.ts";
import { useGlitchDecode } from "./useGlitchDecode.ts";

export type GlitchDecodeTextProps = GlitchDecodeOptions & {
  /** Append-only streaming string. Chips use `{{emoji|label|#hex}}`. */
  text: string;
  /** Named preset. Defaults to Chroma split. */
  style?: DecodeStyleId;
  /** 0–1 bloom strength on the scramble zone. Defaults from the style preset. */
  glow?: number;
  /** Occasional sideways tear through a line. Defaults from the style preset. */
  splitGlitch?: boolean;
  className?: string;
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
    if (segment.type === "chip") key += `c:${segment.label}\n`;
    else key += `${segment.type.charAt(0)}:${segment.text}\n`;
  }
  return key;
}

/** Spaces count, because a one-character caret can land on one. */
function visibleScrambleCount(segments: GlitchSegment[]): number {
  let count = 0;
  for (const segment of segments) {
    if (segment.type !== "scramble") continue;
    for (const cell of segment.cells) {
      if (cell.real !== "\n" && cell.real !== "\t") count += 1;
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
    for (let index = 0; index < segment.cells.length; index += 1) {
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
  style: decodeStyle = DEFAULT_STYLE,
  glow,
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
  animate,
  maxLagMs,
  chips,
  seed,
}: GlitchDecodeTextProps) {
  const { segments, slices, settled, settledText, reducedMotion: motionOff } = useGlitchDecode(text, {
    variant: decodeStyle,
    onSettled,
    lines,
    charIntervalMs,
    scrambleWidth,
    scrambleIntervalMs,
    charset,
    highlightChance,
    reducedMotion,
    streamComplete,
    resetKey,
    animate,
    maxLagMs,
    chips,
    seed,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const preset = DECODE_STYLES[decodeStyle];
  const splitOn = (splitGlitch ?? preset.splitGlitch) && !motionOff;
  const tightBreaks = preset.mode === "chroma";
  const splitKind: SplitKind = preset.mode === "chroma" ? "tear" : "nudge";
  const bands = useLineSplit(containerRef, layerRef, splitOn && !settled, splitKind);
  const scrambleRefs = useRef(new Map<number, HTMLSpanElement>());
  const [boxes, setBoxes] = useState<Box[]>([]);
  const key = layoutKey(segments);
  const segmentsRef = useRef(segments);
  useLayoutEffect(() => {
    segmentsRef.current = segments;
  });
  const scrambleCount = visibleScrambleCount(segments);
  const measured = scrambleCount === 0 || boxes.length > 0;
  const glowAmount = Math.min(1, Math.max(0, glow ?? preset.glow));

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
      for (const segment of segmentsRef.current) {
        if (segment.type !== "scramble") continue;
        const textNode = scrambleRefs.current.get(segment.id)?.firstChild;
        if (!textNode || textNode.nodeType !== Node.TEXT_NODE) continue;
        const id = segment.id;
        // A cell is one visible character, but a Range counts code units, so track both.
        let offset = 0;
        for (let index = 0; index < segment.cells.length; index += 1) {
          const ch = segment.cells[index]?.real ?? "";
          const start = offset;
          offset += ch.length;
          if (ch === "\n" || ch === "\t") continue;
          range.setStart(textNode, start);
          range.setEnd(textNode, offset);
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
    "--chroma-a": preset.palette[0],
    "--chroma-b": preset.palette[1],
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
        <div
          className="glitch-base"
          style={{ clipPath: splitKind === "tear" ? clipOutBands(bands) : undefined }}
        >
          <div className="glitch-layer" ref={layerRef}>
            {renderSegments(segments, scrambleRefs, false, tightBreaks)}
          </div>
          {renderPaint(segments, boxes, sliceBoxes, false)}
        </div>
        {bands.map((band) => (
          <div
            key={band.top}
            className="glitch-split"
            style={{
              clipPath: `inset(${band.top}px 0 calc(100% - ${band.top + band.height}px) 0)`,
              transform: `translateX(${band.shift}px)`,
            }}
          >
            <div className="glitch-layer">{renderSegments(segments, scrambleRefs, true, tightBreaks)}</div>
            {renderPaint(segments, boxes, sliceBoxes, true)}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A blank line is a full line tall. Swap it for a shorter gap. Only safe when
 * newlines never enter a scramble run, or the gap would change size as a window passed over it.
 */
function renderParagraphs(text: string) {
  return text
    .split("\n\n")
    .flatMap((part, index) => (index === 0 ? [part] : [<span key={index} className="glitch-para" />, part]));
}

function renderSegments(
  segments: GlitchSegment[],
  scrambleRefs: { current: Map<number, HTMLSpanElement> },
  mirror: boolean,
  tightBreaks: boolean,
) {
  return segments.map((segment, index) => {
    if (segment.type === "text") {
      return <span key={`t-${segment.start}`}>{tightBreaks ? renderParagraphs(segment.text) : segment.text}</span>;
    }
    if (segment.type === "blank") {
      return (
        <span key={`b-${segment.start}`} className="glitch-blank">
          {segment.text}
        </span>
      );
    }
    if (segment.type === "chip") {
      return (
        <span key={`c-${index}-${segment.label}`} className="glitch-chip" data-phase={segment.phase}>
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

type SplitKind = "nudge" | "tear";

/** A horizontal strip of the text, in pixels from the top of the flow. */
type SplitBand = { top: number; height: number; shift: number };

type LineBox = { top: number; height: number };

type SplitPlan = { frames: SplitBand[][]; holdMs: number; waitMs: number };

/** Slide the top half of a line a few pixels back and forth. */
function nudgePlan(line: LineBox): SplitPlan {
  return {
    frames: [4, -5, 3, -4, 2, -3, 0].map((shift) => [{ top: line.top, height: line.height / 2, shift }]),
    holdMs: 42,
    waitMs: 650 + Math.random() * 1200,
  };
}

/** Two or three different cuts through a line, with a thin sliver above some of them. */
function tearPlan(line: LineBox): SplitPlan {
  const frames: SplitBand[][] = [];
  const count = 2 + Math.floor(Math.random() * 2);
  for (let index = 0; index < count; index += 1) {
    const height = line.height * (0.26 + Math.random() * 0.2);
    const top = line.top + line.height * (0.18 + Math.random() * 0.42);
    const shift = line.height * (0.1 + Math.random() * 0.22);
    const frame = [{ top, height, shift }];
    if (Math.random() < 0.45) {
      frame.unshift({ top: line.top, height: line.height * 0.12, shift: shift * 0.7 });
    }
    frames.push(frame);
  }
  return { frames, holdMs: 100, waitMs: 420 + Math.random() * 900 };
}

/** Clip path for the base layer that removes each band, so a tear replaces the line instead of doubling it. */
function clipOutBands(bands: SplitBand[]): string | undefined {
  if (bands.length === 0) return undefined;
  const low = "-200px";
  const high = "calc(100% + 200px)";
  const points = [`${low} ${low}`, `${high} ${low}`, `${high} ${high}`, `${low} ${high}`, `${low} ${low}`];
  for (const band of bands) {
    const top = `${band.top}px`;
    const bottom = `${band.top + band.height}px`;
    points.push(`${low} ${top}`, `${high} ${top}`, `${high} ${bottom}`, `${low} ${bottom}`, `${low} ${top}`);
  }
  return `polygon(evenodd, ${points.join(", ")})`;
}

function useLineSplit(
  hostRef: { current: HTMLDivElement | null },
  layerRef: { current: HTMLDivElement | null },
  enabled: boolean,
  kind: SplitKind,
): SplitBand[] {
  const [bands, setBands] = useState<SplitBand[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const signal = { stop: false };
    const plan = kind === "tear" ? tearPlan : nudgePlan;
    let waitTimer = 0;
    let stepTimer = 0;

    const linesOf = () => {
      const host = hostRef.current;
      const layer = layerRef.current;
      if (!host || !layer) return [];
      const origin = host.getBoundingClientRect();
      const range = document.createRange();
      const lines: LineBox[] = [];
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
            const found = lines.find((line) => Math.abs(line.top - top) < 5);
            if (found) found.height = Math.max(found.height, rect.height);
            else lines.push({ top, height: rect.height });
          }
        }
      }
      lines.sort((a, b) => a.top - b.top);
      return lines;
    };

    const arm = (waitMs: number) => {
      if (signal.stop) return;
      waitTimer = window.setTimeout(() => {
        if (signal.stop) return;
        const lines = linesOf();
        const line =
          lines.length > 1 && Math.random() < 0.4 ? lines[lines.length - 2] : lines[lines.length - 1];
        if (!line) {
          arm(waitMs);
          return;
        }
        const { frames, holdMs, waitMs: nextWait } = plan(line);
        let step = 0;
        const tick = () => {
          if (signal.stop) return;
          const frame = frames[step];
          if (!frame) {
            setBands([]);
            arm(nextWait);
            return;
          }
          setBands(frame);
          step += 1;
          stepTimer = window.setTimeout(tick, holdMs);
        };
        tick();
      }, waitMs);
    };
    arm(kind === "tear" ? 260 : 650 + Math.random() * 1200);
    return () => {
      signal.stop = true;
      window.clearTimeout(waitTimer);
      window.clearTimeout(stepTimer);
      setBands([]);
    };
  }, [enabled, hostRef, layerRef, kind]);

  return bands;
}

function renderChromaCell(box: Box, cell: Cell) {
  const key = `${box.id}-${box.index}`;
  const center = { left: box.left + box.width / 2, top: box.top + box.height / 2 };
  const shade = SHADE_GLYPHS.indexOf(cell.glyph);
  if (shade >= 0) {
    return (
      <span key={key} className="glitch-cell is-shade" style={center}>
        <i data-shade={shade} />
      </span>
    );
  }
  if (cell.highlight) {
    return (
      <span
        key={key}
        className="glitch-cell is-fill"
        style={{ ...center, width: box.width, background: cell.highlight.bg }}
      />
    );
  }
  return (
    <span
      key={key}
      className="glitch-cell is-split"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      {cell.glyph}
    </span>
  );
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
            if (cell.chroma) return renderChromaCell(box, cell);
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
