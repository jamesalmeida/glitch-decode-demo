import {
  createContext,
  createElement,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import Markdown, { type Components, type Options as MarkdownOptions } from "react-markdown";
import remarkGfm from "remark-gfm";
import remend from "remend";
import type { AnnounceMode } from "./announce.ts";
import type { Decoder, DecoderSnapshot } from "./decoder.ts";
import { graphemes, type GlitchSegment } from "./engine.ts";
import { GlitchPaint } from "./paint/GlitchPaint.tsx";
import { GlitchText } from "./paint/GlitchText.tsx";
import { useCellBoxes } from "./paint/useCellBoxes.ts";
import { scaleForIntensity } from "./styles.ts";
import type { GlitchDecodeOptions } from "./types.ts";
import { useAnnouncer } from "./useAnnouncer.ts";
import { useGlitchDecode } from "./useGlitchDecode.ts";
import { useIsomorphicLayoutEffect } from "./useIsomorphicLayoutEffect.ts";

/** Just enough of a hast tree to walk it. */
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

export type MarkdownPlan = {
  /** The rendered text in reading order, with a newline after each block. */
  plain: string;
  /** Where each run starts, so no segment crosses from one element into another. */
  breaks: number[];
};

const RUN_TAG = "glitch-run";

/** A block stays out of the DOM until the reveal reaches it, or empty shells would show up early. */
const BLOCK_TAGS = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
] as const;

const BLOCKS = new Set<string>(BLOCK_TAGS);
const NO_TEXT_DIRECTLY = new Set(["root", "ul", "ol", "table", "thead", "tbody", "tr", "blockquote"]);

/**
 * Give every text node a `[start, end)` range over the rendered text, and wrap
 * it in a run. This is what lets one reveal move through nested Markdown.
 */
export function numberRuns(tree: HastNode, scrambleCode = false): MarkdownPlan {
  let offset = 0;
  let plain = "";
  const breaks: number[] = [];

  const walk = (node: HastNode, inPre: boolean) => {
    const name = node.tagName ?? node.type;
    const children: HastNode[] = [];
    for (const child of node.children ?? []) {
      if (child.type === "text") {
        const value = child.value ?? "";
        // The newlines between blocks are not content.
        if (!inPre && NO_TEXT_DIRECTLY.has(name) && value.trim() === "") {
          children.push(child);
          continue;
        }
        const start = offset;
        offset += graphemes(value).length;
        plain += value;
        breaks.push(start);
        children.push({
          type: "element",
          tagName: RUN_TAG,
          properties: { dataStart: start, dataEnd: offset, dataPlain: inPre && !scrambleCode ? "true" : undefined },
          children: [child],
        });
        continue;
      }
      if (child.type === "element") {
        const tag = child.tagName ?? "";
        const block = BLOCKS.has(tag);
        if (block) child.properties = { ...child.properties, dataGlitchAt: offset };
        walk(child, inPre || tag === "pre");
        if (block && !plain.endsWith("\n")) {
          plain += "\n";
          offset += 1;
        }
      }
      children.push(child);
    }
    node.children = children;
  };

  walk(tree, false);
  return { plain: plain.trimEnd(), breaks };
}

type RunContext = {
  decoder: Decoder | null;
  /** The whole reply shows at once, so nothing needs the decoder. This is what server output gets. */
  instant: boolean;
  /** False while the text is hidden from assistive tech, so links must stay out of the tab order. */
  interactive: boolean;
  register: (id: number, node: HTMLElement | null) => void;
};

const Runs = createContext<RunContext>({ decoder: null, instant: true, interactive: true, register: () => {} });

type RunView = "hidden" | "whole" | GlitchSegment[];

function viewOf(snapshot: DecoderSnapshot, start: number, end: number): RunView {
  if (snapshot.phase === "settled") return "whole";
  const inside: GlitchSegment[] = [];
  for (const segment of snapshot.segments) {
    if (segment.type === "chip") continue;
    if (segment.start >= start && segment.start < end) inside.push(segment);
  }
  if (inside.length === 0) return snapshot.revealed >= end ? "whole" : "hidden";
  const finished = snapshot.revealed >= end && inside.every((segment) => segment.type === "text");
  return finished ? "whole" : inside;
}

const FINISHED: DecoderSnapshot = {
  segments: [],
  slices: [],
  settled: true,
  settledText: "",
  revealed: Number.POSITIVE_INFINITY,
  total: 0,
  phase: "settled",
  settleCount: 0,
};
const noSubscribe = () => () => {};

