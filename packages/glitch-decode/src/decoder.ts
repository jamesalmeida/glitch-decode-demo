import {
  EMPTY_CHROMA,
  burstLimitFor,
  chromaCell,
  chromaIdle,
  firstUnsettled,
  rewindChroma,
  stepChroma,
  type ChromaStepOptions,
} from "./chroma.ts";
import {
  buildChromaFrame,
  buildFrame,
  commonPrefixLength,
  graphemes,
  isGap,
  liveScrambleWidth,
  parseText,
  piecesUpTo,
  plainFrame,
  plainPrefix,
  plainCells,
  rollCell,
  sanitizeCharset,
  scrambleSlice,
  shiftSlices,
  slideCells,
  softCells,
  stableSource,
  stepSlices,
  windowShift,
  caretSlice,
  type Cell,
  type GlitchSegment,
  type GlitchSlice,
  type ParsedText,
  type Random,
  type RollLook,
  type SliceIds,
} from "./engine.ts";
import { mulberry32 } from "./random.ts";
import { lookFor, resolveLook, scaleForIntensity, type IntensityTuning, type StyleMode, type StylePreset } from "./styles.ts";
import type { DecodePhase, DecoderOptions } from "./types.ts";

/** What drives the animation. Pass your own to run the reveal on a fake clock. */
export type Scheduler = {
  now(): number;
  request(callback: (now: number) => void): number;
  cancel(handle: number): void;
  /** Call back when the page comes back into view after being hidden. */
  onResume?(callback: () => void): () => void;
};

export type DecoderSnapshot = {
  segments: GlitchSegment[];
  slices: GlitchSlice[];
  /** True once the scramble has cleared after the stream finishes. */
  settled: boolean;
  /** Finished prose so far, for assistive tech. It only ever grows while text is appended. */
  settledText: string;
  /** Characters revealed so far. */
  revealed: number;
  /** Characters received so far. */
  total: number;
  phase: DecodePhase;
  /** How many runs have played to the end. A change is the moment to fire `onSettled`. */
  settleCount: number;
};

export type Decoder = {
  setText(text: string): void;
  setOptions(patch: DecoderOptions): void;
  /** `setText` and `setOptions` with a single notification. */
  update(text: string, patch: DecoderOptions): void;
  append(chunk: string): void;
  /** Mark the stream complete. */
  finish(): void;
  /** Start again from the first character, optionally with new text. */
  reset(text?: string): void;
  /** Reveal everything now. Later text lands at once too, until `reset`. */
  skip(): void;
  /** Play the current text from the start, even with `animate: false`. */
  replay(): void;
  /** Scramble the current text where it stands and let it resolve, with no blank moment. */
  scramble(): void;
  /** Move the animation forward by this many milliseconds. Returns true if anything changed. */
  advance(dtMs: number): boolean;
  subscribe(listener: () => void): () => void;
  /** Same object until something changes, as `useSyncExternalStore` requires. */
  getSnapshot(): DecoderSnapshot;
  /** The text received so far, as passed in. */
  getText(): string;
  start(): void;
  stop(): void;
};

export const DEFAULT_MAX_LAG_MS = 1500;

/** Longest step one display frame can take, so a stall does not arrive as one big jump. */
const MAX_FRAME_MS = 48;
const FIRST_FRAME_MS = 16;
const MIN_CHAR_INTERVAL_MS = 4;
const MIN_ROLL_MS = 16;

/** A row of noise has no words. Every style can draw it, even the ones that show the real character. */
const NOISE_ROW = "▒".repeat(10);
/** Nobody wants to wait for a reply to leave. */
const EXIT_MS = 400;
/** Where a placeholder sits in the decode, so it stays noisy without ever resolving. */
const WAITING_PROGRESS = 0.3;

const NO_CELLS: Cell[] = [];
const NO_SLICES: GlitchSlice[] = [];
const NO_TEXT: ParsedText = { pieces: [], chars: [], chips: [] };

