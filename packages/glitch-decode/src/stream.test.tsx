import assert from "node:assert/strict";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, test, vi } from "vitest";
import { GlitchDecodeStream, useTextStream } from "./stream.tsx";

afterEach(cleanup);

async function* tokens(...parts: string[]) {
  for (const part of parts) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    yield part;
  }
}

async function* failing() {
  yield "partial ";
  throw new Error("boom");
}

describe("useTextStream", () => {
  test("collects text and finishes", async () => {
    const { result } = renderHook(() => useTextStream(() => tokens("a", "b", "c")));
    await waitFor(() => assert.equal(result.current.done, true));
    assert.equal(result.current.text, "abc");
    assert.equal(result.current.error, null);
  });

  test("an inline source runs once, and streamKey runs it again", async () => {
    const start = vi.fn(() => tokens("a"));
    const { result, rerender } = renderHook(({ id }) => useTextStream(() => start(), { streamKey: id }), {
      initialProps: { id: 1 },
    });
    await waitFor(() => assert.equal(result.current.done, true));
    rerender({ id: 1 });
    assert.equal(start.mock.calls.length, 1);
    rerender({ id: 2 });
    await waitFor(() => assert.equal(start.mock.calls.length, 2));
  });

  test("an error still ends the reply, keeping what arrived", async () => {
    const { result } = renderHook(() => useTextStream(() => failing()));
    await waitFor(() => assert.equal(result.current.done, true));
    assert.equal(result.current.text, "partial ");
    assert.equal(result.current.error?.message, "boom");
  });

  test("abort ends the reply with no error", async () => {
    const never = new ReadableStream<string>({
      start(controller) {
        controller.enqueue("partial");
      },
    });
    const { result } = renderHook(() => useTextStream(() => never));
    await waitFor(() => assert.equal(result.current.text, "partial"));
    act(() => result.current.abort());
    await waitFor(() => assert.equal(result.current.done, true));
    assert.equal(result.current.error, null);
  });

  test("unmounting aborts the stream", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<string>({ cancel });
    const { unmount } = renderHook(() => useTextStream(() => stream));
    await act(async () => {});
    unmount();
    await waitFor(() => assert.equal(cancel.mock.calls.length, 1));
  });

  test("null waits", () => {
    const { result } = renderHook(() => useTextStream(null));
    assert.equal(result.current.done, false);
  });
});

test("GlitchDecodeStream plays a fetch-style source and settles, even when it fails", async () => {
  const onError = vi.fn();
  const onSettled = vi.fn();
  render(
    <GlitchDecodeStream
      source={() => failing()}
      onError={onError}
      onSettled={onSettled}
      variant="classic"
      charIntervalMs={4}
      data-testid="x"
    />,
  );
  await waitFor(() => assert.equal(onSettled.mock.calls.length, 1), { timeout: 2000 });
  assert.equal(screen.getByTestId("x").dataset.settled, "true");
  assert.equal(onError.mock.calls.length, 1);
});

describe("restarting and aborting", () => {
  function openStream() {
    let push: (text: string) => void = () => {};
    const stream = new ReadableStream<string>({
      start(controller) {
        push = (text) => controller.enqueue(text);
      },
    });
    return { stream, push: (text: string) => push(text) };
  }

  test("an old stream can never write to the new one", async () => {
    const first = openStream();
    const second = openStream();
    const { result, rerender } = renderHook(({ id }) => useTextStream(() => (id === 1 ? first.stream : second.stream), { streamKey: id }), {
      initialProps: { id: 1 },
    });
    await act(async () => first.push("old "));
    await waitFor(() => assert.equal(result.current.text, "old "));
    rerender({ id: 2 });
    await act(async () => second.push("new"));
    await waitFor(() => assert.equal(result.current.text, "new"));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    assert.equal(result.current.text, "new");
    assert.equal(result.current.done, false, "the new stream is still open");
  });

  test("StrictMode calls the source once", async () => {
    const start = vi.fn(() => tokens("a"));
    const { result } = renderHook(() => useTextStream(() => start()), { reactStrictMode: true });
    await waitFor(() => assert.equal(result.current.done, true));
    assert.equal(start.mock.calls.length, 1);
    assert.equal(result.current.text, "a");
  });

  test("the source gets a signal, and abort settles a stuck reply", async () => {
    let seen: AbortSignal | undefined;
    const { result } = renderHook(() =>
      useTextStream((signal) => {
        seen = signal;
        return new Promise<Response>(() => {});
      }),
    );
    await waitFor(() => assert.ok(seen));
    act(() => result.current.abort());
    await waitFor(() => assert.equal(result.current.done, true));
    assert.equal(seen?.aborted, true);
    assert.equal(result.current.error, null);
  });
});