/** Only runs near the live edge change from frame to frame, so only they re-render. */
function useSelected<T>(key: string, select: (snapshot: DecoderSnapshot) => T): T {
  const { decoder } = useContext(Runs);
  const cache = useRef<{ snapshot: DecoderSnapshot; key: string; value: T } | null>(null);
  const read = () => {
    const snapshot = decoder?.getSnapshot() ?? FINISHED;
    // A run can grow without the snapshot changing, so its range is part of the key.
    if (cache.current?.snapshot !== snapshot || cache.current.key !== key) {
      cache.current = { snapshot, key, value: select(snapshot) };
    }
    return cache.current.value;
  };
  return useSyncExternalStore(decoder?.subscribe ?? noSubscribe, read, read);
}

type RunProps = { "data-start": number; "data-end": number; "data-plain"?: string; children?: ReactNode };

function GlitchRun({ "data-start": start, "data-end": end, "data-plain": plain, children }: RunProps) {
  const { instant, interactive, register } = useContext(Runs);
  const range = `${start}-${end}`;
  const view = useSelected(range, (snapshot) => viewOf(snapshot, Number(start), Number(end)));
  const revealed = useSelected(range, (snapshot) => (plain ? snapshot.revealed : 0));
  if (instant || view === "whole") return <>{children}</>;
  if (view === "hidden") return null;
  if (plain) return <>{graphemes(String(children)).slice(0, Math.max(0, revealed - Number(start))).join("")}</>;
  return <GlitchText segments={view} register={register} interactive={interactive} />;
}

type BlockProps = { node?: unknown; "data-glitch-at"?: number };

function makeBlock(tag: string) {
  return function Block({ node: _node, "data-glitch-at": at, ...props }: BlockProps) {
    const { instant } = useContext(Runs);
    const reached = useSelected(String(at), (snapshot) => snapshot.phase !== "decoding" || snapshot.revealed > Number(at ?? 0));
    return instant || reached ? createElement(tag, props) : null;
  };
}

function Link({ node: _node, ...props }: ComponentProps<"a"> & { node?: unknown }) {
  const { interactive } = useContext(Runs);
  return <a {...props} tabIndex={interactive ? undefined : -1} />;
}

const RUN_COMPONENTS = {
  [RUN_TAG]: GlitchRun,
  a: Link,
  ...Object.fromEntries(BLOCK_TAGS.map((tag) => [tag, makeBlock(tag)])),
} as unknown as Components;

export type GlitchMarkdownProps = Omit<GlitchDecodeOptions, "chips" | "breaks" | "transition" | "placeholder"> & {
  /** The Markdown so far. */
  text: string;
  /** Scramble code blocks too. They reveal plainly by default, so they stay readable. */
  scrambleCode?: boolean;
  /** Fix partial Markdown while it streams. The default closes open syntax with `remend`. Pass `null` to turn it off. */
  repair?: ((markdown: string) => string) | null;
  /** Run after GitHub Flavored Markdown. */
  remarkPlugins?: MarkdownOptions["remarkPlugins"];
  /** Run before the reveal numbers the text, so highlighter spans are already in place. */
  rehypePlugins?: MarkdownOptions["rehypePlugins"];
  /** Your own elements. Block tags you replace are no longer held back until the reveal reaches them. */
  components?: Components;
  /** 0–1 bloom strength on the scramble zone. Default comes from the preset. */
  glow?: number;
  announce?: AnnounceMode;
  className?: string;
  style?: CSSProperties;
};

const NO_PLUGINS: NonNullable<MarkdownOptions["rehypePlugins"]> = [];

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
}

/** A table only forms once its delimiter row matches the header. */
function delimiterMatches(header: string | undefined, delimiter: string | undefined): boolean {
  if (header === undefined || delimiter === undefined) return false;
  if (!/^\s*\|?[\s:|-]+$/.test(delimiter)) return false;
  const cells = tableCells(delimiter);
  return cells.length === tableCells(header).length && cells.every((cell) => cell.includes("-"));
}

/** The start of a table with no delimiter row yet would show as raw pipes, then snap into a table. */
function holdOpenTable(markdown: string): string {
  const lines = markdown.split("\n");
  let end = lines.length;
  while (end > 0 && lines[end - 1]?.trim() === "") end -= 1;
  let first = end;
  while (first > 0 && lines[first - 1]?.trimStart().startsWith("|")) first -= 1;
  if (first === end || delimiterMatches(lines[first], lines[first + 1])) return markdown;
  return lines.slice(0, first).join("\n");
}

/**
 * Hold back what could still become Markdown syntax, then let `remend` close
 * anything left open. A lone `*` or a line that is only `#` would otherwise
 * flash as raw text before it turns into something else.
 */
