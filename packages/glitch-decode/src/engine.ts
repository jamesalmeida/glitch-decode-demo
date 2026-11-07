import type { ChipPhase } from "./chroma.ts";
import { MIXED_CHARSET } from "./charsets.ts";

export const DEFAULT_CHARSET = MIXED_CHARSET;

/** Anything that returns a number in [0, 1), like `Math.random`. */
export type Random = () => number;

export type Highlight = { bg: string; fg: string };

export type Cell = {
  real: string;
  glyph: string;
  highlight: Highlight | null;
  tint: string | null;
  /** Soft-blur styles only. */
  blur?: number;
  opacity?: number;
  /** Chroma split styles only. Paint with the color fringes instead of a glow. */
  chroma?: boolean;
};

export type GlitchSlice = {
  id: number;
  start: number;
  span: number;
  color: string;
  /** 0–1 from the top of the line box. */
  top: number;
  /** 0–1 of the line box height. */
  height: number;
  offsetX: number;
  opacity: number;
  hatch: boolean;
  life: number;
  /** Hairline thickness in CSS pixels. Omit for a fractional block such as the caret. */
  thickness?: number;
};

export type RollLook = {
  highlights: Highlight[];
  tints: string[];
  realBias: number;
  leadingHot: number;
  leadingBlock: boolean;
};

/** One visible character, which can be several UTF-16 code units. */
export type CharPiece = { kind: "char"; ch: string };
export type ChipData = {
  emoji: string;
  label: string;
  color: string;
  /** Only `http:` and `https:` URLs are rendered as links. */
  href?: string;
  /** Number of text characters before this chip. */
  at: number;
};
export type ChipPiece = ChipData & { kind: "chip" };
export type Piece = CharPiece | ChipPiece;

/** `pieces` as written, with its characters and chips also listed apart. */
export type ParsedText = { pieces: Piece[]; chars: string[]; chips: ChipPiece[] };

export type GlitchSegment =
  /** Finished text. `start` is its first character, and a block with no live cells never changes. */
  | { type: "text"; text: string; start: number }
  | { type: "scramble"; id: number; text: string; cells: Cell[]; start: number }
  | { type: "chip"; emoji: string; label: string; color: string; href?: string; phase?: ChipPhase }
  /** Holds space for text that is not showing. */
  | { type: "blank"; text: string; start: number };

const HIGHLIGHTS: Highlight[] = [
  { bg: "#e4ff3a", fg: "#1a1a1a" },
  { bg: "#ff4ec8", fg: "#1a1014" },
  { bg: "#f7f7f7", fg: "#1a1a1a" },
  { bg: "#c6ff4a", fg: "#142006" },
  { bg: "#3c3c3c", fg: "#f3f3f3" },
  { bg: "#7dff6b", fg: "#10210e" },
];

const TINTS = ["#e9ff6a", "#ff8adf", "#ffffff", "#b8ff7a"];
const BLOCKS = "█▓▒░";

export const CLASSIC_LOOK: RollLook = {
  highlights: HIGHLIGHTS,
  tints: TINTS,
  realBias: 0.34,
  leadingHot: 0.62,
  leadingBlock: true,
};

