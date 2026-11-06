import { memo, type ReactNode } from "react";
import type { ChipPhase } from "../chroma.ts";
import type { GlitchSegment } from "../engine.ts";

type ChipSegment = Extract<GlitchSegment, { type: "chip" }>;

export type ChipRenderContext = {
  /** Keep this on your element as `data-phase`, or the Chroma blink stops working. */
  phase: ChipPhase | undefined;
  /** False while the text is hidden from assistive tech. A link must not be focusable then. */
  interactive: boolean;
};

export type RenderChip = (chip: ChipSegment, context: ChipRenderContext) => ReactNode;

export type GlitchTextProps = {
  segments: GlitchSegment[];
  /** From `useCellBoxes`. Leave it out for a copy that is not measured. */
  register?: (id: number, node: HTMLElement | null) => void;
  /** Shorten blank lines to a fixed gap. Only safe when newlines never enter a scramble run. */
  tightBreaks?: boolean;
  /** Links stay out of the tab order while this is false. Defaults to true. */
  interactive?: boolean;
  renderChip?: RenderChip;
};

/** A blank line is a full line tall. Swap it for a shorter gap. */
function renderParagraphs(text: string) {
  return text
    .split("\n\n")
    .flatMap((part, index) => (index === 0 ? [part] : [<span key={index} className="glitch-para" />, part]));
}

/** Finished text never re-renders, so a selection inside it survives the stream. */
const TextBlock = memo(function TextBlock({ text, tight }: { text: string; tight: boolean }) {
  return <span>{tight ? renderParagraphs(text) : text}</span>;
});

function Chip({ chip, interactive }: { chip: ChipSegment; interactive: boolean }) {
  const content = (
    <>
      <span className="glitch-chip-icon" style={{ background: chip.color }} aria-hidden="true">
        {chip.emoji}
      </span>
      {chip.label}
    </>
  );
  if (!chip.href) {
    return (
      <span className="glitch-chip" data-phase={chip.phase}>
        {content}
      </span>
    );
  }
  return (
    <a
      className="glitch-chip"
      data-phase={chip.phase}
      href={chip.href}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={interactive ? undefined : -1}
    >
      {content}
    </a>
  );
}

/** The real text in layout order. Scramble runs stay in the flow, so glyphs can never move the line. */
export function GlitchText({ segments, register, tightBreaks = false, interactive = true, renderChip }: GlitchTextProps) {
  return segments.map((segment, index) => {
    if (segment.type === "text") {
      return <TextBlock key={`t-${segment.start}`} text={segment.text} tight={tightBreaks} />;
    }
    if (segment.type === "blank") {
      return (
        <span key={`b-${segment.start}`} className="glitch-blank">
          {segment.text}
        </span>
      );
    }
    if (segment.type === "chip") {
      const key = `c-${index}-${segment.label}`;
      if (renderChip) return <ChipSlot key={key}>{renderChip(segment, { phase: segment.phase, interactive })}</ChipSlot>;
      return <Chip key={key} chip={segment} interactive={interactive} />;
    }
    return (
      <span
        key={`s-${segment.id}`}
        className="glitch-pending"
        ref={register ? (node) => register(segment.id, node) : undefined}
      >
        {segment.text}
      </span>
    );
  });
}

function ChipSlot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
