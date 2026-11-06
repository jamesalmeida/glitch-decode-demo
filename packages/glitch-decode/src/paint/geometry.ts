import { SHADE_GLYPHS } from "../chroma.ts";
import { isGap, type Cell, type GlitchSegment, type GlitchSlice, type Random } from "../engine.ts";

/** Where one character sits, in pixels from the top left of the host. */
export type Box = {
  /** The scramble segment it belongs to. */
  id: number;
  /** Its cell in that segment. */
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
};

export type PlacedSlice = {
  id: number;
  left: number;
  top: number;
  width: number;
  height: number;
  color: string;
  opacity: number;
};

/** One thing to draw over a character. Both renderers build their DOM from this. */
export type CellPaint = {
  key: string;
  className: string;
  style: Record<string, string | number | undefined>;
  glyph?: string;
  /** Draw a dither block of this density instead of a glyph. */
  shade?: number;
};

/** A horizontal strip of the text, in pixels from the top of the host. */
export type SplitBand = { top: number; height: number; shift: number };

export type SplitKind = "nudge" | "tear";

type LineBox = { top: number; height: number };

export type SplitPlan = { frames: SplitBand[][]; holdMs: number; waitMs: number };

/**
 * `getBoundingClientRect` reports screen pixels after transforms, but cells are
 * placed in local pixels. `offsetWidth` ignores transforms, so the ratio is the scale.
 */
function hostMetrics(host: HTMLElement) {
  const rect = host.getBoundingClientRect();
  return {
    rect,
    scaleX: host.offsetWidth ? rect.width / host.offsetWidth : 1,
    scaleY: host.offsetHeight ? rect.height / host.offsetHeight : 1,
  };
}

/** Measure every scramble character. `nodeFor` finds the element a segment was rendered into. */
export function measureBoxes(
  host: HTMLElement,
  segments: GlitchSegment[],
  nodeFor: (id: number) => Node | undefined,
): Box[] {
  const { rect: hostRect, scaleX, scaleY } = hostMetrics(host);
  const boxes: Box[] = [];
  const range = document.createRange();
  if (typeof range.getBoundingClientRect !== "function") return boxes;
  for (const segment of segments) {
    if (segment.type !== "scramble") continue;
    const textNode = nodeFor(segment.id)?.firstChild;
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) continue;
    // A cell is one visible character, but a Range counts code units, so track both.
    let offset = 0;
    for (let index = 0; index < segment.cells.length; index += 1) {
      const ch = segment.cells[index]?.real ?? "";
      const start = offset;
      offset += ch.length;
      // A space gets a box, because a one-character caret can land on one.
      if (ch === "\n" || ch === "\t") continue;
      range.setStart(textNode, start);
      range.setEnd(textNode, offset);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      boxes.push({
        id: segment.id,
        index,
        left: (rect.left - hostRect.left) / scaleX,
        top: (rect.top - hostRect.top) / scaleY,
        width: rect.width / scaleX,
        height: rect.height / scaleY,
      });
    }
  }
  return boxes;
}

export function boxesEqual(a: Box[], b: Box[]): boolean {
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

/** Characters a measurement would find. Zero means there is nothing to measure. */
export function measurableCount(segments: GlitchSegment[]): number {
  let count = 0;
  for (const segment of segments) {
    if (segment.type !== "scramble") continue;
    for (const cell of segment.cells) {
      if (cell.real !== "\n" && cell.real !== "\t") count += 1;
    }
  }
  return count;
}

/** Changes whenever the text layout could have moved. */
export function layoutKey(segments: GlitchSegment[]): string {
  let key = "";
  for (const segment of segments) {
    if (segment.type === "chip") key += `c:${segment.label}\n`;
    else key += `${segment.type.charAt(0)}:${segment.text}\n`;
  }
  return key;
}

export function placeSlices(segments: GlitchSegment[], boxes: Box[], slices: GlitchSlice[]): PlacedSlice[] {
  if (slices.length === 0 || boxes.length === 0) return [];
  const lookup = new Map(boxes.map((box) => [`${box.id}:${box.index}`, box]));
  const byGlobal: Array<Box | undefined> = [];
  for (const segment of segments) {
    if (segment.type !== "scramble") continue;
    for (let index = 0; index < segment.cells.length; index += 1) {
      byGlobal.push(lookup.get(`${segment.id}:${index}`));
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
    });
  }
  return placed;
}

function chromaPaint(box: Box, cell: Cell): CellPaint {
  const key = `${box.id}-${box.index}`;
  const center = { left: box.left + box.width / 2, top: box.top + box.height / 2 };
  const shade = SHADE_GLYPHS.indexOf(cell.glyph);
  if (shade >= 0) return { key, className: "glitch-cell is-shade", style: center, shade };
  if (cell.highlight) {
    return {
      key,
      className: "glitch-cell is-fill",
      style: { ...center, width: box.width, background: cell.highlight.bg },
    };
  }
  return {
    key,
    className: "glitch-cell is-split",
    style: { left: box.left, top: box.top, width: box.width, height: box.height },
    glyph: cell.glyph,
  };
}