type Config = {
  preset: StylePreset;
  mode: StyleMode;
  interval: number;
  width: number;
  rollEvery: number;
  charset: string[];
  chance: number;
  lines: boolean;
  look: RollLook;
  maxLagMs: number;
  streamComplete: boolean;
  reducedMotion: boolean;
  animate: boolean;
  sparks: boolean;
  chips: NonNullable<DecoderOptions["chips"]>;
  tuning: IntensityTuning;
  morph: boolean;
  reserve: boolean;
  breaks: ReadonlySet<number> | undefined;
  placeholder: string;
};

function resolveConfig(options: DecoderOptions, finished: boolean): Config {
  const preset = resolveLook(options.variant, options.colorScheme, options.palette);
  const tuning = scaleForIntensity(options.intensity);
  const off = tuning.width === 0;
  const morph = options.transition === "morph" && preset.mode !== "typewriter" && !off;
  const placeholder = options.placeholder === true ? NOISE_ROW : options.placeholder || "";
  return {
    preset,
    // With the scramble off, every style is the same plain reveal.
    mode: off ? "glyphs" : preset.mode,
    interval: Math.max(MIN_CHAR_INTERVAL_MS, options.charIntervalMs ?? preset.charIntervalMs),
    width: Math.max(0, Math.round((options.scrambleWidth ?? preset.scrambleWidth) * tuning.width)),
    rollEvery: Math.max(MIN_ROLL_MS, options.scrambleIntervalMs ?? preset.scrambleIntervalMs),
    charset: sanitizeCharset(options.charset ?? preset.charset),
    chance: options.highlightChance ?? preset.highlightChance,
    lines: !off && (options.lines ?? preset.lines),
    look: lookFor(preset),
    maxLagMs: Math.max(1, options.maxLagMs ?? DEFAULT_MAX_LAG_MS),
    // Text that is morphing or not animated is whole, so there is no stream to wait for.
    streamComplete: finished || (options.streamComplete ?? (options.transition === "morph" || options.animate === false)),
    reducedMotion: options.reducedMotion ?? false,
    animate: options.animate ?? true,
    sparks: options.sparks ?? true,
    chips: options.chips ?? true,
    tuning,
    morph,
    reserve: options.reserveSpace ?? false,
    breaks: options.breaks && new Set(options.breaks),
    placeholder,
  };
}

/** The state every mode shares. Runs read it and move `cursor` through it. */
type Core = {
  config: Config;
  parsed: ParsedText;
  /** Characters the head has passed. A window run keeps going past the end to drain. */
  cursor: number;
  /** Nothing before this scrambles. It moves when text is rewound or a run takes over. */
  floor: number;
  random: Random;
  ids: SliceIds;
  /** Add time to the reveal. */
  accrue(dt: number): void;
  /** Take the whole characters earned so far, without going past `cap`. */
  take(cap: number): number;
};

/** One mode's animation. A new run starts whenever the mode changes. */
type ModeRun = {
  /** Returns true if the frame changed. */
  step(dt: number): boolean;
  frame(): GlitchSegment[];
  slices(): GlitchSlice[];
  /** Nothing is left to animate. */
  isDone(): boolean;
  /** Everything before this index is finished. */
  settledUpTo(): number;
  /** Text changed from this character on. */
  rewind(index: number): void;
};

type Paint = { cells: Cell[]; slices: GlitchSlice[] };

type WindowInput = {
  core: Core;
  prev: Paint;
  chars: string[];
  /** How far the window moved along the text. */
  shift: number;
  /** A re-roll is due. */
  force: boolean;
  moved: boolean;
};

type WindowPainter = (input: WindowInput) => Paint;

const paintSoft: WindowPainter = ({ prev, chars, moved }) =>
  moved ? { cells: softCells(chars), slices: NO_SLICES } : prev;

const paintTypewriter: WindowPainter = ({ core, prev, chars, moved }) => {
  if (!moved) return prev;
  const { palette } = core.config.preset;
  const caret = palette[palette.length - 1] ?? "#5c5c60";
  return { cells: plainCells(chars), slices: chars.length > 0 ? [caretSlice(chars.length - 1, caret)] : NO_SLICES };
};

function rolledCells({ core, prev, chars, force }: WindowInput): Cell[] {
  const { charset, chance, look } = core.config;
  return chars.length === 0 ? NO_CELLS : slideCells(prev.cells, chars, charset, chance, force, look, core.random);
}

