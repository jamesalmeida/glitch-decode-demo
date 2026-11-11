import { useCallback, useEffect, useRef, useState, type ElementType } from "react";
import { GlitchDecodeText, type GlitchDecodeTextProps } from "./GlitchDecodeText.tsx";
import { readText, type StreamOptions, type TextSource } from "./readText.ts";
import { useIsomorphicLayoutEffect } from "./useIsomorphicLayoutEffect.ts";

export { readText };
export type { StreamOptions, TextSource };

export type TextStreamOptions = Omit<StreamOptions, "signal"> & {
  /** Change this to start the stream again. A new `source` function alone does not, so an inline one is safe. */
  streamKey?: string | number;
  signal?: AbortSignal;
};

export type TextStream = {
  text: string;
  /** True once the stream has ended for any reason, including an error or abort. */
  done: boolean;
  error: Error | null;
  abort: () => void;
};

type StreamState = Pick<TextStream, "text" | "done" | "error">;

const STARTING: StreamState = { text: "", done: false, error: null };

function nextFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === "function") {
    const handle = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(handle);
  }
  const handle = setTimeout(callback, 16);
  return () => clearTimeout(handle);
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Read a stream into state, with one update per frame however fast it arrives. */
export function useTextStream(
  source: ((signal: AbortSignal) => TextSource) | null,
  options: TextStreamOptions = {},
): TextStream {
  const { streamKey, format, selectText, signal } = options;
  const latest = useRef({ source, format, selectText, signal });
  useIsomorphicLayoutEffect(() => {
    latest.current = { source, format, selectText, signal };
  });

  const [state, setState] = useState<StreamState>(STARTING);
  const controller = useRef<AbortController | null>(null);
  const hasSource = source !== null;

  useEffect(() => {
    const current = latest.current;
    if (!hasSource || !current.source) return;
    const abort = new AbortController();
    controller.current = abort;
    const outer = current.signal;
    const forward = () => abort.abort(outer?.reason);
    if (outer?.aborted) forward();
    outer?.addEventListener("abort", forward, { once: true });

    let text = "";
    let cancelFrame: (() => void) | null = null;
    /** This run was replaced, so nothing from it may reach state. A plain `abort()` still ends the reply. */
    let replaced = false;
    setState(STARTING);

    const run = async () => {
      let error: Error | null = null;
      try {
        const reader = readText(current.source?.(abort.signal) as TextSource, {
          format: current.format,
          selectText: current.selectText,
          signal: abort.signal,
        });
        for await (const chunk of reader) {
          if (replaced) return;
          text += chunk;
          cancelFrame ??= nextFrame(() => {
            cancelFrame = null;
            if (!replaced) setState((prev) => ({ ...prev, text }));
          });
        }
      } catch (caught) {
        if (!isAbort(caught) && !abort.signal.aborted) {
          error = caught instanceof Error ? caught : new Error(String(caught));
        }
      } finally {
        cancelFrame?.();
        cancelFrame = null;
        // Errors and aborts end the reply too, or it would never settle.
        if (!replaced) setState({ text, done: true, error });
      }
    };
    // StrictMode unmounts straight after the first mount, so wait a tick and only call `source` once.
    queueMicrotask(() => {
      if (!replaced) void run();
    });

    return () => {
      replaced = true;
      cancelFrame?.();
      outer?.removeEventListener("abort", forward);
      abort.abort();
    };
  }, [hasSource, streamKey]);

  const abort = useCallback(() => controller.current?.abort(), []);
  return { ...state, abort };
}

export type GlitchDecodeStreamProps<T extends ElementType = "div"> = Omit<
  GlitchDecodeTextProps<T>,
  "text" | "streamComplete" | "handleRef"
> &
  Pick<StreamOptions, "format" | "selectText"> & {
    /**
     * Called once per run. Return a `fetch` promise, a `Response`, a stream, or an
     * async iterable. Pass `signal` to `fetch`, so an abort cancels the request.
     */
    source: ((signal: AbortSignal) => TextSource) | null;
    /** Fires if the stream fails. The text received so far still settles. */
    onError?: (error: Error) => void;
  };

/** `useTextStream` and `GlitchDecodeText` in one. Change `resetKey` to run `source` again. */
export function GlitchDecodeStream<T extends ElementType = "div">({
  source,
  format,
  selectText,
  onError,
  ...rest
}: GlitchDecodeStreamProps<T>) {
  const stream = useTextStream(source, { format, selectText, streamKey: rest.resetKey });
  const report = useRef(onError);
  useIsomorphicLayoutEffect(() => {
    report.current = onError;
  });
  useEffect(() => {
    if (stream.error) report.current?.(stream.error);
  }, [stream.error]);
  const props = { ...rest, text: stream.text, streamComplete: stream.done } as unknown as GlitchDecodeTextProps;
  return <GlitchDecodeText {...props} />;
}
