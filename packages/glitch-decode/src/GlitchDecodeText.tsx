import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type CSSProperties,
  type ElementType,
  type ForwardedRef,
  type ReactElement,
  type Ref,
} from "react";
import type { Decoder } from "./decoder.ts";
import { GlitchPaint } from "./paint/GlitchPaint.tsx";
import { GlitchText, type RenderChip } from "./paint/GlitchText.tsx";
import { bandClip, clipOutBands, type SplitKind } from "./paint/geometry.ts";
import { useCellBoxes } from "./paint/useCellBoxes.ts";
import { useLineTear } from "./paint/useLineTear.ts";
import { mulberry32 } from "./random.ts";
import { scaleForIntensity } from "./styles.ts";
import type { GlitchDecodeOptions, GlitchTrigger } from "./types.ts";
import type { AnnounceMode } from "./announce.ts";
import { useAnnouncer } from "./useAnnouncer.ts";
import { useGlitchDecode } from "./useGlitchDecode.ts";

/** Drive a reply from outside React's render cycle. */
export type GlitchDecodeHandle = Pick<Decoder, "append" | "finish" | "skip" | "replay" | "scramble">;

type OwnProps = GlitchDecodeOptions & {
  /**
   * Streaming string, usually append-only. Chips use `{{emoji|label|#hex}}`.
   * Leave it out to run uncontrolled, and stream through `handleRef` instead.
   */
  text?: string;
  /** 0–1 bloom strength on the scramble zone. Default comes from the preset. */
  glow?: number;
  /** Occasional sideways tear through a line. Default comes from the preset. */
  splitGlitch?: boolean;
  /**
   * How screen readers hear the reply. `sentences` reads it as it arrives,
   * `final` reads it once at the end, and `off` adds no live region, for an app
   * that already wraps messages in `role="log"`.
   */
  announce?: AnnounceMode;
  /** Replace the built-in chip. Keep `phase` on your element as `data-phase`. */
  renderChip?: RenderChip;
  /** Imperative controls: `append`, `finish`, `skip`, and `replay`. */
  handleRef?: Ref<GlitchDecodeHandle>;
  className?: string;
  style?: CSSProperties;
};

export type GlitchDecodeTextProps<T extends ElementType = "div"> = OwnProps & {
  /** The root element. Everything inside is a `span`, so it is valid in a `p` or a heading. */
  as?: T;
} & Omit<ComponentPropsWithoutRef<T>, keyof OwnProps | "as" | "children">;

type GlitchDecodeTextComponent = <T extends ElementType = "div">(
  props: GlitchDecodeTextProps<T> & { ref?: ComponentPropsWithRef<T>["ref"] },
) => ReactElement | null;

/** Report whether the reader has a selection inside this element, so nothing nearby changes under it. */
function useSelectionWatch(
  rootRef: { current: HTMLElement | null },
  watch: boolean,
  onChange: (inside: boolean) => void,
): void {
  useEffect(() => {
    if (!watch) return;
    const check = () => {
      const selection = document.getSelection();
      const root = rootRef.current;
      onChange(Boolean(selection && !selection.isCollapsed && root?.contains(selection.anchorNode)));
    };
    document.addEventListener("selectionchange", check);
    return () => {
      document.removeEventListener("selectionchange", check);
      onChange(false);
    };
  }, [rootRef, watch, onChange]);
}

/** Play when the trigger says so. Reduced motion turns every trigger into a no-op, and the text just stays. */
function useTrigger(
  rootRef: { current: HTMLElement | null },
  trigger: GlitchTrigger,
  decoder: Decoder,
  motionOff: boolean,
): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || motionOff) return;
    if (trigger === "hover") {
      const play = () => {
        if (decoder.getSnapshot().settled) decoder.scramble();
      };
      root.addEventListener("pointerenter", play);
      root.addEventListener("focusin", play);
      return () => {
        root.removeEventListener("pointerenter", play);
        root.removeEventListener("focusin", play);
      };
    }
    if (trigger !== "inView" || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      decoder.replay();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef, trigger, decoder, motionOff]);
}