function repairStream(markdown: string): string {
  const held = holdOpenTable(markdown)
    .replace(/[*_~`]+$/, "")
    .replace(/(^|\n)[ \t]*(?:#{1,6}|[-+*]|>|\d+[.)])[ \t]*$/, "$1");
  return remend(held);
}
const EMPTY_PLAN: MarkdownPlan = { plain: "", breaks: [] };

/**
 * Reveal Markdown as it streams. Keep whichever styles you already use for
 * rendered Markdown: this only decides what is showing. Line tears are off here,
 * because a tear renders the content twice and a full tree is too much to copy.
 */
export function GlitchMarkdown({
  text,
  scrambleCode = false,
  repair = repairStream,
  remarkPlugins,
  rehypePlugins = NO_PLUGINS,
  components,
  glow,
  announce = "sentences",
  className,
  style,
  ...options
}: GlitchMarkdownProps) {
  const pending = useRef<MarkdownPlan>(EMPTY_PLAN);
  const [plan, setPlan] = useState(EMPTY_PLAN);
  const whole = options.streamComplete ?? (options.animate === false || (options.trigger ?? "mount") !== "mount");
  const source = whole || !repair ? text : repair(text);

  const plugins = useMemo(
    () => [
      ...(rehypePlugins ?? []),
      () => (tree: unknown) => {
        pending.current = numberRuns(tree as HastNode, scrambleCode);
      },
    ],
    [rehypePlugins, scrambleCode],
  );
  const remark = useMemo(() => [remarkGfm, ...(remarkPlugins ?? [])], [remarkPlugins]);
  const merged = useMemo(() => ({ ...RUN_COMPONENTS, ...components }), [components]);

  // The Markdown only changes with the text, not on every frame of the reveal.
  const rendered = useMemo(
    () => (
      <Markdown remarkPlugins={remark} rehypePlugins={plugins} components={merged}>
        {source}
      </Markdown>
    ),
    [source, remark, plugins, merged],
  );

  useIsomorphicLayoutEffect(() => {
    if (pending.current.plain !== plan.plain) setPlan(pending.current);
  });

  // The plan lands a beat after the first render, and empty text must not settle before it does.
  const planned = plan.plain !== "" || text.trim() === "";
  const decoded = useGlitchDecode(plan.plain, {
    ...options,
    streamComplete: planned ? options.streamComplete : false,
    chips: false,
    breaks: plan.breaks,
  });
  const { decoder, preset, segments, slices, settled, settledText, phase } = decoded;

  const flowRef = useRef<HTMLDivElement>(null);
  const { boxes, measured, register } = useCellBoxes(flowRef, segments);
  const { earlier, sentences, exposed } = useAnnouncer(settled, settledText, announce, phase === "waiting", options.resetKey);
  const glowAmount = Math.min(1, Math.max(0, glow ?? preset.glow)) * scaleForIntensity(options.intensity).glow;

  const context = useMemo<RunContext>(
    () => ({ decoder, instant: options.animate === false, interactive: exposed, register }),
    [decoder, options.animate, exposed, register],
  );

  const cssVars = {
    "--glitch-glow": glowAmount,
    "--glow-pct": `${Math.round(glowAmount * 78)}%`,
    "--glitch-preset-a": preset.palette[0],
    "--glitch-preset-b": preset.palette[1],
    "--glitch-preset-glow-a": preset.glowColors?.[0],
    "--glitch-preset-glow-b": preset.glowColors?.[1],
  } as CSSProperties;

  return (
    <div
      className={["glitch-decode", "glitch-markdown", className, measured ? "is-measured" : ""].filter(Boolean).join(" ")}
      style={{ ...style, ...cssVars }}
      data-variant={preset.id}
      data-mode={preset.mode}
      data-glow={glowAmount < 0.04 ? "off" : "on"}
      data-settled={settled ? "true" : "false"}
      data-phase={phase}
    >
      {earlier ? <div className="glitch-sr">{earlier}</div> : null}
      <div
        className="glitch-sr"
        aria-live={announce === "off" ? undefined : "polite"}
        aria-relevant={announce === "off" ? undefined : "additions"}
      >
        {sentences.map((sentence, index) => (
          <span key={index}>{sentence}</span>
        ))}
      </div>
      <div ref={flowRef} className="glitch-flow" aria-hidden={exposed || options.animate === false ? undefined : true}>
        <div className="glitch-base">
          <div className="glitch-layer">
            <Runs.Provider value={context}>{rendered}</Runs.Provider>
          </div>
          <GlitchPaint segments={segments} slices={slices} boxes={boxes} />
        </div>
      </div>
    </div>
  );
}
