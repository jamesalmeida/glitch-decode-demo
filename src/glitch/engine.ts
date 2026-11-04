import type { ChipPhase } from "./chroma.ts";
import { MIXED_CHARSET } from "./charsets.ts";

export const DEFAULT_CHARSET = MIXED_CHARSET;
export const DEFAULT_CHAR_INTERVAL_MS = 16;
export const DEFAULT_SCRAMBLE_WIDTH = 8;
export const DEFAULT_SCRAMBLE_INTERVAL_MS = 40;
export const DEFAULT_HIGHLIGHT_CHANCE = 0.3;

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

export type CharPiece = { kind: "char"; ch: string };
export type ChipPiece = {
  kind: "chip";
  emoji: string;
  label: string;
  color: string;
  /** Number of text characters before this chip. */
  at: number;
};
export type Piece = CharPiece | ChipPiece;

export type GlitchSegment =
  | { type: "text"; text: string }
  | { type: "scramble"; id: number; text: string; cells: Cell[] }
  | { type: "chip"; emoji: string; label: string; color: string; phase?: ChipPhase };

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
  return /\{\{([^|{}]+)\|([^|{}]+)(?:\|([^}{}]+))?\}\}/g;
}

function appendChars(pieces: Piece[], text: string, charCount: number): number {
  for (let i = 0; i < text.length; i += 1) {
    pieces.push({ kind: "char", ch: text.charAt(i) });
    charCount += 1;
  }
  return charCount;
}

/** Split a streaming string into characters and `{{emoji|label|#color}}` chips. */
export function parsePieces(source: string): Piece[] {
  const pieces: Piece[] = [];
  let seen = 0;
  let last = 0;
  for (const match of source.matchAll(chipPattern())) {
    const start = match.index ?? 0;
    seen = appendChars(pieces, source.slice(last, start), seen);
    const color = match[3]?.trim() || "#3a3a3a";
    pieces.push({
      kind: "chip",
      emoji: match[1]?.trim() || "✦",
      label: match[2]?.trim() || "",
      color,
      at: seen,
    });
    last = start + match[0].length;
  }
  appendChars(pieces, source.slice(last), seen);
  return pieces;
}

export function countChars(pieces: Piece[]): number {
  let total = 0;
  for (const piece of pieces) {
    if (piece.kind === "char") total += 1;
  }
  return total;
}

export function toPlainText(source: string): string {
  let out = "";
  for (const piece of parsePieces(source)) {
    out += piece.kind === "char" ? piece.ch : piece.label;
  }
  return out;
}

export function sanitizeCharset(input: string): string {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charAt(i);
    if (/\s/.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    unique.push(ch);
    if (unique.length >= 80) break;
  }
  return unique.length > 0 ? unique.join("") : DEFAULT_CHARSET;
}