function chipPattern(): RegExp {
  return /\{\{([^\s|{}]+)\|([^|{}]+)\|(#[0-9a-fA-F]{3,8})(?:\|([^\s|{}]+))?\}\}/g;
}

/** What a marker can look like before it has finished arriving. */
const OPEN_MARKER = /^\{\{(?:[^\s|{}]*(?:\|[^|{}]*(?:\|#?[0-9a-fA-F]{0,8}(?:\|[^\s|{}]*)?)?)?)?\}?$/;
const MAX_MARKER_LENGTH = 400;

type Segmenter = { segment(input: string): Iterable<{ segment: string }> };
let cachedSegmenter: Segmenter | null | undefined;

function segmenter(): Segmenter | null {
  if (cachedSegmenter === undefined) {
    cachedSegmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  }
  return cachedSegmenter;
}

function splitRun(run: string, out: string[]): void {
  const parts = segmenter();
  if (parts) for (const part of parts.segment(run)) out.push(part.segment);
  else out.push(...Array.from(run));
}

/**
 * Split text into visible characters. ASCII takes a fast path, and only the
 * runs around other characters pay for the segmenter.
 */
export function graphemes(value: string): string[] {
  const out: string[] = [];
  let index = 0;
  while (index < value.length) {
    const next = index + 1;
    const plain = value.charCodeAt(index) < 0x80 && (next === value.length || value.charCodeAt(next) < 0x80);
    if (plain) {
      out.push(value.charAt(index));
      index = next;
      continue;
    }
    // A combining mark joins the ASCII character before it, so a run ends at the first ASCII pair.
    let end = next;
    while (end < value.length) {
      const pair = value.charCodeAt(end) < 0x80 && (end + 1 === value.length || value.charCodeAt(end + 1) < 0x80);
      if (pair) break;
      end += 1;
    }
    splitRun(value.slice(index, end), out);
    index = end;
  }
  return out;
}

function appendChars(pieces: Piece[], text: string, charCount: number): number {
  const chars = graphemes(text);
  for (const ch of chars) pieces.push({ kind: "char", ch });
  return charCount + chars.length;
}

/**
 * Split a streaming string into characters and `{{emoji|label|#color}}` chips.
 * Pass `chips: false` to treat markers as plain text, or an array to add chips
 * that did not come from the string.
 */
export function parsePieces(source: string, chips: boolean | readonly ChipData[] = true): Piece[] {
  const pieces: Piece[] = [];
  let seen = 0;
  let last = 0;
  if (chips !== false) {
    for (const match of source.matchAll(chipPattern())) {
      const start = match.index ?? 0;
      seen = appendChars(pieces, source.slice(last, start), seen);
      pieces.push({
        kind: "chip",
        emoji: match[1] ?? "✦",
        label: match[2]?.trim() ?? "",
        color: match[3] ?? "#3a3a3a",
        href: match[4],
        at: seen,
      });
      last = start + match[0].length;
    }
  }
  appendChars(pieces, source.slice(last), seen);
  return Array.isArray(chips) ? mergeChips(pieces, chips) : pieces;
}

function mergeChips(pieces: Piece[], chips: readonly ChipData[]): Piece[] {
  const sorted = [...chips].sort((left, right) => left.at - right.at);
  const merged: Piece[] = [];
  let next = 0;
  let seen = 0;
  const place = () => {
    while (next < sorted.length && (sorted[next]?.at ?? 0) <= seen) {
      const chip = sorted[next];
      if (chip) merged.push({ ...chip, kind: "chip", at: seen });
      next += 1;
    }
  };
  for (const piece of pieces) {
    if (piece.kind === "char") {
      place();
      seen += 1;
    }
    merged.push(piece);
  }
  place();
  // A chip past the end of the text waits there until the text reaches it.
  while (next < sorted.length) {
    const chip = sorted[next];
    if (chip) merged.push({ ...chip, kind: "chip" });
    next += 1;
  }
  return merged;
}

export function parseText(source: string, chips: boolean | readonly ChipData[] = true): ParsedText {
  const pieces = parsePieces(source, chips);
  const parsed: ParsedText = { pieces, chars: [], chips: [] };
  for (const piece of pieces) {
    if (piece.kind === "char") parsed.chars.push(piece.ch);
    else parsed.chips.push(piece);
  }
  return parsed;
}

function endsWithOpenMarker(source: string): number {
  const open = source.lastIndexOf("{{");
  if (open !== -1) {
    const tail = source.slice(open);
    if (tail.length <= MAX_MARKER_LENGTH && OPEN_MARKER.test(tail)) return open;
  }
  return source.endsWith("{") ? source.length - 1 : -1;
}

function lastGrapheme(source: string): string {
  return graphemes(source.slice(-32)).at(-1) ?? "";
}

/**
 * Hold back the part of a stream that could still change: a marker that has
 * not closed, or a final character a later token could extend, such as an
 * emoji waiting on a skin tone. Everything is released once the stream ends.
 */
export function stableSource(source: string, streamComplete: boolean, chips = true): string {
  if (streamComplete) return source;
  let stable = source;
  if (chips) {
    const open = endsWithOpenMarker(stable);
    if (open !== -1) stable = stable.slice(0, open);
  }
  if (stable.length > 0 && stable.charCodeAt(stable.length - 1) >= 0x80) {
    stable = stable.slice(0, stable.length - lastGrapheme(stable).length);
  }
  return stable;
}

export function countChars(pieces: Piece[]): number {
  let total = 0;
  for (const piece of pieces) {
    if (piece.kind === "char") total += 1;
  }
  return total;
}

export function toPlainText(source: string, chips: boolean | readonly ChipData[] = true): string {
  let out = "";
  for (const piece of parsePieces(source, chips)) {
    out += piece.kind === "char" ? piece.ch : piece.label;
  }
  return out;
}

/** The parse cut off after `limit` characters. */
export function piecesUpTo(pieces: Piece[], limit: number): Piece[] {
  const kept: Piece[] = [];
  let seen = 0;
  for (const piece of pieces) {
    if (piece.kind === "char") {
      if (seen >= limit) break;
      seen += 1;
    }
    kept.push(piece);
  }
  return kept;
}

/** The first `limit` characters of a parse, with chips swapped for their labels. */
export function plainPrefix(pieces: Piece[], limit: number): string {
  let out = "";
  let seen = 0;
  for (const piece of pieces) {
    if (piece.kind === "chip") {
      if (piece.at <= limit) out += piece.label;
      continue;
    }
    if (seen >= limit) break;
    out += piece.ch;
    seen += 1;
  }
  return out;
}

function samePiece(left: Piece | undefined, right: Piece | undefined): boolean {
  if (!left || !right || left.kind !== right.kind) return false;
  if (left.kind === "char" && right.kind === "char") return left.ch === right.ch;
  if (left.kind !== "chip" || right.kind !== "chip") return false;
  return (
    left.label === right.label &&
    left.at === right.at &&
    left.emoji === right.emoji &&
    left.color === right.color &&
    left.href === right.href
  );
}

/** How many characters two parses share from the start. A chip counts as a whole. */
export function commonPrefixLength(previous: Piece[], next: Piece[]): number {
  const limit = Math.min(previous.length, next.length);
  let shared = 0;
  for (let index = 0; index < limit; index += 1) {
    if (!samePiece(previous[index], next[index])) break;
    if (previous[index]?.kind === "char") shared += 1;
  }
  return shared;
}

/** The usable glyphs in a charset, each one a whole visible character. */
export function sanitizeCharset(input: string): string[] {
  const unique = new Set<string>();
  for (const ch of graphemes(input)) {
    if (/\s/.test(ch)) continue;
    unique.add(ch);
    if (unique.size >= 80) break;
  }
  return unique.size > 0 ? [...unique] : graphemes(DEFAULT_CHARSET);
}

export function safeChipColor(input: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(input) ? input : "#3a3a3a";
}

/** Chip text can come from a model, so anything but a web link is dropped. */
export function safeChipHref(input: string | undefined): string | undefined {
  if (!input) return undefined;
  try {
    const { protocol } = new URL(input);
    return protocol === "https:" || protocol === "http:" ? input : undefined;
  } catch {
    return undefined;
  }
}

/** How many revealed characters are still inside the scramble window. */
export function liveScrambleWidth(
  cursor: number,
  total: number,
  scrambleWidth: number,
  streamComplete: boolean,
): number {
  const width = Math.max(0, scrambleWidth);
  const revealed = Math.min(Math.max(0, cursor), total);
  const base = Math.min(width, revealed);
  if (!streamComplete) return base;
  const extra = Math.max(0, cursor - total);
  return Math.max(0, base - extra);
}

export function isSettled(
  cursor: number,
  total: number,
  scrambleWidth: number,
  streamComplete: boolean,
  reducedMotion: boolean,
): boolean {
  if (!streamComplete) return false;
  if (reducedMotion) return cursor >= total;
  return cursor >= total + Math.max(0, scrambleWidth);
}

/** Real characters currently inside the scramble window, in order. Nothing before `floor` scrambles. */
export function scrambleSlice(
  chars: readonly string[],
  cursor: number,
  scrambleWidth: number,
  streamComplete: boolean,
  floor = 0,
): string[] {
  const total = chars.length;
  const revealed = Math.min(Math.max(0, cursor), total);
  const live = liveScrambleWidth(cursor, total, scrambleWidth, streamComplete);
  return chars.slice(Math.max(revealed - live, floor), revealed);
}

/** Text splits on fixed boundaries, so a finished block keeps its DOM node, and any selection in it. */
const TEXT_BLOCK = 256;

/** Walk the revealed pieces, running together characters that have a cell to paint. */
function assemble(
  pieces: Piece[],
  revealed: number,
  cellAt: (index: number, real: string) => Cell | null,
  chipPhase?: (at: number) => ChipPhase | undefined,
  reserve = false,
  breaks?: ReadonlySet<number>,
): GlitchSegment[] {
  const segments: GlitchSegment[] = [];
  let text = "";
  let textStart = 0;
  let blank = "";
  let blankStart = 0;
  let scrambleText = "";
  let scrambleStart = 0;
  let scrambleCells: Cell[] = [];
  let scrambleOrdinal = 0;
  let charIndex = 0;
  let previous = "";

  const flushText = () => {
    if (!text) return;
    segments.push({ type: "text", text, start: textStart });
    text = "";
  };
  const flushBlank = () => {
    if (!blank) return;
    segments.push({ type: "blank", text: blank, start: blankStart });
    blank = "";
  };
  const flushScramble = () => {
    if (!scrambleText) return;
    segments.push({
      type: "scramble",
      id: scrambleOrdinal,
      text: scrambleText,
      cells: scrambleCells,
      start: scrambleStart,
    });
    scrambleOrdinal += 1;
    scrambleText = "";
    scrambleCells = [];
  };

  for (const piece of pieces) {
    if (piece.kind === "chip") {
      if (revealed >= piece.at || reserve) {
        flushText();
        flushScramble();
        flushBlank();
        segments.push({
          type: "chip",
          emoji: piece.emoji,
          label: piece.label,
          color: safeChipColor(piece.color),
          href: safeChipHref(piece.href),
          phase: revealed >= piece.at ? chipPhase?.(piece.at) : "hidden",
        });
      }
      continue;
    }
    if (breaks?.has(charIndex)) {
      flushText();
      flushScramble();
      flushBlank();
    }
    if (charIndex >= revealed) {
      if (!reserve) break;
      flushText();
      flushScramble();
      if (!blank) blankStart = charIndex;
      blank += piece.ch;
      charIndex += 1;
      continue;
    }
    const cell = cellAt(charIndex, piece.ch);
    if (cell) {
      flushText();
      if (!scrambleText) scrambleStart = charIndex;
      scrambleText += piece.ch;
      scrambleCells.push(cell);
    } else {
      flushScramble();
      // Never split a run of newlines, or a paragraph gap would change size when a block boundary lands in it.
      if (charIndex % TEXT_BLOCK === 0 && piece.ch !== "\n" && previous !== "\n") flushText();
      if (!text) textStart = charIndex;
      text += piece.ch;
    }
    previous = piece.ch;
    charIndex += 1;
  }
  flushText();
  flushScramble();
  flushBlank();
  return segments;
}

/** Everything up to `revealed`, with nothing live. */
export function plainFrame(
  pieces: Piece[],
  revealed: number,
  reserve = false,
  breaks?: ReadonlySet<number>,
): GlitchSegment[] {
  return assemble(pieces, revealed, () => null, undefined, reserve, breaks);
}

export function buildFrame(
  pieces: Piece[],
  cursor: number,
  scrambleWidth: number,
  streamComplete: boolean,
  reducedMotion: boolean,
  cells: Cell[],
  floor = 0,
  reserve = false,
  breaks?: ReadonlySet<number>,
): GlitchSegment[] {
  const total = countChars(pieces);
  const revealed = Math.min(Math.max(0, Math.floor(cursor)), total);
  const live = reducedMotion
    ? 0
    : liveScrambleWidth(cursor, total, scrambleWidth, streamComplete);
  const scrambleStart = Math.max(revealed - live, floor);
  return assemble(
    pieces,
    revealed,
    (index, real) => {
      if (index < scrambleStart) return null;
      const cell = cells[index - scrambleStart];
      return cell && cell.real === real
        ? cell
        : { real, glyph: real, highlight: null, tint: null };
    },
    undefined,
    reserve,
    breaks,
  );
}

/** Same walk as `buildFrame`, but any revealed character can be live, not just a trailing window. */
export function buildChromaFrame(
  pieces: Piece[],
  cursor: number,
  cells: ReadonlyMap<number, Cell>,
  chips: ReadonlyMap<number, ChipPhase>,
  reserve = false,
  breaks?: ReadonlySet<number>,
): GlitchSegment[] {
  const revealed = Math.min(Math.max(0, Math.floor(cursor)), countChars(pieces));
  return assemble(
    pieces,
    revealed,
    (index) => cells.get(index) ?? null,
    (at) => chips.get(at),
    reserve,
    breaks,
  );
}

export function isGap(ch: string): boolean {
  return ch === " " || ch === "\n" || ch === "\t";
}

function pick<T>(list: readonly T[], random: Random): T | undefined {
  return list[Math.floor(random() * list.length)];
}

function rollOne(
  real: string,
  charset: readonly string[],
  chance: number,
  leading: boolean,
  look: RollLook,
  random: Random,
): Cell {
  if (isGap(real)) return { real, glyph: real, highlight: null, tint: null };
  const showReal = random() < (leading ? Math.min(0.14, look.realBias) : look.realBias);
  let glyph = showReal ? real : (pick(charset, random) ?? real);
  if (leading && look.leadingBlock && !showReal && random() < 0.35) {
    glyph = BLOCKS.charAt(Math.floor(random() * BLOCKS.length));
  }
  const hot = random() < (leading ? Math.max(chance, look.leadingHot) : chance);
  if (hot && look.highlights.length > 0) {
    const highlight = pick(look.highlights, random) ?? look.highlights[0] ?? null;
    return { real, glyph, highlight, tint: null };
  }
  const tint = look.tints.length > 0 && random() < 0.22 ? (pick(look.tints, random) ?? null) : null;
  return { real, glyph, highlight: null, tint };
}

/** One rolled cell away from the head. */
export function rollCell(
  real: string,
  charset: readonly string[],
  chance: number,
  look: RollLook = CLASSIC_LOOK,
  random: Random = Math.random,
): Cell {
  return rollOne(real, charset, chance, false, look, random);
}

export function rollCells(
  chars: string[],
  charset: readonly string[],
  chance: number,
  look: RollLook = CLASSIC_LOOK,
  random: Random = Math.random,
): Cell[] {
  return chars.map((real, index) => rollOne(real, charset, chance, index === chars.length - 1, look, random));
}

export function softCells(chars: string[]): Cell[] {
  const last = Math.max(1, chars.length - 1);
  return chars.map((real, index) => {
    const lead = index / last;
    return {
      real,
      glyph: real,
      highlight: null,
      tint: null,
      blur: 0.4 + lead * 6.5,
      opacity: 0.4 + (1 - lead) * 0.6,
    };
  });
}

export function plainCells(chars: string[]): Cell[] {
  return chars.map((real) => ({ real, glyph: real, highlight: null, tint: null }));
}

/** Keep glyphs that are still inside the window; roll only the new edge. */
export function windowShift(prevReals: readonly string[], nextReals: readonly string[]): number {
  let shift = 0;
  while (shift < prevReals.length) {
    const kept = prevReals.length - shift;
    let matches = kept <= nextReals.length;
    for (let index = 0; matches && index < kept; index += 1) {
      matches = prevReals[shift + index] === nextReals[index];
    }
    if (matches) break;
    shift += 1;
  }
  return shift;
}

export function slideCells(
  prev: Cell[],
  chars: string[],
  charset: readonly string[],
  chance: number,
  force: boolean,
  look: RollLook = CLASSIC_LOOK,
  random: Random = Math.random,
): Cell[] {
  if (force || prev.length === 0) return rollCells(chars, charset, chance, look, random);
  const prevReals = prev.map((cell) => cell.real);
  if (prevReals.length === chars.length && prevReals.every((real, index) => real === chars[index])) return prev;
  const kept = prev.slice(windowShift(prevReals, chars));
  return chars.map((real, index) => {
    const existing = kept[index];
    if (existing && existing.real === real) return existing;
    return rollOne(real, charset, chance, index === chars.length - 1, look, random);
  });
}

export function shiftSlices(slices: GlitchSlice[], shift: number, length: number): GlitchSlice[] {
  if (length <= 0) return [];
  if (shift === 0) {
    return slices
      .filter((slice) => slice.start < length)
      .map((slice) => ({ ...slice, span: Math.min(slice.span, length - slice.start) }))
      .filter((slice) => slice.span > 0);
  }
  return slices
    .map((slice) => ({ ...slice, start: slice.start - shift }))
    .filter((slice) => slice.start < length && slice.start + slice.span > 0)
    .map((slice) => {
      const start = Math.max(0, slice.start);
      const end = Math.min(length, slice.start + slice.span);
      return { ...slice, start, span: end - start };
    })
    .filter((slice) => slice.span > 0);
}

/** Where new slice ids come from. Each decoder has its own, so seeded runs match. */
export type SliceIds = { next: number };

function spawnSlice(length: number, colors: readonly string[], random: Random, ids: SliceIds): GlitchSlice {
  const maxSpan = Math.min(length, 10);
  const span = Math.min(
    maxSpan,
    (random() < 0.4 ? 6 : 4) + Math.floor(random() * Math.max(1, maxSpan - 3)),
  );
  const leadStart = Math.max(0, length - span);
  const start = random() < 0.8 ? leadStart : Math.max(0, leadStart - Math.floor(random() * 2));
  const color = pick(colors, random) ?? "#8a8a90";
  const id = ids.next;
  ids.next += 1;
  return {
    id,
    start,
    span: Math.min(span, length - start),
    color,
    top: 0.28 + random() * 0.42,
    height: 0,
    offsetX: Math.round((random() - 0.5) * 4),
    opacity: 0.72 + random() * 0.28,
    hatch: false,
    life: 1 + Math.floor(random() * 2),
    thickness: 1 + Math.floor(random() * 3),
  };
}

/** Age horizontal bars and keep one or two alive across the scramble window. */
export function stepSlices(
  prev: GlitchSlice[],
  length: number,
  colors: readonly string[],
  random: Random = Math.random,
  ids: SliceIds = { next: 1 },
  limit = 3,
): GlitchSlice[] {
  if (length < 2 || colors.length === 0) return [];
  const aged = prev
    .map((slice) => ({
      ...slice,
      life: slice.life - 1,
      offsetX: slice.offsetX + (random() < 0.5 ? -1 : 2),
      span: Math.min(slice.span, Math.max(0, length - slice.start)),
    }))
    .filter((slice) => slice.life > 0 && slice.span >= 2 && slice.start >= 0 && slice.start < length);
  const target = length < 4 ? Math.min(1, limit) : limit;
  while (aged.length < target) {
    const born = spawnSlice(length, colors, random, ids);
    if (born.span < 2) break;
    aged.push(born);
  }
  return aged.slice(0, limit);
}

export function caretSlice(index: number, color: string): GlitchSlice {
  return {
    id: 0,
    start: index,
    span: 1,
    color,
    top: 0.12,
    height: 0.76,
    offsetX: 0,
    opacity: 0.9,
    hatch: false,
    life: 1,
  };
}
