export const DEFAULT_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&@</#=%*+$^~";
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
  | { type: "chip"; emoji: string; label: string; color: string };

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
  const segments: GlitchSegment[] = [];
  let text = "";
  let scrambleText = "";
  let scrambleCells: Cell[] = [];
  let scrambleOrdinal = 0;
  let charIndex = 0;
  let cellIndex = 0;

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
        });
      }
      continue;
    }
    if (charIndex >= revealed) break;
    if (charIndex >= scrambleStart) {
      flushText();
      const cell = cells[cellIndex];
      const resolved =
        cell && cell.real === piece.ch
          ? cell
          : { real: piece.ch, glyph: piece.ch, highlight: null, tint: null };
      scrambleText += piece.ch;
      scrambleCells.push(resolved);
      cellIndex += 1;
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

function isGap(ch: string): boolean {
  return ch === " " || ch === "\n" || ch === "\t";
}

function rollOne(real: string, charset: string, chance: number, leading: boolean): Cell {
  if (isGap(real)) return { real, glyph: real, highlight: null, tint: null };
  const alphabet = charset.length > 0 ? charset : DEFAULT_CHARSET;
  const showReal = Math.random() < (leading ? 0.12 : 0.34);
  let glyph = showReal
    ? real
    : alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  if (leading && !showReal && Math.random() < 0.35) {
    glyph = BLOCKS.charAt(Math.floor(Math.random() * BLOCKS.length));
  }
  const hot = Math.random() < (leading ? Math.max(chance, 0.62) : chance);
  if (hot) {
    const highlight = HIGHLIGHTS[Math.floor(Math.random() * HIGHLIGHTS.length)] ?? HIGHLIGHTS[0];
    return { real, glyph, highlight, tint: null };
  }
  const tint =
    Math.random() < 0.3 ? (TINTS[Math.floor(Math.random() * TINTS.length)] ?? null) : null;
  return { real, glyph, highlight: null, tint };
}

export function rollCells(chars: string[], charset: string, chance: number): Cell[] {
  return chars.map((real, index) => rollOne(real, charset, chance, index === chars.length - 1));
}

/** Keep glyphs that are still inside the window; roll only the new edge. */
export function slideCells(
  prev: Cell[],
  chars: string[],
  charset: string,
  chance: number,
  force: boolean,
): Cell[] {
  if (force || prev.length === 0) return rollCells(chars, charset, chance);
  const prevReals = prev.map((cell) => cell.real).join("");
  const nextReals = chars.join("");
  if (prevReals === nextReals) return prev;
  let shift = 0;
  while (shift < prevReals.length && !nextReals.startsWith(prevReals.slice(shift))) {
    shift += 1;
  }
  const kept = prev.slice(shift);
  return chars.map((real, index) => {
    const existing = kept[index];
    if (existing && existing.real === real) return existing;
    return rollOne(real, charset, chance, index === chars.length - 1);
  });
}

export function splitUnits(value: string): string[] {
  return value.split("");
}
