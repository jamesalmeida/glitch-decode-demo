import { isGap, type Cell, type ParsedText, type Random } from "./engine.ts";

/** The scramble changes 20 times a second, not on every display frame. */
export const CHROMA_STEP_MS = 50;

/** How many characters one jump can make live, as a multiple of the scramble width. */
const BURST_WIDTHS = 3;

/** Charset entries painted as a dither block rather than text, sparsest first. */
export const SHADE_GLYPHS = "░▒▓";
/** Charset entry painted as a flat block of one palette color. */
export const FILL_GLYPH = "█";

/** A chip blinks on alternate steps, then holds a split label for one more. */
const CHIP_BLINK_STEPS = 5;
const CHIP_TOTAL_STEPS = 6;

/** How far behind the head a settled character can flare back up. */
export const SPARK_REACH = 90;
export const SPARK_LIMIT = 3;
export const SPARK_CHANCE = 0.35;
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
  charset: readonly string[];
  /** Colors for `FILL_GLYPH`. */
  fills: readonly string[];
  /** Let settled characters flare back up. Turn off once the stream has ended. */
  sparks: boolean;
  /** Defaults to `SPARK_CHANCE`. */
  sparkChance?: number;
  /** Defaults to `SPARK_LIMIT`. */
  sparkLimit?: number;
  /** Most characters one step can make live, so a big jump stays cheap. Defaults to no limit. */
  burstLimit?: number;
  /** Defaults to `Math.random`. */
  random?: Random;
};

/** The largest live burst for a scramble width. */
export function burstLimitFor(scrambleWidth: number): number {
  return Math.max(1, Math.round(scrambleWidth * BURST_WIDTHS));
}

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

function noiseCell(real: string, options: ChromaStepOptions, random: Random): Cell {
  const glyph = options.charset[Math.floor(random() * options.charset.length)] ?? real;
  if (glyph !== FILL_GLYPH || options.fills.length === 0) {
    return { real, glyph, highlight: null, tint: null, chroma: true };
  }
  const bg = options.fills[Math.floor(random() * options.fills.length)] ?? "#d2fc36";
  return { real, glyph, highlight: { bg, fg: bg }, tint: null, chroma: true };
}

/** Sparse at the head, noise through the middle, the real letter by the end. */
function rollLive(real: string, char: LiveChar, options: ChromaStepOptions, random: Random): Cell {
  if (char.spark) return noiseCell(real, options, random);
  const progress = char.age / char.life;
  if (random() < 0.6 - progress * 2.6) {
    return { real, glyph: " ", highlight: null, tint: null, chroma: true };
  }
  if (random() < (progress - 0.45) / 0.45) {
    return { real, glyph: real, highlight: null, tint: null, chroma: true };
  }
  return noiseCell(real, options, random);
}

/** A cell for a character `progress` of the way through decoding, 0 to 1. */
export function chromaCell(real: string, progress: number, options: ChromaStepOptions, random: Random): Cell {
  return rollLive(real, { age: progress, life: 1, spark: false }, options, random);
}

function spawnSpark(live: Map<number, LiveChar>, chars: readonly string[], cursor: number, random: Random): void {
  const low = Math.max(0, cursor - SPARK_REACH);
  const range = cursor - low;
  if (range <= 0) return;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const index = low + Math.floor(random() * range);
    if (live.has(index) || isGap(chars[index] ?? " ")) continue;
    const life = SPARK_MIN_STEPS + Math.floor(random() * SPARK_EXTRA_STEPS);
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
  parsed: ParsedText,
  cursor: number,
  options: ChromaStepOptions,
): ChromaState {
  if (cursor === prev.seen && chromaIdle(prev) && !options.sparks) return prev;

  const random = options.random ?? Math.random;
  const { chars } = parsed;
  const live = new Map<number, LiveChar>();
  let sparks = 0;
  for (const [index, char] of prev.live) {
    if (char.age + 1 >= char.life) continue;
    live.set(index, { ...char, age: char.age + 1 });
    if (char.spark) sparks += 1;
  }

  const chipAges = new Map<number, number>();
  const chips = new Map<number, ChipPhase>();
  for (const chip of parsed.chips) {
    if (cursor < chip.at) continue;
    const prior = prev.chipAges.get(chip.at);
    const age = prior === undefined ? 0 : Math.min(prior + 1, CHIP_TOTAL_STEPS);
    chipAges.set(chip.at, age);
    if (age < CHIP_BLINK_STEPS) chips.set(chip.at, age % 2 === 1 ? "hidden" : "split");
    else if (age < CHIP_TOTAL_STEPS) chips.set(chip.at, "split");
  }

  // Past a burst the skipped characters just appear settled, so a big jump never builds thousands of cells.
  const burst = options.burstLimit ?? Number.POSITIVE_INFINITY;
  const room = Math.max(0, burst * 2 - live.size);
  const firstLive = Math.max(prev.seen, cursor - Math.min(burst, room));
  for (let index = firstLive; index < cursor; index += 1) {
    if (isGap(chars[index] ?? " ")) continue;
    const life = Math.max(3, Math.round(options.lifeSteps * (0.5 + random())));
    live.set(index, { age: 0, life, spark: false });
  }

  const sparkLimit = options.sparkLimit ?? SPARK_LIMIT;
  if (options.sparks && sparks < sparkLimit && random() < (options.sparkChance ?? SPARK_CHANCE)) {
    spawnSpark(live, chars, prev.seen, random);
  }

  const cells = new Map<number, Cell>();
  for (const [index, char] of live) {
    cells.set(index, rollLive(chars[index] ?? " ", char, options, random));
  }

  return { seen: cursor, live, cells, chipAges, chips };
}

/** Lowest character still decoding for the first time. Sparks do not count. */
export function firstUnsettled(state: ChromaState, cursor: number): number {
  let lowest = cursor;
  for (const [index, char] of state.live) {
    if (!char.spark && index < lowest) lowest = index;
  }
  return lowest;
}

/** Forget everything at or past `index`, for text that was rewritten from there. */
export function rewindChroma(state: ChromaState, index: number): ChromaState {
  const keep = <T,>(map: ReadonlyMap<number, T>) => new Map([...map].filter(([at]) => at < index));
  return {
    seen: Math.min(state.seen, index),
    live: keep(state.live),
    cells: keep(state.cells),
    chipAges: keep(state.chipAges),
    chips: keep(state.chips),
  };
}
