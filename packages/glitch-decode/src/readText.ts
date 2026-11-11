export type TextSource =
  | ReadableStream<Uint8Array | string>
  | AsyncIterable<string | Uint8Array>
  | Response
  | Promise<Response>;

export type StreamOptions = {
  /** `sse` parses Server-Sent Events. Defaults to `text`. */
  format?: "text" | "sse";
  /** Pull the text out of each SSE event. Return null to skip the event. */
  selectText?: (data: string) => string | null | undefined;
  signal?: AbortSignal;
};

function isResponse(source: unknown): source is Response {
  return typeof Response !== "undefined" && source instanceof Response;
}

function isStream(source: unknown): source is ReadableStream<Uint8Array | string> {
  return typeof (source as ReadableStream | null)?.getReader === "function";
}

const ABORTED = Symbol("aborted");

/** Stop waiting the moment the signal fires, even if the promise never settles. */
function orAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T | typeof ABORTED> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

async function* readStream(stream: ReadableStream<Uint8Array | string>, signal?: AbortSignal) {
  const reader = stream.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || signal?.aborted) return;
      yield value;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

/** A generator can sit in `next()` forever, so the wait has to race the signal. */
async function* readIterable(iterable: AsyncIterable<string | Uint8Array>, signal?: AbortSignal) {
  const iterator = iterable[Symbol.asyncIterator]();
  try {
    while (true) {
      const step = await orAbort(iterator.next(), signal);
      if (step === ABORTED || step.done) return;
      yield step.value;
    }
  } finally {
    void Promise.resolve(iterator.return?.()).catch(() => {});
  }
}

async function* chunksOf(source: TextSource, signal?: AbortSignal): AsyncGenerator<Uint8Array | string> {
  const pending = Promise.resolve(source);
  const resolved = await orAbort(pending, signal);
  if (resolved === ABORTED) {
    // The request may still answer later, so close that response when it does.
    void pending.then((late) => (isResponse(late) ? late.body?.cancel() : undefined)).catch(() => {});
    return;
  }
  if (isResponse(resolved)) {
    if (!resolved.ok) throw new Error(`Stream request failed with status ${resolved.status}`);
    if (resolved.body) yield* readStream(resolved.body, signal);
    return;
  }
  if (isStream(resolved)) {
    yield* readStream(resolved, signal);
    return;
  }
  yield* readIterable(resolved, signal);
}

/** A multi-byte character can be split across chunks, so bytes go through one streaming decoder. */
async function* decoded(chunks: AsyncIterable<Uint8Array | string>) {
  const decoder = new TextDecoder();
  for await (const chunk of chunks) {
    const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    if (text) yield text;
  }
  const tail = decoder.decode();
  if (tail) yield tail;
}

function defaultSelect(data: string): string | null {
  return data === "[DONE]" ? null : data;
}

/** A `data:` line can be split across chunks, so lines wait in a buffer until they are whole. */
async function* serverSentEvents(texts: AsyncIterable<string>, select: NonNullable<StreamOptions["selectText"]>) {
  let buffer = "";
  let data: string[] = [];

  const dispatch = () => {
    if (data.length === 0) return null;
    const event = data.join("\n");
    data = [];
    return select(event) ?? null;
  };

  const readLine = (line: string) => {
    if (line === "") return dispatch();
    if (line.startsWith("data:")) data.push(line.slice(line.charAt(5) === " " ? 6 : 5));
    return null;
  };

  for await (const text of texts) {
    buffer += text;
    let end = buffer.search(/\r\n|\r|\n/);
    while (end !== -1) {
      // A lone \r at the very end may be the first half of \r\n, so wait for the next chunk.
      if (buffer.charAt(end) === "\r" && end === buffer.length - 1) break;
      const size = buffer.startsWith("\r\n", end) ? 2 : 1;
      const out = readLine(buffer.slice(0, end));
      buffer = buffer.slice(end + size);
      if (out) yield out;
      end = buffer.search(/\r\n|\r|\n/);
    }
  }
  if (buffer) readLine(buffer.replace(/\r$/, ""));
  const last = dispatch();
  if (last) yield last;
}

/** Read any text source as plain strings, however it is chunked. */
export async function* readText(source: TextSource, options: StreamOptions = {}): AsyncGenerator<string> {
  const texts = decoded(chunksOf(source, options.signal));
  if (options.format === "sse") yield* serverSentEvents(texts, options.selectText ?? defaultSelect);
  else yield* texts;
}
