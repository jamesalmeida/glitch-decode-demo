import { EMPTY_CHROMA, burstLimitFor, chromaIdle, firstUnsettled, rewindChroma, stepChroma } from "./chroma.ts";
import {
  buildChromaFrame,
  buildFrame,
  commonPrefixLength,
  liveScrambleWidth,
  parseText,
  plainFrame,
  plainPrefix,
  plainCells,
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
import { lookFor, resolveLook, type StyleMode, type StylePreset } from "./styles.ts";
import type { DecoderOptions } from "./types.ts";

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
};

function resolveConfig(options: DecoderOptions): Config {
  const preset = resolveLook(options.variant, options.colorScheme, options.palette);
  return {
    preset,
    mode: preset.mode,
    interval: Math.max(MIN_CHAR_INTERVAL_MS, options.charIntervalMs ?? preset.charIntervalMs),
    width: Math.max(0, options.scrambleWidth ?? preset.scrambleWidth),
    rollEvery: Math.max(MIN_ROLL_MS, options.scrambleIntervalMs ?? preset.scrambleIntervalMs),
    charset: sanitizeCharset(options.charset ?? preset.charset),
    chance: options.highlightChance ?? preset.highlightChance,
    lines: options.lines ?? preset.lines,
    look: lookFor(preset),
    maxLagMs: Math.max(1, options.maxLagMs ?? DEFAULT_MAX_LAG_MS),
    streamComplete: options.streamComplete ?? false,
    reducedMotion: options.reducedMotion ?? false,
    animate: options.animate ?? true,
    sparks: options.sparks ?? true,
    chips: options.chips ?? true,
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

const paintBars: WindowPainter = (input) => {
  const { core, prev, chars, shift, force } = input;
  const cells = rolledCells(input);
  if (!core.config.lines || chars.length === 0) return { cells, slices: NO_SLICES };
  const shifted = shiftSlices(prev.slices, shift, chars.length);
  const { palette } = core.config.preset;
  const slices = force || shifted.length === 0 ? stepSlices(shifted, chars.length, palette, core.random, core.ids) : shifted;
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
      return buildFrame(core.parsed.pieces, core.cursor, width, streamComplete, false, paint.cells, core.floor);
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
      const next = stepChroma(state, core.parsed, cursor, {
        lifeSteps: (config.width * config.interval) / config.rollEvery,
        charset: config.charset,
        fills: config.preset.palette.slice(0, 2),
        sparks: config.sparks && !(config.streamComplete && cursor >= total()),
        burstLimit: burstLimitFor(config.width),
        random: core.random,
      });
      if (next === state) return false;
      core.cursor = cursor;
      state = next;
      return true;
    },
    frame: () => buildChromaFrame(core.parsed.pieces, core.cursor, state.cells, state.chips),
    slices: () => NO_SLICES,
    isDone: () => core.config.streamComplete && core.cursor >= total() && chromaIdle(state),
    settledUpTo: () => firstUnsettled(state, Math.min(core.cursor, total())),
    rewind(index) {
      state = rewindChroma(state, index);
    },
  };
}

const RUNS: Record<StyleMode, (core: Core) => ModeRun> = {
  chroma: chromaRun,
  bars: (core) => windowRun(core, paintBars),
  glyphs: (core) => windowRun(core, paintGlyphs),
  soft: (core) => windowRun(core, paintSoft),
  typewriter: (core) => windowRun(core, paintTypewriter),
};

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

  /** Set by `skip`. Later text lands at once until `reset`. */
  let skipped = false;
  /** Set by `replay`, which plays even with `animate: false`. */
  let replaying = false;
  let settled = false;

  let reveal = { acc: 0, rate: 0 };
  const makeRandom = () => (options.seed === undefined ? Math.random : mulberry32(options.seed));

  const core: Core = {
    config: resolveConfig(options),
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

  function newRun(): void {
    run = RUNS[core.config.mode](core);
  }

  function settle(): void {
    settled = true;
    replaying = false;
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
    } else if (run.isDone()) settle();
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
    const next = nextStable === stable && previous !== NO_TEXT ? previous : parseText(nextStable, core.config.chips);
    if (next === previous) return;

    const appended = nextStable.startsWith(stable);
    stable = nextStable;
    const shared = appended ? previous.chars.length : commonPrefixLength(previous.pieces, next.pieces);
    const rewritten = shared < previous.chars.length || (!appended && shared < next.chars.length);
    core.parsed = next;

    if (rewritten) {
      run.rewind(shared);
      core.cursor = Math.min(core.cursor, shared);
      core.floor = Math.min(core.floor, shared);
      dirty = true;
    }
    if (settled && next.chars.length > shared && !instant()) {
      settled = false;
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
      if (patch[key] !== options[key]) changed = true;
    }
    if (!changed) return;

    const before = core.config;
    const seedChanged = patch.seed !== undefined && patch.seed !== options.seed;
    options = { ...options, ...patch };
    core.config = resolveConfig(options);
    if (seedChanged) core.random = makeRandom();

    if (core.config.mode !== before.mode) {
      // Hand over at the head, so a new style never replays what is already on screen.
      core.cursor = Math.min(core.cursor, total());
      core.floor = core.cursor;
      newRun();
      if (!settled) dirty = true;
    }
    if (before.animate && !core.config.animate) replaying = false;
    if (settled && before.streamComplete && !core.config.streamComplete && !instant()) {
      settled = false;
      dirty = true;
    }
    if (!settled && (before.width !== core.config.width || before.reducedMotion !== core.config.reducedMotion)) dirty = true;
    if (!before.streamComplete && core.config.streamComplete) dirty = true;
    if (before.reducedMotion && !core.config.reducedMotion) core.floor = core.cursor;
  }

  function publish(): void {
    if (!dirty) return;
    for (const listener of [...listeners]) listener();
  }

  function needsFrames(): boolean {
    if (settled || motionOff()) return false;
    return total() > 0 || core.config.streamComplete;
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
    publish();
    wake();
  }

  function advance(dtMs: number): boolean {
    if (settled || motionOff()) return false;
    if (run.step(dtMs)) dirty = true;
    checkSettled();
    const changed = dirty;
    publish();
    return changed;
  }

  function build(): DecoderSnapshot {
    const { pieces } = core.parsed;
    const count = total();
    const plain = settled || motionOff();
    const revealed = Math.min(core.cursor, count);
    return {
      segments: plain ? plainFrame(pieces, revealed) : run.frame(),
      slices: plain ? NO_SLICES : run.slices(),
      settled,
      settledText: plainPrefix(pieces, plain ? revealed : run.settledUpTo()),
      revealed,
      total: count,
    };
  }

  function restart(): void {
    core.cursor = 0;
    core.floor = 0;
    core.random = makeRandom();
    core.ids = { next: 1 };
    reveal = { acc: 0, rate: 0 };
    settled = false;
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

  applyText();
  jumpIfUnanimated();
  checkSettled();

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
      applyOptions({ streamComplete: true });
      refresh();
    },
    reset(text) {
      if (text !== undefined) source = text;
      skipped = false;
      replaying = false;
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