function GlitchDecodeTextImpl(props: GlitchDecodeTextProps<ElementType>, ref: ForwardedRef<HTMLElement>) {
  const {
    as,
    text,
    variant,
    colorScheme,
    palette,
    glow,
    className,
    style,
    onSettled,
    onProgress,
    charIntervalMs,
    scrambleWidth,
    scrambleIntervalMs,
    charset,
    highlightChance,
    lines,
    splitGlitch,
    reducedMotion,
    streamComplete,
    resetKey,
    animate,
    maxLagMs,
    chips,
    seed,
    sparks,
    intensity,
    transition,
    placeholder,
    exiting,
    onExited,
    reserveSpace,
    breaks,
    trigger = "mount",
    announce = "sentences",
    renderChip,
    handleRef,
    ...rest
  } = props;
  const Root: ElementType = as ?? "div";
  const rootRef = useRef<HTMLElement | null>(null);
  useImperativeHandle(ref, () => rootRef.current as HTMLElement, []);

  const [selecting, setSelecting] = useState(false);

  const decoded = useGlitchDecode(text, {
    variant,
    colorScheme,
    palette,
    lines,
    charIntervalMs,
    scrambleWidth,
    scrambleIntervalMs,
    charset,
    highlightChance,
    reducedMotion,
    streamComplete,
    resetKey,
    animate,
    maxLagMs,
    chips,
    seed,
    sparks: sparks === false || selecting ? false : undefined,
    intensity,
    transition,
    placeholder,
    exiting,
    onExited,
    reserveSpace,
    breaks,
    trigger,
    onSettled,
    onProgress,
  });
  const { decoder, preset, segments, slices, settled, settledText, phase, reducedMotion: motionOff } = decoded;

  useSelectionWatch(rootRef, !settled, setSelecting);
  useTrigger(rootRef, trigger, decoder, motionOff);
  useImperativeHandle(
    handleRef,
    () => ({
      append: decoder.append,
      finish: decoder.finish,
      skip: decoder.skip,
      replay: decoder.replay,
      scramble: decoder.scramble,
    }),
    [decoder],
  );

  const flowRef = useRef<HTMLElement | null>(null);
  const layerRef = useRef<HTMLElement | null>(null);
  const tuning = scaleForIntensity(intensity);
  const splitOn = (splitGlitch ?? preset.splitGlitch) && !motionOff && !settled && tuning.tearRate > 0;
  const splitKind: SplitKind = preset.mode === "chroma" ? "tear" : "nudge";
  const random = useMemo(
    () => (seed === undefined ? Math.random : mulberry32(seed + 1)),
    // A new resetKey restarts the sequence, so a replay matches.
    // oxlint-disable-next-line react/exhaustive-deps
    [seed, resetKey],
  );
  const bands = useLineTear(flowRef, layerRef, splitOn, {
    kind: splitKind,
    random,
    rate: tuning.tearRate || 1,
    reach: tuning.tearReach,
  });
  const { boxes, measured, register } = useCellBoxes(flowRef, segments);
  const { earlier, sentences, exposed } = useAnnouncer(settled, settledText, announce, phase === "waiting", resetKey);

  const tightBreaks = preset.mode === "chroma";
  const glowAmount = Math.min(1, Math.max(0, glow ?? preset.glow)) * tuning.glow;
  const rootClass = ["glitch-decode", className, measured ? "is-measured" : ""].filter(Boolean).join(" ");

  const cssVars = {
    "--glitch-glow": glowAmount,
    "--glow-pct": `${Math.round(glowAmount * 78)}%`,
    "--glitch-preset-a": preset.palette[0],
    "--glitch-preset-b": preset.palette[1],
    "--glitch-preset-glow-a": preset.glowColors?.[0],
    "--glitch-preset-glow-b": preset.glowColors?.[1],
  } as CSSProperties;

  return (
    <Root
      {...rest}
      ref={rootRef}
      className={rootClass}
      style={{ ...style, ...cssVars }}
      data-variant={preset.id}
      data-mode={preset.mode}
      data-glow={glowAmount < 0.04 ? "off" : "on"}
      data-settled={settled ? "true" : "false"}
      data-phase={phase}
    >
      {earlier ? <span className="glitch-sr">{earlier}</span> : null}
      <span
        className="glitch-sr"
        aria-live={announce === "off" ? undefined : "polite"}
        aria-relevant={announce === "off" ? undefined : "additions"}
      >
        {sentences.map((sentence, index) => (
          <span key={index}>{sentence}</span>
        ))}
      </span>
      <span ref={flowRef} className="glitch-flow" aria-hidden={exposed ? undefined : true}>
        <span className="glitch-base" style={{ clipPath: splitKind === "tear" ? clipOutBands(bands) : undefined }}>
          <span className="glitch-layer" ref={layerRef}>
            <GlitchText
              segments={segments}
              register={register}
              tightBreaks={tightBreaks}
              interactive={exposed}
              renderChip={renderChip}
            />
          </span>
          <GlitchPaint segments={segments} slices={slices} boxes={boxes} />
        </span>
        {bands.map((band) => (
          <span
            key={band.top}
            className="glitch-split"
            style={{ clipPath: bandClip(band), transform: `translateX(${band.shift}px)` }}
          >
            <span className="glitch-layer">
              <GlitchText segments={segments} tightBreaks={tightBreaks} interactive={false} renderChip={renderChip} />
            </span>
            <GlitchPaint segments={segments} slices={slices} boxes={boxes} />
          </span>
        ))}
      </span>
    </Root>
  );
}

GlitchDecodeTextImpl.displayName = "GlitchDecodeText";

export const GlitchDecodeText = forwardRef(GlitchDecodeTextImpl) as unknown as GlitchDecodeTextComponent;