const paintGlyphs: WindowPainter = (input) => ({ cells: rolledCells(input), slices: NO_SLICES });

function chromaOptions(core: Core, sparks: boolean): ChromaStepOptions {
  const { config } = core;
  return {
    lifeSteps: (config.width * config.interval) / config.rollEvery,
    charset: config.charset,
    fills: config.preset.palette.slice(0, 2),
    sparks,
    sparkChance: config.tuning.sparkChance,
    sparkLimit: config.tuning.sparkLimit,
    burstLimit: burstLimitFor(config.width),
    random: core.random,
  };
}

/** A cell for any mode, `progress` of the way from noise to the real character. */
function noiseCell(core: Core, real: string, progress: number): Cell {
  const { mode, charset, chance, look, tuning } = core.config;
  // With the scramble off nothing is ever noise, however a run got here.
  if (isGap(real) || tuning.width === 0) return { real, glyph: real, highlight: null, tint: null };
  if (mode === "chroma") return chromaCell(real, progress, chromaOptions(core, false), core.random);
  if (mode === "typewriter") return { real, glyph: real, highlight: null, tint: null };
  if (mode === "soft") {
    return { real, glyph: real, highlight: null, tint: null, blur: 0.4 + (1 - progress) * 6.5, opacity: 0.4 + progress * 0.6 };
  }
  return rollCell(real, charset, chance, look, core.random);
}

const paintBars: WindowPainter = (input) => {
  const { core, prev, chars, shift, force } = input;
  const cells = rolledCells(input);
  if (!core.config.lines || chars.length === 0) return { cells, slices: NO_SLICES };
  const shifted = shiftSlices(prev.slices, shift, chars.length);
  const { palette } = core.config.preset;
  const limit = core.config.tuning.hairlines;
  const slices = force || shifted.length === 0 ? stepSlices(shifted, chars.length, palette, core.random, core.ids, limit) : shifted;
  return { cells, slices };
};

/** Styles where the scramble is a window that trails the head. */
function windowRun(core: Core, painter: WindowPainter): ModeRun {
  let paint: Paint = { cells: NO_CELLS, slices: NO_SLICES };
  let rollAcc = 0;

  const total = () => core.parsed.chars.length;
  const cap = () => (core.config.streamComplete ? total() + core.config.width : total());

  return {
    step(dt) {
      core.accrue(dt);
      const before = core.cursor;
      core.cursor = Math.min(cap(), core.cursor + core.take(cap() - core.cursor));
      const moved = core.cursor !== before;
      rollAcc += dt;
      const force = rollAcc >= core.config.rollEvery;
      if (force) rollAcc = 0;
      if (!moved && !force) return false;

      const { width, streamComplete } = core.config;
      const chars = scrambleSlice(core.parsed.chars, core.cursor, width, streamComplete, core.floor);
      const shift = windowShift(paint.cells.map((cell) => cell.real), chars);
      const next = painter({ core, prev: paint, chars, shift, force, moved });
      const cells = next.cells.length === 0 ? NO_CELLS : next.cells;
      const slices = next.slices.length === 0 ? NO_SLICES : next.slices;
      const changed = moved || cells !== paint.cells || slices !== paint.slices;
      paint = { cells, slices };
      return changed;
    },
    frame() {
      const { width, streamComplete } = core.config;
      const { reserve, breaks } = core.config;
      return buildFrame(core.parsed.pieces, core.cursor, width, streamComplete, false, paint.cells, core.floor, reserve, breaks);
    },
    slices: () => paint.slices,
    isDone: () => core.config.streamComplete && (core.cursor >= cap() || total() === 0),
    settledUpTo() {
      const { width, streamComplete } = core.config;
      const revealed = Math.min(core.cursor, total());
      return Math.max(revealed - liveScrambleWidth(core.cursor, total(), width, streamComplete), core.floor);
    },
    rewind() {
      paint = { cells: NO_CELLS, slices: NO_SLICES };
    },
  };
}

