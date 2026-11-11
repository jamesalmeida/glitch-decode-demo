import assert from "node:assert/strict";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef, useRef, useState, type RefObject } from "react";
import { afterEach, describe, test, vi } from "vitest";
import { GlitchDecodeText, type GlitchDecodeHandle } from "./GlitchDecodeText.tsx";
import { GlitchPaint } from "./paint/GlitchPaint.tsx";
import { GlitchText } from "./paint/GlitchText.tsx";
import { useCellBoxes } from "./paint/useCellBoxes.ts";
import { defineDecodeStyle } from "./styles.ts";
import { useGlitchDecode } from "./useGlitchDecode.ts";

afterEach(cleanup);

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** jsdom has no layout, so these look at the text in the tree rather than at what is painted. */
function flow(container: HTMLElement) {
  const node = container.querySelector(".glitch-layer");
  assert.ok(node);
  return node.textContent;
}

describe("in jsdom with no stubs", () => {
  test("renders and reveals", async () => {
    const { container } = render(<GlitchDecodeText text="hi there" streamComplete charIntervalMs={4} />);
    await wait(300);
    assert.equal(flow(container), "hi there");
  });

  test("animate={false} has the text on the first render", () => {
    const { container } = render(<GlitchDecodeText text="hi there" animate={false} />);
    assert.equal(flow(container), "hi there");
  });
});

describe("the root element", () => {
  test("takes normal React props, a ref, and any tag", () => {
    const ref = createRef<HTMLHeadingElement>();
    render(
      <GlitchDecodeText
        ref={ref}
        as="h2"
        text="Title"
        animate={false}
        variant="terminal"
        id="reply"
        data-testid="x"
        aria-label="Reply"
        className="mine"
        style={{ marginTop: 8 }}
      />,
    );
    const root = screen.getByTestId("x");
    assert.equal(root.tagName, "H2");
    assert.equal(ref.current, root);
    assert.equal(root.id, "reply");
    assert.equal(root.getAttribute("aria-label"), "Reply");
    assert.equal(root.style.marginTop, "8px");
    assert.ok(root.style.getPropertyValue("--glitch-preset-a"), "a host style cannot wipe the variables");
    assert.equal(root.dataset.variant, "terminal");
    assert.ok(root.classList.contains("mine") && root.classList.contains("glitch-decode"));
  });

  test("everything inside is valid in a paragraph", () => {
    const { container } = render(<GlitchDecodeText as="span" text="Hi" animate={false} />);
    assert.equal(container.querySelector("div, p"), null);
  });

  test("an unknown variant falls back instead of crashing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = render(
      <GlitchDecodeText text="Hi" animate={false} variant={"nope" as "chroma"} data-testid="x" />,
    );
    assert.equal(screen.getByTestId("x").dataset.variant, "chroma");
    assert.equal(flow(container), "Hi");
    assert.equal(warn.mock.calls.length, 1);
    warn.mockRestore();
  });

  test("a custom preset works, and keeps the behavior of its mode", () => {
    const brand = defineDecodeStyle({ extends: "chroma", label: "Acme", palette: ["#ff5500", "#0055ff", "#f4f4f4"] });
    render(<GlitchDecodeText text="Hi" animate={false} variant={brand} data-testid="x" />);
    const root = screen.getByTestId("x");
    assert.equal(root.dataset.variant, "acme");
    assert.equal(root.dataset.mode, "chroma");
    assert.equal(root.style.getPropertyValue("--glitch-preset-a"), "#ff5500");
  });

  test("palette and colorScheme change the colors", () => {
    render(<GlitchDecodeText text="Hi" animate={false} palette={["#111111", "#222222"]} data-testid="p" />);
    assert.equal(screen.getByTestId("p").style.getPropertyValue("--glitch-preset-a"), "#111111");
    render(<GlitchDecodeText text="Hi" animate={false} colorScheme="light" data-testid="l" />);
    assert.equal(screen.getByTestId("l").style.getPropertyValue("--glitch-preset-a"), "#5f8a00");
  });
});

describe("settling", () => {
  test("onSettled fires once per run, and never for text that did not play", async () => {
    const onSettled = vi.fn();
    const { rerender } = render(<GlitchDecodeText text="Hi" animate={false} onSettled={onSettled} />);
    await wait(40);
    assert.equal(onSettled.mock.calls.length, 0);

    rerender(<GlitchDecodeText text="Hi" variant="classic" streamComplete charIntervalMs={4} onSettled={onSettled} resetKey="a" />);
    await wait(200);
    assert.equal(onSettled.mock.calls.length, 1);

    rerender(<GlitchDecodeText text="Hi" variant="classic" streamComplete charIntervalMs={4} scrambleWidth={40} onSettled={onSettled} resetKey="a" />);
    await wait(60);
    assert.equal(onSettled.mock.calls.length, 1, "an option change does not settle it again");

    rerender(<GlitchDecodeText text="Hi" variant="classic" streamComplete charIntervalMs={4} onSettled={onSettled} resetKey="b" />);
    await wait(200);
    assert.equal(onSettled.mock.calls.length, 2);
  });
});