export function safeChipColor(input: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(input) ? input : "#3a3a3a";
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

/** Real characters currently inside the scramble window, in order. */
export function scrambleSlice(
  pieces: Piece[],
  cursor: number,
  scrambleWidth: number,
  streamComplete: boolean,
): string {
  const total = countChars(pieces);
  const revealed = Math.min(Math.max(0, cursor), total);
  const live = liveScrambleWidth(cursor, total, scrambleWidth, streamComplete);
  const start = revealed - live;
  let out = "";
  let index = 0;
  for (const piece of pieces) {
    if (piece.kind !== "char") continue;
    if (index >= revealed) break;
    if (index >= start) out += piece.ch;
    index += 1;
  }
  return out;
}

/** Walk the revealed pieces, running together characters that have a cell to paint. */
function assemble(
  pieces: Piece[],
  revealed: number,
  cellAt: (index: number, real: string) => Cell | null,
  chipPhase?: (at: number) => ChipPhase | undefined,
): GlitchSegment[] {
  const segments: GlitchSegment[] = [];
  let text = "";
  let scrambleText = "";
  let scrambleCells: Cell[] = [];
  let scrambleOrdinal = 0;
  let charIndex = 0;

  const flushText = () => {
    if (!text) return;
    segments.push({ type: "text", text });
    text = "";
  };
  const flushScramble = () => {
    if (!scrambleText) return;
    segments.push({
      type: "scramble",
      id: scrambleOrdinal,
      text: scrambleText,
      cells: scrambleCells,
    });
    scrambleOrdinal += 1;
    scrambleText = "";
    scrambleCells = [];
  };

  for (const piece of pieces) {
    if (piece.kind === "chip") {
      if (revealed >= piece.at) {
        flushText();
        flushScramble();
        segments.push({
          type: "chip",
          emoji: piece.emoji,
          label: piece.label,
          color: safeChipColor(piece.color),
          phase: chipPhase?.(piece.at),
        });
      }
      continue;
    }
    if (charIndex >= revealed) break;
    const cell = cellAt(charIndex, piece.ch);
    if (cell) {
      flushText();
      scrambleText += piece.ch;
      scrambleCells.push(cell);
    } else {
      flushScramble();
      text += piece.ch;
    }
    charIndex += 1;
  }
  flushText();
  flushScramble();
  return segments;
}

export function buildFrame(
  pieces: Piece[],
  cursor: number,
  scrambleWidth: number,
  streamComplete: boolean,
  reducedMotion: boolean,
  cells: Cell[],
): GlitchSegment[] {
  const total = countChars(pieces);
  const revealed = Math.min(Math.max(0, Math.floor(cursor)), total);
  const live = reducedMotion
    ? 0
    : liveScrambleWidth(cursor, total, scrambleWidth, streamComplete);
  const scrambleStart = revealed - live;
  return assemble(pieces, revealed, (index, real) => {
    if (index < scrambleStart) return null;
    const cell = cells[index - scrambleStart];
    return cell && cell.real === real
      ? cell
      : { real, glyph: real, highlight: null, tint: null };
  });
}

/** Same walk as `buildFrame`, but any revealed character can be live, not just a trailing window. */
export function buildChromaFrame(
  pieces: Piece[],
  cursor: number,
  cells: ReadonlyMap<number, Cell>,
  chips: ReadonlyMap<number, ChipPhase>,
): GlitchSegment[] {
  const revealed = Math.min(Math.max(0, Math.floor(cursor)), countChars(pieces));
  return assemble(
    pieces,
    revealed,
    (index) => cells.get(index) ?? null,
    (at) => chips.get(at),
  );
}

export function isGap(ch: string): boolean {
  return ch === " " || ch === "\n" || ch === "\t";
}

function rollOne(
  real: string,
  charset: string,
  chance: number,
  leading: boolean,
  look: RollLook,
): Cell {
  if (isGap(real)) return { real, glyph: real, highlight: null, tint: null };
  const alphabet = charset.length > 0 ? charset : DEFAULT_CHARSET;
  const showReal = Math.random() < (leading ? Math.min(0.14, look.realBias) : look.realBias);
  let glyph = showReal ? real : alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  if (leading && look.leadingBlock && !showReal && Math.random() < 0.35) {
    glyph = BLOCKS.charAt(Math.floor(Math.random() * BLOCKS.length));
  }
  const hot = Math.random() < (leading ? Math.max(chance, look.leadingHot) : chance);
  if (hot && look.highlights.length > 0) {
    const highlight = look.highlights[Math.floor(Math.random() * look.highlights.length)] ?? look.highlights[0];
    return { real, glyph, highlight, tint: null };
  }
  const tint =
    look.tints.length > 0 && Math.random() < 0.22
      ? (look.tints[Math.floor(Math.random() * look.tints.length)] ?? null)
      : null;
  return { real, glyph, highlight: null, tint };
}

export function rollCells(
  chars: string[],
  charset: string,
  chance: number,
  look: RollLook = CLASSIC_LOOK,
): Cell[] {
  return chars.map((real, index) => rollOne(real, charset, chance, index === chars.length - 1, look));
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
export function windowShift(prevReals: string, nextReals: string): number {
  let shift = 0;
  while (shift < prevReals.length && !nextReals.startsWith(prevReals.slice(shift))) {
    shift += 1;
  }
  return shift;
}

export function slideCells(
  prev: Cell[],
  chars: string[],
  charset: string,
  chance: number,
  force: boolean,
  look: RollLook = CLASSIC_LOOK,
): Cell[] {
  if (force || prev.length === 0) return rollCells(chars, charset, chance, look);
  const prevReals = prev.map((cell) => cell.real).join("");
  const nextReals = chars.join("");
  if (prevReals === nextReals) return prev;
  const shift = windowShift(prevReals, nextReals);
  const kept = prev.slice(shift);
  return chars.map((real, index) => {
    const existing = kept[index];
    if (existing && existing.real === real) return existing;
    return rollOne(real, charset, chance, index === chars.length - 1, look);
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

let sliceSerial = 1;

function spawnSlice(length: number, colors: readonly string[]): GlitchSlice {
  const maxSpan = Math.min(length, 10);
  const span = Math.min(
    maxSpan,
    (Math.random() < 0.4 ? 6 : 4) + Math.floor(Math.random() * Math.max(1, maxSpan - 3)),
  );
  const leadStart = Math.max(0, length - span);
  const start = Math.random() < 0.8 ? leadStart : Math.max(0, leadStart - Math.floor(Math.random() * 2));
  const color = colors[Math.floor(Math.random() * colors.length)] ?? "#8a8a90";
  return {
    id: sliceSerial++,
    start,
    span: Math.min(span, length - start),
    color,
    top: 0.28 + Math.random() * 0.42,
    height: 0,
    offsetX: Math.round((Math.random() - 0.5) * 4),
    opacity: 0.72 + Math.random() * 0.28,
    hatch: false,
    life: 1 + Math.floor(Math.random() * 2),
    thickness: 1 + Math.floor(Math.random() * 3),
  };
}

/** Age horizontal bars and keep one or two alive across the scramble window. */
export function stepSlices(
  prev: GlitchSlice[],
  length: number,
  colors: readonly string[],
): GlitchSlice[] {
  if (length < 2 || colors.length === 0) return [];
  const aged = prev
    .map((slice) => ({
      ...slice,
      life: slice.life - 1,
      offsetX: slice.offsetX + (Math.random() < 0.5 ? -1 : 2),
      span: Math.min(slice.span, Math.max(0, length - slice.start)),
    }))
    .filter((slice) => slice.life > 0 && slice.span >= 2 && slice.start >= 0 && slice.start < length);
  const target = length < 4 ? 1 : 3;
  while (aged.length < target) {
    const born = spawnSlice(length, colors);
    if (born.span < 2) break;
    aged.push(born);
  }
  return aged.slice(0, 3);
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

export function splitUnits(value: string): string[] {
  return value.split("");
}