function chromaRun(core: Core): ModeRun {
  let state = { ...EMPTY_CHROMA, seen: core.cursor };
  let rollAcc = 0;

  const total = () => core.parsed.chars.length;

  return {
    step(dt) {
      const { config } = core;
      core.accrue(dt);
      rollAcc += dt;
      if (rollAcc < config.rollEvery) return false;
      rollAcc %= config.rollEvery;
      const cursor = Math.min(total(), core.cursor + core.take(total() - core.cursor));
      const sparks = config.sparks && !(config.streamComplete && cursor >= total());
      const next = stepChroma(state, core.parsed, cursor, chromaOptions(core, sparks));
      if (next === state) return false;
      core.cursor = cursor;
      state = next;
      return true;
    },
    frame: () =>
      buildChromaFrame(core.parsed.pieces, core.cursor, state.cells, state.chips, core.config.reserve, core.config.breaks),
    slices: () => NO_SLICES,
    isDone: () => core.config.streamComplete && core.cursor >= total() && chromaIdle(state),
    settledUpTo: () => firstUnsettled(state, Math.min(core.cursor, total())),
    rewind(index) {
      state = rewindChroma(state, index);
    },
  };
}

const NO_CHIPS = new Map<number, never>();

/**
 * Scramble everything from `start` on where it stands, and let it resolve left
 * to right. The layout is already the new text, so nothing jumps.
 */
function morphRun(core: Core, start: number): ModeRun {
  const live = new Map<number, { age: number; life: number }>();
  let cells = new Map<number, Cell>();
  let covered = start;
  let rollAcc = 0;

  const total = () => core.parsed.chars.length;

  function cover(): void {
    const { width, interval, rollEvery } = core.config;
    const base = Math.max(4, (width * interval) / rollEvery);
    const span = Math.max(1, total() - start);
    for (let index = covered; index < total(); index += 1) {
      if (isGap(core.parsed.chars[index] ?? " ")) continue;
      const life = Math.round(base * (1 + (index - start) / span) + core.random() * 2);
      live.set(index, { age: 0, life });
    }
    covered = Math.max(covered, total());
  }

  function roll(): void {
    const next = new Map<number, Cell>();
    for (const [index, char] of live) {
      next.set(index, noiseCell(core, core.parsed.chars[index] ?? " ", char.age / char.life));
    }
    cells = next;
  }

  cover();
  roll();
  core.cursor = total();

  return {
    step(dt) {
      rollAcc += dt;
      if (rollAcc < core.config.rollEvery) return false;
      rollAcc %= core.config.rollEvery;
      cover();
      core.cursor = total();
      for (const [index, char] of live) {
        if (char.age + 1 >= char.life) live.delete(index);
        else live.set(index, { ...char, age: char.age + 1 });
      }
      roll();
      return true;
    },
    frame: () => buildChromaFrame(core.parsed.pieces, core.cursor, cells, NO_CHIPS, false, core.config.breaks),
    slices: () => NO_SLICES,
    isDone: () => live.size === 0 && covered >= total(),
    settledUpTo() {
      let lowest = total();
      for (const index of live.keys()) lowest = Math.min(lowest, index);
      return lowest;
    },
    rewind(index) {
      for (const key of live.keys()) if (key >= index) live.delete(key);
      covered = Math.min(covered, index);
      cover();
      roll();
    },
  };
}

/** Run the reveal backward: characters go live ahead of the head and blank out behind it. */
function exitRun(core: Core, from: number): ModeRun {
  const band = Math.max(4, Math.min(core.config.width || 8, 16));
  const rate = Math.max(from / EXIT_MS, 1 / core.config.interval);
  // Text that never showed stays out of it, or the element would grow as it left.
  const pieces = piecesUpTo(core.parsed.pieces, from);
  let head = from;
  let cells = new Map<number, Cell>();
  let rollAcc = 0;

  const roll = () => {
    const next = new Map<number, Cell>();
    const top = Math.ceil(head);
    for (let index = Math.max(0, top - band); index < top; index += 1) {
      next.set(index, noiseCell(core, core.parsed.chars[index] ?? " ", 0.3));
    }
    cells = next;
  };

  return {
    step(dt) {
      head = Math.max(0, head - dt * rate);
      rollAcc += dt;
      if (rollAcc >= core.config.rollEvery) {
        rollAcc = 0;
        roll();
      }
      return true;
    },
    frame: () => buildChromaFrame(pieces, Math.ceil(head), cells, NO_CHIPS, true, core.config.breaks),
    slices: () => NO_SLICES,
    isDone: () => head <= 0,
    settledUpTo: () => 0,
    rewind() {},
  };
}