function cellPaint(box: Box, cell: Cell): CellPaint {
  if (cell.chroma) return chromaPaint(box, cell);
  const hot = cell.highlight !== null;
  const soft = (cell.blur ?? 0) > 0;
  const bleed = hot ? 1.5 : 0;
  const inset = soft ? 0 : box.height * 0.14;
  return {
    key: `${box.id}-${box.index}`,
    className: hot ? "glitch-cell is-hot" : soft ? "glitch-cell is-soft" : "glitch-cell",
    style: {
      left: box.left - bleed,
      top: box.top + inset,
      width: box.width + bleed * 2,
      height: Math.max(1, box.height - inset * 2),
      // With nothing set here the cell inherits the host's text color.
      color: cell.highlight?.fg ?? cell.tint ?? undefined,
      background: cell.highlight?.bg ?? "transparent",
      opacity: cell.opacity ?? 1,
      filter: soft ? `blur(${cell.blur}px)` : undefined,
      "--cell-bg": cell.highlight?.bg ?? cell.tint ?? "#7ec8d2",
    },
    glyph: cell.glyph,
  };
}

/** Everything to draw over the text for this frame. */
export function paintCells(segments: GlitchSegment[], boxes: Box[]): CellPaint[] {
  const byId = new Map<number, Cell[]>();
  for (const segment of segments) {
    if (segment.type === "scramble") byId.set(segment.id, segment.cells);
  }
  const paints: CellPaint[] = [];
  for (const box of boxes) {
    const cell = byId.get(box.id)?.[box.index];
    if (!cell || isGap(cell.glyph)) continue;
    paints.push(cellPaint(box, cell));
  }
  return paints;
}

/** Slide the top half of a line a few pixels back and forth. */
function nudgePlan(line: LineBox, random: Random, reach: number): SplitPlan {
  return {
    frames: [4, -5, 3, -4, 2, -3, 0].map((shift) => [{ top: line.top, height: line.height / 2, shift: shift * reach }]),
    holdMs: 42,
    waitMs: 650 + random() * 1200,
  };
}

/** Two or three different cuts through a line, with a thin sliver above some of them. */
function tearPlan(line: LineBox, random: Random, reach: number): SplitPlan {
  const frames: SplitBand[][] = [];
  const count = 2 + Math.floor(random() * 2);
  for (let index = 0; index < count; index += 1) {
    const height = line.height * (0.26 + random() * 0.2);
    const top = line.top + line.height * (0.18 + random() * 0.42);
    const shift = line.height * (0.1 + random() * 0.22) * reach;
    const frame = [{ top, height, shift }];
    if (random() < 0.45) {
      frame.unshift({ top: line.top, height: line.height * 0.12, shift: shift * 0.7 });
    }
    frames.push(frame);
  }
  return { frames, holdMs: 100, waitMs: 420 + random() * 900 };
}

export function splitPlan(kind: SplitKind, line: LineBox, random: Random, reach = 1): SplitPlan {
  return kind === "tear" ? tearPlan(line, random, reach) : nudgePlan(line, random, reach);
}

export function firstSplitWait(kind: SplitKind, random: Random): number {
  return kind === "tear" ? 260 : 650 + random() * 1200;
}

/** The lines of text under `layer`, from the top. */
export function measureLines(host: HTMLElement, layer: HTMLElement): LineBox[] {
  const { rect: origin, scaleY } = hostMetrics(host);
  const range = document.createRange();
  if (typeof range.getClientRects !== "function") return [];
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
        const top = (rect.top - origin.top) / scaleY;
        const height = rect.height / scaleY;
        const found = lines.find((line) => Math.abs(line.top - top) < 5);
        if (found) found.height = Math.max(found.height, height);
        else lines.push({ top, height });
      }
    }
  }
  lines.sort((a, b) => a.top - b.top);
  return lines;
}

/** The line a tear should hit: usually the last, sometimes the one before it. */
export function pickLine(lines: LineBox[], random: Random): LineBox | undefined {
  return lines.length > 1 && random() < 0.4 ? lines[lines.length - 2] : lines[lines.length - 1];
}

/** Clip path for the base layer that removes each band, so a tear replaces the line instead of doubling it. */
export function clipOutBands(bands: SplitBand[]): string | undefined {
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

export function bandClip(band: SplitBand): string {
  return `inset(${band.top}px 0 calc(100% - ${band.top + band.height}px) 0)`;
}