describe("the imperative handle", () => {
  function setup() {
    const handle = createRef<GlitchDecodeHandle>() as RefObject<GlitchDecodeHandle>;
    const onSettled = vi.fn();
    const onProgress = vi.fn();
    let parentRenders = 0;
    function Parent() {
      parentRenders += 1;
      return (
        <GlitchDecodeText
          handleRef={handle}
          variant="classic"
          charIntervalMs={4}
          onSettled={onSettled}
          onProgress={onProgress}
          data-testid="x"
        />
      );
    }
    const view = render(<Parent />);
    return { handle, onSettled, onProgress, view, renders: () => parentRenders };
  }

  test("streams a reply with no parent renders", async () => {
    const { handle, view, onSettled, onProgress, renders } = setup();
    act(() => handle.current.append("Hello "));
    await wait(40);
    act(() => handle.current.append("there"));
    act(() => handle.current.finish());
    await wait(300);
    assert.equal(flow(view.container), "Hello there");
    assert.equal(onSettled.mock.calls.length, 1);
    assert.ok(onProgress.mock.calls.length > 0);
    assert.deepEqual(onProgress.mock.calls.at(-1)?.[0], { revealed: 11, total: 11, settled: true });
    assert.equal(renders(), 1);
  });

  test("skip settles at once and fires onSettled once", async () => {
    const { handle, view, onSettled } = setup();
    act(() => handle.current.append("A long reply that has barely started."));
    act(() => handle.current.skip());
    assert.equal(flow(view.container), "A long reply that has barely started.");
    await wait(20);
    assert.equal(onSettled.mock.calls.length, 1);
  });

  test("replay plays it again", async () => {
    const { handle, view, onSettled } = setup();
    act(() => handle.current.append("Again"));
    act(() => handle.current.finish());
    await wait(200);
    assert.equal(onSettled.mock.calls.length, 1);
    act(() => handle.current.replay());
    assert.equal(screen.getByTestId("x").dataset.settled, "false");
    await wait(200);
    assert.equal(flow(view.container), "Again");
    assert.equal(onSettled.mock.calls.length, 2);
  });
});

const sr = (container: HTMLElement) => container.querySelector(".glitch-sr");

describe("screen readers", () => {

  test("history is exposed once, with no live region text", () => {
    const { container } = render(<GlitchDecodeText text="Done." animate={false} />);
    assert.equal(sr(container)?.textContent, "");
    assert.equal(container.querySelector(".glitch-flow")?.getAttribute("aria-hidden"), null);
  });

  test("streams by sentence, then hands over to the visible text", async () => {
    const text = "First sentence here. Second one is here too. And then a third";
    function Host() {
      const [done, setDone] = useState(false);
      return (
        <>
          <button onClick={() => setDone(true)}>end</button>
          <GlitchDecodeText text={text} streamComplete={done} variant="classic" charIntervalMs={4} scrambleWidth={2} />
        </>
      );
    }
    const { container } = render(<Host />);
    const region = sr(container);
    assert.equal(region?.getAttribute("aria-live"), "polite");
    await wait(400);
    assert.equal(region?.children.length, 2, "only whole sentences");
    assert.equal(region?.textContent, "First sentence here. Second one is here too. ");
    assert.equal(container.querySelector(".glitch-flow")?.getAttribute("aria-hidden"), "true");

    await act(async () => screen.getByText("end").click());
    await wait(60);
    assert.equal(region?.textContent, text, "the rest is flushed at settling");
    assert.equal(container.querySelector(".glitch-flow")?.getAttribute("aria-hidden"), "true");

    await wait(1100);
    assert.equal(region?.textContent, "");
    assert.equal(container.querySelector(".glitch-flow")?.getAttribute("aria-hidden"), null);
  });

  test("announce='off' has no live region but keeps one copy", async () => {
    const { container } = render(<GlitchDecodeText text="One. Two " announce="off" variant="classic" charIntervalMs={4} scrambleWidth={2} />);
    assert.equal(sr(container)?.getAttribute("aria-live"), null);
    await wait(200);
    assert.equal(sr(container)?.textContent, "One. ");
  });

  test("announce='final' reads the whole reply once at the end", async () => {
    const { container, rerender } = render(<GlitchDecodeText text="One. Two." announce="final" variant="classic" charIntervalMs={4} />);
    await wait(150);
    assert.equal(sr(container)?.textContent, "");
    rerender(<GlitchDecodeText text="One. Two." announce="final" variant="classic" charIntervalMs={4} streamComplete />);
    await wait(200);
    assert.equal(sr(container)?.textContent, "One. Two.");
  });
});