const RUNS: Record<StyleMode, (core: Core) => ModeRun> = {
  chroma: chromaRun,
  bars: (core) => windowRun(core, paintBars),
  glyphs: (core) => windowRun(core, paintGlyphs),
  soft: (core) => windowRun(core, paintSoft),
  typewriter: (core) => windowRun(core, paintTypewriter),
};

function sameChips(left: DecoderOptions["chips"], right: DecoderOptions["chips"]): boolean {
  if (left === right) return true;
  return Array.isArray(left) && Array.isArray(right) && JSON.stringify(left) === JSON.stringify(right);
}

function frameScheduler(): Scheduler {
  const hasFrames = typeof requestAnimationFrame === "function";
  return {
    now: () => performance.now(),
    request: hasFrames
      ? (callback) => requestAnimationFrame(callback)
      : (callback) => setTimeout(() => callback(performance.now()), FIRST_FRAME_MS) as unknown as number,
    cancel: hasFrames ? (handle) => cancelAnimationFrame(handle) : (handle) => clearTimeout(handle),
    onResume(callback) {
      if (typeof document === "undefined") return () => {};
      const onChange = () => {
        if (document.visibilityState === "visible") callback();
      };
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
  };
}

/**
 * The reveal, with no React and no DOM. Feed it text, read snapshots, and either
 * `start()` it on animation frames or drive it yourself with `advance()`.
 */
export function createDecoder(
  initial: DecoderOptions & { text?: string } = {},
  scheduler: Scheduler = frameScheduler(),
): Decoder {
  const { text: initialText = "", ...initialOptions } = initial;
  let options: DecoderOptions = initialOptions;
  let source = initialText;
  let stable = "";

  /** Set by `finish`. It outlives option updates, and `reset` clears it. */
  let finished = false;
  /** Set by `skip`. Later text lands at once until `reset`. */
  let skipped = false;
  /** Set by `replay`, which plays even with `animate: false`. */
  let replaying = false;
  let settled = false;
  /** A run is under way, so settling counts as finishing one. */
  let playing = false;
  let settleCount = 0;

  let reveal = { acc: 0, rate: 0 };
  const makeRandom = () => (options.seed === undefined ? Math.random : mulberry32(options.seed));

  const core: Core = {
    config: resolveConfig(options, false),
    parsed: NO_TEXT,
    cursor: 0,
    floor: 0,
    random: makeRandom(),
    ids: { next: 1 },
    accrue(dt) {
      const base = 1 / core.config.interval;
      const backlog = core.parsed.chars.length - core.cursor;
      // Hold the raised rate until the backlog is gone. Recomputing it each frame would decay forever.
      reveal.rate = backlog <= 0 ? base : Math.max(reveal.rate, base, backlog / core.config.maxLagMs);
      reveal.acc += dt * reveal.rate;
    },
    take(cap) {
      const steps = Math.floor(reveal.acc);
      if (steps <= 0) return 0;
      reveal.acc -= steps;
      if (steps >= cap) reveal.acc = 0;
      return Math.max(0, Math.min(steps, cap));
    },
  };

  let run = RUNS[core.config.mode](core);
  /** Old characters past the end of the text, dissolving. */
  let ghosts: Cell[] = NO_CELLS;
  let ghostAcc = 0;
  /** The `chips` option the current parse used. */
  let parsedChips: Config["chips"] = core.config.chips;
  /** Set while `exiting` plays. */
  let exit: ModeRun | null = null;
  let gone = false;
  let waitingCells: Cell[] = NO_CELLS;
  let snapshot: DecoderSnapshot | null = null;
  let dirty = true;

  const listeners = new Set<() => void>();
  let started = false;
  let running = false;
  let handle = 0;
  let lastFrame: number | null = null;
  let stopResume: (() => void) | undefined;

  const total = () => core.parsed.chars.length;
  /** Text shows at once and counts as settled. */
  const instant = () => skipped || (!core.config.animate && !replaying);
  const motionOff = () => core.config.reducedMotion;
  const waiting = () => !settled && total() === 0 && core.config.placeholder !== "" && !core.config.streamComplete;

  function rollPlaceholder(): void {
    waitingCells = graphemes(core.config.placeholder).map((real) => noiseCell(core, real, WAITING_PROGRESS));
    dirty = true;
  }

  function dissolve(chars: readonly string[]): void {
    ghosts = motionOff() || chars.length === 0 ? NO_CELLS : chars.map((real) => noiseCell(core, real, 0.3));
    ghostAcc = 0;
  }

  function stepGhosts(dt: number): void {
    ghostAcc += dt;
    if (ghostAcc < core.config.rollEvery) return;
    ghostAcc %= core.config.rollEvery;
    const keep = Math.floor(ghosts.length * 0.7);
    ghosts = ghosts.slice(0, keep).map((cell) => noiseCell(core, cell.real, 0.3));
    dirty = true;
  }

  /** Dissolving characters ride along after the text as one more scramble run. */
  function withTail(segments: GlitchSegment[], cells: Cell[]): GlitchSegment[] {
    if (cells.length === 0) return segments;
    let id = 0;
    for (const segment of segments) if (segment.type === "scramble") id = segment.id + 1;
    const text = cells.map((cell) => cell.real).join("");
    return [...segments, { type: "scramble", id, text, cells, start: total() }];
  }

  function newRun(): void {
    run = RUNS[core.config.mode](core);
  }

  function settle(): void {
    settled = true;
    replaying = false;
    ghosts = NO_CELLS;
    waitingCells = NO_CELLS;
    if (playing) settleCount += 1;
    playing = false;
    core.cursor = total();
    core.floor = total();
    reveal = { acc: 0, rate: 0 };
    newRun();
    dirty = true;
  }

  function checkSettled(): void {
    if (settled) return;
    if (instant()) settle();
    else if (motionOff()) {
      if (core.config.streamComplete) settle();
    } else if (run.isDone() && ghosts.length === 0) {
      // A finished morph can still be waiting on the stream, so a normal run takes over.
      if (core.config.streamComplete) settle();
      else {
        core.floor = core.cursor;
        newRun();
      }
    }
  }

  /** Text that shows at once has no reveal to wait for. */
  function jumpIfUnanimated(): void {
    if ((instant() || motionOff()) && core.cursor !== total()) {
      core.cursor = total();
      core.floor = total();
      dirty = true;
    }
  }

  function applyText(): void {
    const chipsOn = core.config.chips !== false;
    const nextStable = stableSource(source, core.config.streamComplete, chipsOn);
    const previous = core.parsed;
    const chipsChanged = parsedChips !== core.config.chips;
    if (nextStable === stable && previous !== NO_TEXT && !chipsChanged) return;
    const next = parseText(nextStable, core.config.chips);
    parsedChips = core.config.chips;

    // Chips can change what the same string means, so that case compares what was parsed.
    const appended = nextStable.startsWith(stable) && !chipsChanged;
    stable = nextStable;
    const shared = appended ? previous.chars.length : commonPrefixLength(previous.pieces, next.pieces);
    const rewritten = shared < previous.chars.length || (!appended && shared < next.chars.length);
    const wasWaiting = previous.chars.length === 0 && waitingCells.length > 0;
    core.parsed = next;
    if (settled || gone || chipsChanged) dirty = true;

    if (wasWaiting && next.chars.length > 0) {
      // The placeholder dissolves while the reply takes over its place.
      ghosts = motionOff() || settled || instant() ? NO_CELLS : waitingCells;
      waitingCells = NO_CELLS;
      dirty = true;
    }
    if (rewritten && core.config.morph && !instant() && !motionOff()) {
      dissolve(previous.chars.slice(next.chars.length));
      settled = false;
      playing = true;
      core.floor = shared;
      run = morphRun(core, shared);
      dirty = true;
      return;
    }
    if (rewritten) {
      run.rewind(shared);
      core.cursor = Math.min(core.cursor, shared);
      core.floor = Math.min(core.floor, shared);
      dirty = true;
    }
    if (settled && next.chars.length > shared && !instant()) {
      settled = false;
      playing = true;
      core.cursor = shared;
      core.floor = shared;
      newRun();
      dirty = true;
    }
    if (next.chips.length !== previous.chips.length) dirty = true;
    if (core.cursor > total() + core.config.width) core.cursor = total();
  }

  function applyOptions(patch: DecoderOptions): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof DecoderOptions>) {
      if (key === "chips" ? !sameChips(patch.chips, options.chips) : patch[key] !== options[key]) changed = true;
    }
    if (!changed) return;

    const before = core.config;
    const seedChanged = patch.seed !== undefined && patch.seed !== options.seed;
    // An inline array is new on every render, so keep the old one while it says the same thing.
    const chips = sameChips(patch.chips, options.chips) ? options.chips : patch.chips;
    // Only a real change to false undoes `finish()`, not the same prop arriving again.
    if (patch.streamComplete === false && options.streamComplete !== false) finished = false;
    options = { ...options, ...patch, chips };
    core.config = resolveConfig(options, finished);
    if (seedChanged) core.random = makeRandom();

    if (core.config.mode !== before.mode) {
      // Hand over at the head, so a new style never replays what is already on screen.
      core.cursor = Math.min(core.cursor, total());
      core.floor = core.cursor;
      newRun();
      if (!settled) dirty = true;
    }
    if (before.animate && !core.config.animate) replaying = false;
    const streamReopened = before.streamComplete && !core.config.streamComplete && before.animate === core.config.animate;
    if (settled && streamReopened && !instant()) {
      settled = false;
      playing = true;
      dirty = true;
    }
    if (!settled && (before.width !== core.config.width || before.reducedMotion !== core.config.reducedMotion)) dirty = true;
    if (!before.streamComplete && core.config.streamComplete) dirty = true;
    if (before.reducedMotion && !core.config.reducedMotion) {
      // Everything on screen is finished, so the animation picks up at the head.
      core.floor = core.cursor;
      newRun();
    }
    if (before.reserve !== core.config.reserve || before.placeholder !== core.config.placeholder) dirty = true;
    if (!before.reducedMotion && core.config.reducedMotion) ghosts = NO_CELLS;
    if (Boolean(options.exiting) !== (exit !== null || gone)) applyExit();
  }

  function applyExit(): void {
    dirty = true;
    if (!options.exiting) {
      exit = null;
      gone = false;
      return;
    }
    if (motionOff()) {
      gone = true;
      return;
    }
    exit = exitRun(core, Math.min(core.cursor, total()));
  }

  function publish(): void {
    if (!dirty) return;
    for (const listener of [...listeners]) listener();
  }

  function needsFrames(): boolean {
    if (gone) return false;
    if (exit) return true;
    if (settled || motionOff()) return false;
    return total() > 0 || core.config.streamComplete || waiting();
  }

  function onFrame(now: number): void {
    const dt = lastFrame === null ? FIRST_FRAME_MS : Math.min(MAX_FRAME_MS, Math.max(0, now - lastFrame));
    lastFrame = now;
    advance(dt);
    if (!started) return;
    if (needsFrames()) {
      handle = scheduler.request(onFrame);
    } else {
      running = false;
      lastFrame = null;
    }
  }

  function wakeWaiting(): void {
    if (waiting() && waitingCells.length === 0) rollPlaceholder();
  }

  function wake(): void {
    if (!started || running || !needsFrames()) return;
    running = true;
    lastFrame = null;
    handle = scheduler.request(onFrame);
  }

  function refresh(): void {
    applyText();
    jumpIfUnanimated();
    checkSettled();
    wakeWaiting();
    publish();
    wake();
  }

  function advance(dtMs: number): boolean {
    if (exit) {
      exit.step(dtMs);
      dirty = true;
      if (exit.isDone()) {
        exit = null;
        gone = true;
      }
    } else if (waiting() && !motionOff()) {
      ghostAcc += dtMs;
      if (ghostAcc >= core.config.rollEvery) {
        ghostAcc %= core.config.rollEvery;
        rollPlaceholder();
      }
    } else if (settled || motionOff()) {
      return false;
    } else {
      if (run.step(dtMs)) dirty = true;
      if (ghosts.length > 0) stepGhosts(dtMs);
      checkSettled();
    }
    const changed = dirty;
    publish();
    return changed;
  }

  function phase(): DecodePhase {
    if (gone) return "gone";
    if (exit) return "exiting";
    if (settled) return "settled";
    return waiting() ? "waiting" : "decoding";
  }

  function build(): DecoderSnapshot {
    const { pieces } = core.parsed;
    const count = total();
    const plain = settled || motionOff();
    const revealed = Math.min(core.cursor, count);
    const base = { slices: NO_SLICES, settled, revealed, total: count, phase: phase(), settleCount };
    const { reserve, breaks } = core.config;
    if (gone) return { ...base, segments: plainFrame(pieces, 0, true, breaks), settledText: "" };
    if (exit) return { ...base, segments: exit.frame(), settledText: plainPrefix(pieces, revealed) };
    if (waiting()) {
      const { placeholder } = core.config;
      const segments: GlitchSegment[] = motionOff()
        ? [{ type: "text", text: placeholder, start: 0 }]
        : withTail([], waitingCells);
      return { ...base, segments, settledText: placeholder === NOISE_ROW ? "" : placeholder };
    }
    return {
      ...base,
      segments: withTail(plain ? plainFrame(pieces, revealed, reserve, breaks) : run.frame(), ghosts),
      slices: plain ? NO_SLICES : run.slices(),
      settledText: plainPrefix(pieces, plain ? revealed : run.settledUpTo()),
    };
  }

  function restart(): void {
    core.cursor = 0;
    core.floor = 0;
    core.random = makeRandom();
    core.ids = { next: 1 };
    reveal = { acc: 0, rate: 0 };
    settled = false;
    playing = !instant();
    ghosts = NO_CELLS;
    waitingCells = NO_CELLS;
    newRun();
    dirty = true;
  }

  function catchUp(): void {
    if (settled || motionOff() || core.cursor >= total()) return;
    core.cursor = total();
    reveal = { acc: 0, rate: 0 };
    dirty = true;
    publish();
  }

  playing = !instant();
  applyText();
  jumpIfUnanimated();
  checkSettled();
  if (waiting()) rollPlaceholder();
  if (options.exiting) applyExit();

  return {
    setText(text) {
      source = text;
      refresh();
    },
    setOptions(patch) {
      applyOptions(patch);
      refresh();
    },
    update(text, patch) {
      source = text;
      applyOptions(patch);
      refresh();
    },
    append(chunk) {
      source += chunk;
      refresh();
    },
    finish() {
      finished = true;
      const before = core.config;
      core.config = resolveConfig(options, finished);
      if (!before.streamComplete) dirty = true;
      refresh();
    },
    reset(text) {
      if (text !== undefined) source = text;
      skipped = false;
      replaying = false;
      finished = false;
      core.config = resolveConfig(options, finished);
      stable = "";
      core.parsed = NO_TEXT;
      restart();
      refresh();
    },
    skip() {
      if (settled) return;
      skipped = true;
      refresh();
    },
    replay() {
      if (motionOff()) return;
      skipped = false;
      replaying = true;
      restart();
      refresh();
    },
    scramble() {
      if (motionOff() || total() === 0 || core.config.tuning.width === 0) return;
      skipped = false;
      replaying = true;
      settled = false;
      playing = true;
      core.floor = 0;
      run = morphRun(core, 0);
      dirty = true;
      refresh();
    },
    advance,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      if (dirty || !snapshot) {
        snapshot = build();
        dirty = false;
      }
      return snapshot;
    },
    getText: () => source,
    start() {
      if (started) return;
      started = true;
      stopResume = scheduler.onResume?.(catchUp);
      wake();
    },
    stop() {
      started = false;
      running = false;
      lastFrame = null;
      scheduler.cancel(handle);
      stopResume?.();
      stopResume = undefined;
    },
  };
}
