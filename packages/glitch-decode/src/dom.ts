import { HANDOFF_MS, announcement, type AnnounceMode } from "./announce.ts";
import { createDecoder, type Decoder, type DecoderSnapshot } from "./decoder.ts";
import type { GlitchSegment } from "./engine.ts";
import {
  bandClip,
  boxesEqual,
  clipOutBands,
  measurableCount,
  measureBoxes,
  paintCells,
  placeSlices,
  type Box,
  type CellPaint,
  type SplitBand,
} from "./paint/geometry.ts";
import { startLineTear } from "./paint/tear.ts";
import { mulberry32 } from "./random.ts";
import { resolveLook, scaleForIntensity } from "./styles.ts";
import type { DecoderOptions } from "./types.ts";

export type MountOptions = Omit<DecoderOptions, "colorScheme"> & {
  text?: string;
  /** `auto` follows `prefers-color-scheme`. Dark is the default. */
  colorScheme?: DecoderOptions["colorScheme"] | "auto";
  /** 0–1 bloom strength on the scramble zone. Default comes from the preset. */
  glow?: number;
  /** Occasional sideways tear through a line. Default comes from the preset. */
  splitGlitch?: boolean;
  announce?: AnnounceMode;
  onSettled?: () => void;
  onExited?: () => void;
  onProgress?: (progress: { revealed: number; total: number; settled: boolean }) => void;
};

export type GlitchView = Pick<Decoder, "append" | "finish" | "skip" | "replay" | "scramble" | "setText"> & {
  decoder: Decoder;
  setOptions(patch: Partial<MountOptions>): void;
  /** Stop everything and leave the element empty. */
  destroy(): void;
};

const PIXEL_STYLES = new Set(["left", "top", "width", "height"]);

function span(className: string): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = className;
  return node;
}

function applyStyle(node: HTMLElement, style: Record<string, string | number | undefined>): void {
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined) continue;
    const text = typeof value === "number" && PIXEL_STYLES.has(key) ? `${value}px` : String(value);
    node.style.setProperty(key, text);
  }
}

function paintNode({ className, style, glyph, shade }: CellPaint): HTMLElement {
  const node = span(className);
  applyStyle(node, style);
  if (shade === undefined) node.textContent = glyph ?? "";
  else {
    const dither = document.createElement("i");
    dither.dataset.shade = String(shade);
    node.append(dither);
  }
  return node;
}

function chipNode(chip: Extract<GlitchSegment, { type: "chip" }>, interactive: boolean): HTMLElement {
  const node = chip.href ? document.createElement("a") : span("");
  node.className = "glitch-chip";
  if (chip.phase) node.dataset.phase = chip.phase;
  if (node instanceof HTMLAnchorElement && chip.href) {
    node.href = chip.href;
    node.target = "_blank";
    node.rel = "noopener noreferrer";
    if (!interactive) node.tabIndex = -1;
  }
  const icon = span("glitch-chip-icon");
  icon.style.background = chip.color;
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = chip.emoji;
  node.append(icon, chip.label);
  return node;
}

function matchesMedia(query: string, fallback: boolean): boolean {
  return typeof matchMedia === "function" ? matchMedia(query).matches : fallback;
}

/**
 * Render a reply into `element`, with no framework. The element keeps its own
 * tag and classes. Load `glitch-decode/styles.css` alongside it.
 */