describe("chips", () => {
  const LINKED = "See {{☕|roastlog.co|#1f8f4e|https://roastlog.co/guide}} ok";

  test("a chip with a URL is a safe link, kept out of tab order while hidden", async () => {
    const { container, rerender } = render(<GlitchDecodeText text={LINKED} charIntervalMs={4} variant="classic" />);
    await wait(100);
    const link = container.querySelector("a.glitch-chip");
    assert.ok(link);
    assert.equal(link.getAttribute("href"), "https://roastlog.co/guide");
    assert.equal(link.getAttribute("rel"), "noopener noreferrer");
    assert.equal(link.getAttribute("target"), "_blank");
    assert.equal(link.getAttribute("tabindex"), "-1");
    rerender(<GlitchDecodeText text={LINKED} animate={false} announce="off" />);
    await wait(20);
    assert.equal(container.querySelector("a.glitch-chip")?.getAttribute("tabindex"), null);
  });

  test("a javascript: URL never reaches an href", () => {
    const { container } = render(<GlitchDecodeText text="{{x|y|#fff|javascript:alert(1)}}" animate={false} />);
    assert.equal(container.querySelector("a"), null);
    assert.equal(container.querySelector(".glitch-chip")?.textContent?.includes("y"), true);
  });

  test("chips can come as data, and renderChip replaces them", () => {
    const { container } = render(
      <GlitchDecodeText
        text="Hello world"
        animate={false}
        chips={[{ at: 5, emoji: "☕", label: "site", color: "#123456" }]}
        renderChip={(chip, { phase }) => (
          <b data-phase={phase} className="mine">
            {chip.label}
          </b>
        )}
      />,
    );
    assert.equal(flow(container), "Hellosite world");
    assert.equal(container.querySelector(".mine")?.textContent, "site");
    assert.equal(container.querySelector(".glitch-chip"), null);
  });
});

