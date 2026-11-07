import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { readText, type StreamOptions, type TextSource } from "./readText.ts";

async function collect(source: TextSource, options?: StreamOptions): Promise<string[]> {
  const out: string[] = [];
  for await (const chunk of readText(source, options)) out.push(chunk);
  return out;
}

function bytes(...parts: Array<Uint8Array | string>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(typeof part === "string" ? encoder.encode(part) : part);
      controller.close();
    },
  });
}

async function* words() {
  yield "one ";
  yield "two";
}

describe("sources", () => {
  test("async iterables", async () => {
    assert.equal((await collect(words())).join(""), "one two");
  });

  test("streams of strings", async () => {
    const stream = new ReadableStream<string>({
      start(controller) {
        controller.enqueue("a");
        controller.enqueue("b");
        controller.close();
      },
    });
    assert.equal((await collect(stream)).join(""), "ab");
  });

  test("a Response and a promise of one", async () => {
    assert.equal((await collect(new Response("hello"))).join(""), "hello");
    assert.equal((await collect(Promise.resolve(new Response("hello")))).join(""), "hello");
  });

  test("a failed Response throws", async () => {
    await assert.rejects(collect(new Response("nope", { status: 500 })), /500/);
  });

  test("a multi-byte character split across two chunks", async () => {
    const encoded = new TextEncoder().encode("ok ☕ done");
    const text = await collect(bytes(encoded.slice(0, 4), encoded.slice(4)));
    assert.equal(text.join(""), "ok ☕ done");
  });

  test("an abort ends the read", async () => {
    const abort = new AbortController();
    const stream = new ReadableStream<string>({
      pull(controller) {
        controller.enqueue("x");
      },
    });
    let seen = 0;
    for await (const _chunk of readText(stream, { signal: abort.signal })) {
      seen += 1;
      if (seen === 3) abort.abort();
    }
    assert.equal(seen, 3);
  });
});

describe("server-sent events", () => {
  const sse = (...parts: string[]) => collect(bytes(...parts), { format: "sse" });

  test("reads data lines and skips [DONE]", async () => {
    assert.deepEqual(await sse("data: hello\n\ndata: there\n\ndata: [DONE]\n\n"), ["hello", "there"]);
  });

  test("a line split across chunks waits to be whole", async () => {
    assert.deepEqual(await sse("da", "ta: hel", "lo\n", "\n"), ["hello"]);
  });

  test("CRLF, even with the pair split across chunks", async () => {
    assert.deepEqual(await sse("data: a\r", "\n\r\n", "data: b\r\n\r\n"), ["a", "b"]);
  });

  test("multi-line data, comments, and other fields", async () => {
    assert.deepEqual(await sse(": ping\nevent: x\nid: 1\ndata: a\ndata: b\n\n"), ["a\nb"]);
  });

  test("a last event with no blank line after it", async () => {
    assert.deepEqual(await sse("data: end"), ["end"]);
  });

  test("selectText pulls the text out and skips events", async () => {
    const text = await collect(bytes('data: {"delta":"hi"}\n\ndata: {"ping":1}\n\n'), {
      format: "sse",
      selectText: (data) => (JSON.parse(data) as { delta?: string }).delta ?? null,
    });
    assert.deepEqual(text, ["hi"]);
  });
});

describe("aborting", () => {
  test("an iterable stuck on its next chunk still ends", async () => {
    const abort = new AbortController();
    async function* stuck() {
      yield "first";
      await new Promise(() => {});
    }
    setTimeout(() => abort.abort(), 10);
    assert.deepEqual(await collect(stuck(), { signal: abort.signal }), ["first"]);
  });

  test("a request that never answers still ends", async () => {
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 10);
    assert.deepEqual(await collect(new Promise<Response>(() => {}), { signal: abort.signal }), []);
  });

  test("a response that answers after the abort is cancelled", async () => {
    const abort = new AbortController();
    let cancelled = false;
    const body = new ReadableStream({ cancel: () => void (cancelled = true) });
    abort.abort();
    await collect(Promise.resolve(new Response(body)), { signal: abort.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(cancelled, true);
  });
});

test("a trailing carriage return at the end of a stream is not kept", async () => {
  assert.deepEqual(await collect(bytes("data: end\r"), { format: "sse" }), ["end"]);
});