export function mount(element: HTMLElement, initial: MountOptions = {}): GlitchView {
  let options = initial;
  const motionQuery = "(prefers-reduced-motion: reduce)";
  const schemeQuery = "(prefers-color-scheme: dark)";

  const decoderOptions = (): DecoderOptions => {
    const { text: _text, glow: _glow, splitGlitch: _split, announce: _announce, onSettled: _settled, onExited: _exited, onProgress: _progress, ...rest } = options;
    const scheme = rest.colorScheme === "auto" ? (matchesMedia(schemeQuery, true) ? "dark" : "light") : rest.colorScheme;
    return { ...rest, colorScheme: scheme, reducedMotion: rest.reducedMotion ?? matchesMedia(motionQuery, false) };
  };

  const decoder = createDecoder({ ...decoderOptions(), text: options.text });

  const knownText = span("glitch-sr");
  const sr = span("glitch-sr");
  const flow = span("glitch-flow");
  const base = span("glitch-base");
  const layer = span("glitch-layer");
  const overlays = span("glitch-overlays");
  base.append(layer, overlays);
  flow.append(base);
  element.classList.add("glitch-decode");
  element.replaceChildren(knownText, sr, flow);

  /** Finished blocks keep their node, so a selection inside them survives. */
  const blocks = new Map<number, { text: string; node: HTMLElement }>();
  const scrambleNodes = new Map<number, HTMLElement>();
  let boxes: Box[] = [];
  let bands: SplitBand[] = [];
  let stopTear: (() => void) | null = null;
  let handoff: ReturnType<typeof setTimeout> | undefined;
  let exposed = decoder.getSnapshot().settled;
  let earlier = exposed ? decoder.getSnapshot().settledText : "";
  /** Set once `mount` has returned, so a callback can use the view it was given. */
  let started = false;
  let seenSettles = 0;
  let lastGone = false;
  let lastProgress = { revealed: decoder.getSnapshot().revealed, settled: exposed };
  let spoken: string[] = [];

  const look = () => resolveLook(options.variant, decoderOptions().colorScheme, options.palette);

  function renderText(segments: GlitchSegment[]): void {
    scrambleNodes.clear();
    const used = new Set<number>();
    const nodes: Array<HTMLElement> = [];
    for (const segment of segments) {
      if (segment.type === "chip") {
        nodes.push(chipNode(segment, exposed));
      } else if (segment.type === "scramble") {
        const node = span("glitch-pending");
        node.textContent = segment.text;
        scrambleNodes.set(segment.id, node);
        nodes.push(node);
      } else if (segment.type === "blank") {
        const node = span("glitch-blank");
        node.textContent = segment.text;
        nodes.push(node);
      } else {
        used.add(segment.start);
        const known = blocks.get(segment.start);
        if (known?.text === segment.text) {
          nodes.push(known.node);
          continue;
        }
        const node = span("");
        node.textContent = segment.text;
        blocks.set(segment.start, { text: segment.text, node });
        nodes.push(node);
      }
    }
    for (const start of blocks.keys()) if (!used.has(start)) blocks.delete(start);
    const same = nodes.length === layer.childNodes.length && nodes.every((node, index) => node === layer.childNodes[index]);
    if (!same) layer.replaceChildren(...nodes);
  }

  function renderPaint(snapshot: DecoderSnapshot): void {
    const paints = paintCells(snapshot.segments, boxes).map(paintNode);
    const slices = placeSlices(snapshot.segments, boxes, snapshot.slices).map((slice) => {
      const node = span("glitch-slice");
      applyStyle(node, { left: slice.left, top: slice.top, width: slice.width, height: slice.height });
      node.style.backgroundColor = slice.color;
      node.style.opacity = String(slice.opacity);
      node.style.setProperty("--slice", slice.color);
      return node;
    });
    overlays.replaceChildren(...paints, ...slices);
  }

  function renderBands(): void {
    for (const node of flow.querySelectorAll(":scope > .glitch-split")) node.remove();
    base.style.clipPath = look().mode === "chroma" ? (clipOutBands(bands) ?? "") : "";
    for (const band of bands) {
      const split = span("glitch-split");
      split.style.clipPath = bandClip(band);
      split.style.transform = `translateX(${band.shift}px)`;
      split.setAttribute("aria-hidden", "true");
      split.append(layer.cloneNode(true), overlays.cloneNode(true));
      flow.append(split);
    }
  }

  function syncTear(snapshot: DecoderSnapshot): void {
    const preset = look();
    const tuning = scaleForIntensity(options.intensity);
    const on =
      (options.splitGlitch ?? preset.splitGlitch) &&
      !snapshot.settled &&
      !decoderOptions().reducedMotion &&
      tuning.tearRate > 0;
    if (on && !stopTear) {
      const seed = options.seed;
      stopTear = startLineTear(
        () => flow,
        () => layer,
        (next) => {
          bands = next;
          renderBands();
        },
        {
          kind: preset.mode === "chroma" ? "tear" : "nudge",
          random: seed === undefined ? Math.random : mulberry32(seed + 1),
          rate: tuning.tearRate,
          reach: tuning.tearReach,
        },
      );
    } else if (!on && stopTear) {
      stopTear();
      stopTear = null;
      bands = [];
      renderBands();
    }
  }

  function syncRoot(snapshot: DecoderSnapshot, measured: boolean): void {
    const preset = look();
    const tuning = scaleForIntensity(options.intensity);
    const glow = Math.min(1, Math.max(0, options.glow ?? preset.glow)) * tuning.glow;
    element.classList.toggle("is-measured", measured);
    element.dataset.variant = String(preset.id);
    element.dataset.mode = preset.mode;
    element.dataset.glow = glow < 0.04 ? "off" : "on";
    element.dataset.settled = String(snapshot.settled);
    element.dataset.phase = snapshot.phase;
    element.style.setProperty("--glitch-glow", String(glow));
    element.style.setProperty("--glow-pct", `${Math.round(glow * 78)}%`);
    element.style.setProperty("--glitch-preset-a", preset.palette[0] ?? "");
    element.style.setProperty("--glitch-preset-b", preset.palette[1] ?? "");
    if (preset.glowColors) {
      element.style.setProperty("--glitch-preset-glow-a", preset.glowColors[0]);
      element.style.setProperty("--glitch-preset-glow-b", preset.glowColors[1]);
    } else {
      element.style.removeProperty("--glitch-preset-glow-a");
      element.style.removeProperty("--glitch-preset-glow-b");
    }
  }

  function syncAnnouncer(snapshot: DecoderSnapshot): void {
    const mode = options.announce ?? "sentences";
    if (mode === "off") sr.removeAttribute("aria-live");
    else {
      sr.setAttribute("aria-live", "polite");
      sr.setAttribute("aria-relevant", "additions");
    }
    const settled = snapshot.settled;
    if (!settled) {
      clearTimeout(handoff);
      handoff = undefined;
      exposed = false;
    } else if (!exposed && handoff === undefined) {
      handoff = setTimeout(() => {
        handoff = undefined;
        exposed = true;
        render();
      }, mode === "off" ? 0 : HANDOFF_MS);
    }
    const text = settled ? snapshot.settledText || decoder.getText() : snapshot.settledText;
    if (settled && exposed) earlier = text;
    const said = announcement(mode, settled, text, snapshot.phase === "waiting", earlier);
    const next = exposed ? [] : said.sentences;
    knownText.textContent = exposed ? "" : said.earlier;
    // Only ever add sentences, so each is announced once.
    const shared = spoken.length <= next.length && spoken.every((sentence, index) => sentence === next[index]);
    if (!shared) sr.replaceChildren();
    for (const sentence of next.slice(shared ? spoken.length : 0)) {
      const node = span("");
      node.textContent = sentence;
      sr.append(node);
    }
    spoken = next;
    if (exposed) flow.removeAttribute("aria-hidden");
    else flow.setAttribute("aria-hidden", "true");
  }

  function measure(snapshot: DecoderSnapshot): boolean {
    const count = measurableCount(snapshot.segments);
    const next = count === 0 ? [] : measureBoxes(flow, snapshot.segments, (id) => scrambleNodes.get(id));
    if (!boxesEqual(boxes, next)) boxes = next;
    return count === 0 || boxes.length > 0;
  }

  function fireCallbacks(snapshot: DecoderSnapshot): void {
    if (!started) return;
    const { revealed, total, settled, settleCount, phase } = snapshot;
    if (revealed !== lastProgress.revealed || settled !== lastProgress.settled) {
      lastProgress = { revealed, settled };
      options.onProgress?.({ revealed, total, settled });
    }
    if (settleCount !== seenSettles) {
      seenSettles = settleCount;
      options.onSettled?.();
    }
    const gone = phase === "gone";
    if (gone && !lastGone) options.onExited?.();
    lastGone = gone;
  }

  function render(): void {
    const snapshot = decoder.getSnapshot();
    syncAnnouncer(snapshot);
    renderText(snapshot.segments);
    const measured = measure(snapshot);
    renderPaint(snapshot);
    syncRoot(snapshot, measured);
    syncTear(snapshot);
    fireCallbacks(snapshot);
  }

  const unsubscribe = decoder.subscribe(render);
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => render());
  observer?.observe(flow);
  void document.fonts?.ready.then(() => {
    if (element.isConnected) render();
  });
  const media = typeof matchMedia === "function" ? [matchMedia(motionQuery), matchMedia(schemeQuery)] : [];
  const onMedia = () => decoder.setOptions(decoderOptions());
  for (const query of media) query.addEventListener("change", onMedia);

  render();
  decoder.start();
  // A callback can use the returned view, so anything from the first render waits until it exists.
  queueMicrotask(() => {
    started = true;
    render();
  });

  return {
    decoder,
    append: decoder.append,
    finish: decoder.finish,
    skip: decoder.skip,
    replay: decoder.replay,
    scramble: decoder.scramble,
    setText: decoder.setText,
    setOptions(patch) {
      options = { ...options, ...patch };
      if (patch.text !== undefined) decoder.update(patch.text, decoderOptions());
      else decoder.setOptions(decoderOptions());
      render();
    },
    destroy() {
      unsubscribe();
      decoder.stop();
      stopTear?.();
      clearTimeout(handoff);
      observer?.disconnect();
      for (const query of media) query.removeEventListener("change", onMedia);
      element.replaceChildren();
    },
  };
}