describe("triggers", () => {
  test("hover plays on pointer enter and on keyboard focus, and text stays until then", async () => {
    const onSettled = vi.fn();
    const { container } = render(
      <GlitchDecodeText as="span" text="Hover me" trigger="hover" variant="classic" onSettled={onSettled} data-testid="x" />,
    );
    const root = screen.getByTestId("x");
    assert.equal(flow(container), "Hover me");
    assert.equal(root.dataset.settled, "true");

    await act(async () => root.dispatchEvent(new Event("pointerenter")));
    assert.equal(root.dataset.settled, "false");
    assert.equal(flow(container), "Hover me", "nothing goes blank");
    await wait(900);
    assert.equal(root.dataset.settled, "true");
    assert.equal(onSettled.mock.calls.length, 1);

    await act(async () => root.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    assert.equal(root.dataset.settled, "false");
  });

  test("manual waits for replay", async () => {
    const handle = createRef<GlitchDecodeHandle>() as RefObject<GlitchDecodeHandle>;
    render(<GlitchDecodeText handleRef={handle} text="Go" trigger="manual" variant="classic" charIntervalMs={4} data-testid="x" />);
    const root = screen.getByTestId("x");
    await wait(30);
    assert.equal(root.dataset.settled, "true");
    act(() => handle.current.replay());
    assert.equal(root.dataset.settled, "false");
    await wait(200);
    assert.equal(root.dataset.settled, "true");
  });

  test("inView plays the first time it enters the viewport", async () => {
    let fire: IntersectionObserverCallback = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          fire = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    render(<GlitchDecodeText text="Title" trigger="inView" variant="classic" data-testid="x" />);
    const root = screen.getByTestId("x");
    assert.equal(root.dataset.settled, "true");
    await act(async () => fire([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    assert.equal(root.dataset.settled, "false");
    assert.equal(disconnect.mock.calls.length > 0, true);
    vi.unstubAllGlobals();
  });

  test("reduced motion makes every trigger a no-op", async () => {
    render(<GlitchDecodeText text="Hover me" trigger="hover" reducedMotion data-testid="x" />);
    const root = screen.getByTestId("x");
    await act(async () => root.dispatchEvent(new Event("pointerenter")));
    assert.equal(root.dataset.settled, "true");
  });
});

test("exiting plays and then fires onExited once", async () => {
  const onExited = vi.fn();
  const { rerender } = render(<GlitchDecodeText text="Bye now" animate={false} onExited={onExited} data-testid="x" />);
  rerender(<GlitchDecodeText text="Bye now" animate={false} exiting onExited={onExited} data-testid="x" />);
  assert.equal(screen.getByTestId("x").dataset.phase, "exiting");
  await wait(600);
  assert.equal(screen.getByTestId("x").dataset.phase, "gone");
  assert.equal(onExited.mock.calls.length, 1);
});

test("a placeholder is read once, and intensity scales the glow", async () => {
  const { container } = render(<GlitchDecodeText text="" placeholder="Thinking" variant="cyberpunk" intensity={0.5} data-testid="x" />);
  await wait(120);
  assert.equal(sr(container)?.textContent, "Thinking");
  assert.equal(screen.getByTestId("x").style.getPropertyValue("--glitch-glow"), "0.4");
});

test("the custom renderer from the README works", async () => {
  function MyBubble({ text, done }: { text: string; done: boolean }) {
    const decoded = useGlitchDecode(text, { streamComplete: done, variant: "classic", charIntervalMs: 4 });
    const flowRef = useRef<HTMLDivElement>(null);
    const { boxes, measured, register } = useCellBoxes(flowRef, decoded.segments);
    return (
      <div className={measured ? "glitch-decode is-measured" : "glitch-decode"} data-testid="x">
        <div className="glitch-flow" ref={flowRef}>
          <GlitchText segments={decoded.segments} register={register} />
          <GlitchPaint segments={decoded.segments} slices={decoded.slices} boxes={boxes} />
        </div>
      </div>
    );
  }
  render(<MyBubble text="Hello" done />);
  await wait(250);
  assert.equal(screen.getByTestId("x").textContent, "Hello");
});

describe("from the review", () => {
  test("reduced motion still fires onSettled, once per run", async () => {
    const onSettled = vi.fn();
    const { rerender } = render(<GlitchDecodeText text="Hi" streamComplete reducedMotion onSettled={onSettled} resetKey="a" />);
    await wait(10);
    assert.equal(onSettled.mock.calls.length, 1);
    rerender(<GlitchDecodeText text="Hi" streamComplete reducedMotion onSettled={onSettled} resetKey="b" />);
    await wait(10);
    assert.equal(onSettled.mock.calls.length, 2);
  });

  test("exiting at mount under reduced motion fires onExited", async () => {
    const onExited = vi.fn();
    render(<GlitchDecodeText text="Hi" exiting reducedMotion onExited={onExited} />);
    await wait(10);
    assert.equal(onExited.mock.calls.length, 1);
  });

  test("finish on a controlled reply survives a re-render", async () => {
    const handle = createRef<GlitchDecodeHandle>() as RefObject<GlitchDecodeHandle>;
    const { rerender } = render(<GlitchDecodeText handleRef={handle} text="Hi" variant="classic" charIntervalMs={4} data-testid="x" />);
    act(() => handle.current.finish());
    rerender(<GlitchDecodeText handleRef={handle} text="Hi" variant="classic" charIntervalMs={4} data-testid="x" glow={0.5} />);
    await wait(200);
    assert.equal(screen.getByTestId("x").dataset.settled, "true");
  });

  test("uncontrolled replies start over on a new resetKey, and hold back again", async () => {
    const handle = createRef<GlitchDecodeHandle>() as RefObject<GlitchDecodeHandle>;
    const view = (key: string) => <GlitchDecodeText handleRef={handle} resetKey={key} placeholder="Thinking" variant="classic" data-testid="x" />;
    const { rerender } = render(view("a"));
    act(() => handle.current.append("Done"));
    act(() => handle.current.finish());
    rerender(view("b"));
    assert.equal(screen.getByTestId("x").dataset.phase, "waiting");
  });

  test("breaks stays off the DOM", () => {
    render(<GlitchDecodeText text="Hi" animate={false} breaks={[1]} data-testid="x" />);
    assert.equal(screen.getByTestId("x").getAttribute("breaks"), null);
  });

  test("a replay announces nothing, and a continuation only what is new", async () => {
    const handle = createRef<GlitchDecodeHandle>() as RefObject<GlitchDecodeHandle>;
    const props = { handleRef: handle, variant: "classic", charIntervalMs: 4, scrambleWidth: 2 } as const;
    const { container, rerender } = render(<GlitchDecodeText {...props} text="First one. Second one. " streamComplete />);
    await wait(1400);
    const live = () => container.querySelector("[aria-live]")?.textContent;
    assert.equal(live(), "");

    act(() => handle.current.replay());
    await wait(40);
    assert.equal(live(), "");
    assert.ok(container.textContent?.includes("First one. Second one."));
    await wait(1400);

    rerender(<GlitchDecodeText {...props} text="First one. Second one. Third one. " streamComplete />);
    await wait(200);
    assert.equal(live(), "Third one. ");
  });
});
