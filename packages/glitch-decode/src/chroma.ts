import { isGap, type Cell, type Piece } from "./engine.ts";

/** The scramble changes 20 times a second, not on every display frame. */
export const CHROMA_STEP_MS = 50;

/** Charset entries painted as a dither block rather than text, sparsest first. */
export const SHADE_GLYPHS = "░▒▓";
/** Charset entry painted as a flat block of one palette color. */
export const FILL_GLYPH = "█";

/** A chip blinks on alternate steps, then holds a split label for one more. */
const CHIP_BLINK_STEPS = 5;
const CHIP_TOTAL_STEPS = 6;

/** How far behind the head a settled character can flare back up. */
const SPARK_REACH = 90;
const SPARK_LIMIT = 3;
const SPARK_CHANCE = 0.35;
const SPARK_MIN_STEPS = 4;
const SPARK_EXTRA_STEPS = 6;

export type ChipPhase = "hidden" | "split";

type LiveChar = { age: number; life: number; spark: boolean };

export type ChromaState = {
  /** Characters the head has passed so far. */
  seen: number;
  live: ReadonlyMap<number, LiveChar>;
  /** What to paint this step, by character index. Everything else is plain text. */
  cells: ReadonlyMap<number, Cell>;
  chipAges: ReadonlyMap<number, number>;
  /** Chips still animating, by their `at` position. */
  chips: ReadonlyMap<number, ChipPhase>;
};

export type ChromaStepOptions = {
  /** Average steps a character stays live after the head passes it. */
  lifeSteps: number;
  charset: string;
  /** Colors for `FILL_GLYPH`. */
  fills: readonly string[];
  /** Let settled characters flare back up. Turn off once the stream has ended. */
  sparks: boolean;
};

export const EMPTY_CHROMA: ChromaState = {
  seen: 0,
  live: new Map(),
  cells: new Map(),
  chipAges: new Map(),
  chips: new Map(),
};

export function chromaIdle(state: ChromaState): boolean {
  return state.live.size === 0 && state.chips.size === 0;
}

function noiseCell(real: string, options: ChromaStepOptions): Cell {
  const glyph = options.charset.charAt(Math.floor(Math.random() * options.charset.length));
  if (glyph !== FILL_GLYPH || options.fills.length === 0) {
    return { real, glyph, highlight: null, tint: null, chroma: true };
  }
  const bg = options.fills[Math.floor(Math.random() * options.fills.length)] ?? "#d2fc36";
  return { real, glyph, highlight: { bg, fg: bg }, tint: null, chroma: true };
}

/** Sparse at the head, noise through the middle, the real letter by the end. */
function rollLive(real: string, char: LiveChar, options: ChromaStepOptions): Cell {
  if (char.spark) return noiseCell(real, options);
  const progress = char.age / char.life;
  if (Math.random() < 0.6 - progress * 2.6) {
    return { real, glyph: " ", highlight: null, tint: null, chroma: true };
  }
  if (Math.random() < (progress - 0.45) / 0.45) {
    return { real, glyph: real, highlight: null, tint: null, chroma: true };
  }
  return noiseCell(real, options);
}

function spawnSpark(live: Map<number, LiveChar>, text: string, cursor: number): void {
  const low = Math.max(0, cursor - SPARK_REACH);
  const range = cursor - low;
  if (range <= 0) return;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const index = low + Math.floor(Math.random() * range);
    if (live.has(index) || isGap(text.charAt(index))) continue;
    const life = SPARK_MIN_STEPS + Math.floor(Math.random() * SPARK_EXTRA_STEPS);
    live.set(index, { age: 0, life, spark: true });
    return;
  }
}

/**
 * Advance one step. Each character gets its own lifetime when the head passes
 * it, so the scramble trails off unevenly instead of sliding as a fixed window.
 */
export function stepChroma(
  prev: ChromaState,
  pieces: Piece[],
  cursor: number,
  options: ChromaStepOptions,
): ChromaState {
  if (cursor === prev.seen && chromaIdle(prev) && !options.sparks) return prev;

  const live = new Map<number, LiveChar>();
  let sparks = 0;
  for (const [index, char] of prev.live) {
    if (char.age + 1 >= char.life) continue;
    live.set(index, { ...char, age: char.age + 1 });
    if (char.spark) sparks += 1;
  }

  let text = "";
  const chipAges = new Map<number, number>();
  const chips = new Map<number, ChipPhase>();
  for (const piece of pieces) {
    if (piece.kind === "char") {
      text += piece.ch;
      continue;
    }
    if (cursor < piece.at) continue;
    const prior = prev.chipAges.get(piece.at);
    const age = prior === undefined ? 0 : Math.min(prior + 1, CHIP_TOTAL_STEPS);
    chipAges.set(piece.at, age);
    if (age < CHIP_BLINK_STEPS) chips.set(piece.at, age % 2 === 1 ? "hidden" : "split");
    else if (age < CHIP_TOTAL_STEPS) chips.set(piece.at, "split");
  }

  for (let index = prev.seen; index < cursor; index += 1) {
    if (isGap(text.charAt(index))) continue;
    const life = Math.max(3, Math.round(options.lifeSteps * (0.5 + Math.random())));
    live.set(index, { age: 0, life, spark: false });
  }

  if (options.sparks && sparks < SPARK_LIMIT && Math.random() < SPARK_CHANCE) {
    spawnSpark(live, text, prev.seen);
  }

  const cells = new Map<number, Cell>();
  for (const [index, char] of live) {
    cells.set(index, rollLive(text.charAt(index), char, options));
  }

  return { seen: cursor, live, cells, chipAges, chips };
}
