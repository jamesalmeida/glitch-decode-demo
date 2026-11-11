import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { createDecoder, type Decoder, type DecoderSnapshot, type Scheduler } from "./decoder.ts";
import type { GlitchSegment } from "./engine.ts";
import { DECODE_STYLES, DECODE_STYLE_ORDER, type DecodeStyleId } from "./styles.ts";

/** A clock the test moves by hand, counting the frames the decoder asks for. */
function fakeScheduler() {
  let pending: ((now: number) => void) | null = null;
  let time = 0;
  let resume: (() => void) | null = null;
  const stats = { requested: 0 };
  const scheduler: Scheduler = {
    now: () => time,
    request(callback) {
      stats.requested += 1;
      pending = callback;
      return stats.requested;
    },
    cancel() {
      pending = null;
    },
    onResume(callback) {
      resume = callback;
      return () => {
        resume = null;
      };
    },
  };
  return {
    scheduler,
    stats,
    pending: () => pending !== null,
    resume: () => resume?.(),
    tick(ms = 16) {
      time += ms;
      const callback = pending;
      pending = null;
      callback?.(time);
    },
  };
}

function shown(snapshot: DecoderSnapshot): string {
  return snapshot.segments.map(segmentText).join("");
}

function segmentText(segment: GlitchSegment): string {
  if (segment.type === "chip") return segment.label;
  return segment.type === "blank" ? "" : segment.text;
}

function live(snapshot: DecoderSnapshot): number {
  let count = 0;
  for (const segment of snapshot.segments) {
    if (segment.type === "scramble") count += segment.cells.length;
  }
  return count;
}

function runUntilSettled(decoder: Decoder, limit = 20_000, dt = 16): number {
  let frames = 0;
  while (!decoder.getSnapshot().settled && frames < limit) {
    decoder.advance(dt);
    frames += 1;
  }
  return frames;
}

const SENTENCE = "The quick brown fox jumps over the lazy dog, then settles down.";

describe.each(DECODE_STYLE_ORDER)("%s", (variant: DecodeStyleId) => {
  test("reveals and settles in plain Node with no DOM", () => {
    const decoder = createDecoder({ variant, text: SENTENCE, streamComplete: true });
    assert.equal(decoder.getSnapshot().settled, false);
    assert.equal(shown(decoder.getSnapshot()), "");
    runUntilSettled(decoder);
    const snapshot = decoder.getSnapshot();
    assert.equal(snapshot.settled, true);
    assert.equal(shown(snapshot), SENTENCE);
    assert.equal(live(snapshot), 0);
    assert.equal(snapshot.slices.length, 0);
    assert.equal(snapshot.settledText, SENTENCE);
  });

  test("asks for no frames once settled, and wakes for new text", () => {
    const clock = fakeScheduler();
    const decoder = createDecoder({ variant, text: SENTENCE, streamComplete: true }, clock.scheduler);
    decoder.start();
    for (let frame = 0; frame < 2_000 && !decoder.getSnapshot().settled; frame += 1) clock.tick();
    assert.equal(decoder.getSnapshot().settled, true);
    clock.tick();
    assert.equal(clock.pending(), false, "the loop stopped");

    let notified = 0;
    decoder.subscribe(() => (notified += 1));
    const requested = clock.stats.requested;
    clock.tick();
    assert.equal(notified, 0);
    assert.equal(clock.stats.requested, requested);

    decoder.setOptions({ streamComplete: false });
    decoder.setText(`${SENTENCE} More`);
    assert.equal(decoder.getSnapshot().settled, false);
    assert.equal(clock.pending(), true, "new text restarts the loop");
    decoder.finish();
    for (let frame = 0; frame < 2_000 && !decoder.getSnapshot().settled; frame += 1) clock.tick();
    assert.equal(shown(decoder.getSnapshot()), `${SENTENCE} More`);
    decoder.stop();
  });

  test("a stalled stream keeps its loop until streamComplete", () => {
    const clock = fakeScheduler();
    const decoder = createDecoder({ variant, text: SENTENCE }, clock.scheduler);
    decoder.start();
    for (let frame = 0; frame < 1_000; frame += 1) clock.tick();
    assert.equal(decoder.getSnapshot().settled, false);
    assert.equal(clock.pending(), true);
    decoder.stop();
    assert.equal(clock.pending(), false);
  });

  test("the same reveal speed at 60 Hz and 120 Hz", () => {
    const interval = 4;
    const measure = (dt: number) => {
      const decoder = createDecoder({
        variant,
        text: "x".repeat(4_000),
        charIntervalMs: interval,
        maxLagMs: Number.POSITIVE_INFINITY,
      });
      for (let elapsed = 0; elapsed < 2_000; elapsed += dt) decoder.advance(dt);
      return decoder.getSnapshot().revealed;
    };
    const at60 = measure(1000 / 60);
    const at120 = measure(1000 / 120);
    assert.ok(Math.abs(at60 - at120) <= 15, `${at60} vs ${at120}`);
    assert.ok(Math.abs(at60 - 2_000 / interval) <= 15, String(at60));
  });

  test("changing options on a settled reply changes nothing", () => {
    const decoder = createDecoder({ variant, text: SENTENCE, streamComplete: true });
    runUntilSettled(decoder);
    const before = decoder.getSnapshot();
    let notified = 0;
    decoder.subscribe(() => (notified += 1));
    decoder.setOptions({ scrambleWidth: 60 });
    decoder.setOptions({ charset: "XYZ" });
    for (const next of DECODE_STYLE_ORDER) decoder.setOptions({ variant: next });
    decoder.advance(16);
    assert.equal(decoder.getSnapshot(), before);
    assert.equal(notified, 0);
  });

  test("reduced motion shows text at once and needs no frames", () => {
    const clock = fakeScheduler();
    const decoder = createDecoder({ variant, text: "Hi", reducedMotion: true }, clock.scheduler);
    decoder.start();
    assert.equal(shown(decoder.getSnapshot()), "Hi");
    assert.equal(clock.pending(), false);
    assert.equal(decoder.getSnapshot().settled, false);
    decoder.setText("Hi there");
    assert.equal(shown(decoder.getSnapshot()), "Hi there");
    decoder.finish();
    assert.equal(decoder.getSnapshot().settled, true);
    decoder.stop();
  });

  test("the same seed and clock give identical snapshots", () => {
    const play = () => {
      const decoder = createDecoder({ variant, text: SENTENCE, seed: 42 });
      const frames: string[] = [];
      for (let frame = 0; frame < 120; frame += 1) {
        decoder.advance(16);
        frames.push(JSON.stringify(decoder.getSnapshot()));
      }
      return frames;
    };
    assert.deepEqual(play(), play());
  });
});

describe("animate: false", () => {
  test("is settled and complete from the first snapshot", () => {
    const clock = fakeScheduler();
    const decoder = createDecoder({ text: SENTENCE, animate: false }, clock.scheduler);
    decoder.start();
    const snapshot = decoder.getSnapshot();
    assert.equal(snapshot.settled, true);
    assert.equal(shown(snapshot), SENTENCE);
    assert.equal(clock.stats.requested, 0);
  });

  test("flipping to false mid-run jumps to the end", () => {
    const decoder = createDecoder({ text: SENTENCE, streamComplete: true });
    decoder.advance(100);
    assert.equal(decoder.getSnapshot().settled, false);
    decoder.setOptions({ animate: false });
    assert.equal(decoder.getSnapshot().settled, true);
    assert.equal(shown(decoder.getSnapshot()), SENTENCE);
  });

  test("flipping back to true does not replay", () => {
    const decoder = createDecoder({ text: SENTENCE, animate: false });
    decoder.setOptions({ animate: true });
    assert.equal(decoder.getSnapshot().settled, true);
    assert.equal(shown(decoder.getSnapshot()), SENTENCE);
  });

  test("replay plays anyway and settles again", () => {
    const decoder = createDecoder({ text: SENTENCE, animate: false, streamComplete: true });
    decoder.replay();
    assert.equal(decoder.getSnapshot().settled, false);
    assert.equal(shown(decoder.getSnapshot()), "");
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), SENTENCE);
  });
});

describe("catching up", () => {
  test("a complete 4,000-character reply settles in under 3 seconds", () => {
    for (const variant of ["chroma", "cyberpunk"] as const) {
      const decoder = createDecoder({ variant, text: "lorem ipsum ".repeat(334), streamComplete: true });
      const frames = runUntilSettled(decoder);
      assert.ok(frames * 16 < 3_000, `${variant}: ${frames * 16} ms`);
    }
  });

  test("maxLagMs: Infinity keeps a fixed pace", () => {
    const decoder = createDecoder({
      variant: "classic",
      text: "x".repeat(4_000),
      streamComplete: true,
      maxLagMs: Number.POSITIVE_INFINITY,
    });
    for (let frame = 0; frame < 125; frame += 1) decoder.advance(16);
    assert.equal(decoder.getSnapshot().revealed, 125);
  });

  test("a small backlog leaves the configured speed alone", () => {
    const decoder = createDecoder({ variant: "classic", text: "x".repeat(20), charIntervalMs: 16 });
    for (let frame = 0; frame < 10; frame += 1) decoder.advance(16);
    assert.equal(decoder.getSnapshot().revealed, 10);
  });

  test("live cells stay bounded during a jump", () => {
    const decoder = createDecoder({ text: "lorem ipsum ".repeat(334) });
    let most = 0;
    for (let frame = 0; frame < 400; frame += 1) {
      decoder.advance(16);
      most = Math.max(most, live(decoder.getSnapshot()));
    }
    assert.ok(most < DECODE_STYLES.chroma.scrambleWidth * 8, String(most));
  });

  test("coming back to a hidden tab jumps to the head", () => {
    const clock = fakeScheduler();
    const decoder = createDecoder({ variant: "classic", text: "x".repeat(4_000) }, clock.scheduler);
    decoder.start();
    clock.tick();
    clock.resume();
    assert.equal(decoder.getSnapshot().revealed, 4_000);
    decoder.stop();
  });
});

describe("the settled latch", () => {
  test("switching style mid-stream keeps the revealed text", () => {
    const decoder = createDecoder({ variant: "soft", text: "x".repeat(200), maxLagMs: Number.POSITIVE_INFINITY });
    for (let frame = 0; frame < 60; frame += 1) decoder.advance(16);
    const before = decoder.getSnapshot().revealed;
    decoder.setOptions({ variant: "chroma" });
    assert.equal(decoder.getSnapshot().revealed, before);
    assert.ok(live(decoder.getSnapshot()) < 30, "the text already shown does not scramble again");
  });

  test("appending after settling reopens and settles once more", () => {
    const decoder = createDecoder({ variant: "cyberpunk", text: "First part.", streamComplete: true });
    runUntilSettled(decoder);
    decoder.setText("First part. Second part.");
    assert.equal(decoder.getSnapshot().settled, false);
    assert.equal(shown(decoder.getSnapshot()), "First part.");
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), "First part. Second part.");
  });

  test("the finished part never scrambles again when text is appended", () => {
    const decoder = createDecoder({ variant: "classic", text: "First part.", streamComplete: true });
    runUntilSettled(decoder);
    decoder.setText("First part. Second part.");
    for (let frame = 0; frame < 3; frame += 1) {
      decoder.advance(16);
      const first = decoder.getSnapshot().segments[0];
      assert.ok(first?.type === "text" && first.text.startsWith("First part."));
    }
  });
});

describe("rewriting the text", () => {
  test.each(DECODE_STYLE_ORDER)("%s only re-reveals the changed tail", (variant) => {
    const decoder = createDecoder({ variant, text: "Searching the web", streamComplete: true });
    runUntilSettled(decoder);
    decoder.setText("Searching files");
    const snapshot = decoder.getSnapshot();
    assert.equal(snapshot.settled, false);
    assert.equal(shown(snapshot), "Searching ");
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), "Searching files");
  });

  test("a shorter string does not leave the cursor past the end", () => {
    const decoder = createDecoder({ variant: "cyberpunk", text: "A long first reply", streamComplete: true });
    runUntilSettled(decoder);
    decoder.setOptions({ streamComplete: false });
    decoder.setText("New");
    assert.equal(shown(decoder.getSnapshot()), "");
    decoder.setText("New text");
    decoder.advance(16);
    assert.equal(decoder.getSnapshot().revealed, 1);
  });
});

describe("streaming hazards", () => {
  const MARKER = "See this {{☕|roastlog.co|#1f8f4e}} ok";

  test.each(["chroma", "cyberpunk"] as const)("%s never shows a marker fed one character at a time", (variant) => {
    const decoder = createDecoder({ variant, maxLagMs: 1 });
    let count = 0;
    for (let end = 1; end <= MARKER.length; end += 1) {
      decoder.setText(MARKER.slice(0, end));
      for (let frame = 0; frame < 3; frame += 1) decoder.advance(16);
      const snapshot = decoder.getSnapshot();
      assert.ok(!shown(snapshot).includes("{"), shown(snapshot));
      assert.ok(snapshot.total >= count, "the count never drops");
      count = snapshot.total;
    }
  });

  test("an emoji split across two tokens lands whole", () => {
    const decoder = createDecoder({ variant: "classic", maxLagMs: 1 });
    const emoji = "👍🏽";
    decoder.setText(`ok ${emoji.slice(0, 2)}`);
    decoder.advance(100);
    assert.equal(decoder.getSnapshot().total, 3, "the emoji waits, a skin tone could follow");
    decoder.setText(`ok ${emoji}`);
    decoder.finish();
    assert.equal(decoder.getSnapshot().total, 4);
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), `ok ${emoji}`);
  });

  test("no frame ever holds half a character", () => {
    const text = "Great news 🎉🎉 this worked 👨‍👩‍👧 for the team 🇵🇹 today ✅ ok";
    for (const variant of DECODE_STYLE_ORDER) {
      const decoder = createDecoder({ variant, charset: "🔥⚡✨", streamComplete: false });
      for (let end = 1; end <= text.length; end += 1) {
        decoder.setText(text.slice(0, end));
        decoder.advance(32);
        for (const segment of decoder.getSnapshot().segments) {
          if (segment.type === "chip") continue;
          assert.ok(segment.text.isWellFormed(), `${variant}: ${JSON.stringify(segment.text)}`);
          if (segment.type !== "scramble") continue;
          for (const cell of segment.cells) assert.ok(cell.glyph.isWellFormed(), cell.glyph);
        }
      }
      decoder.finish();
      runUntilSettled(decoder);
      assert.equal(shown(decoder.getSnapshot()), text);
    }
  });

  test("settledText only grows while streaming, even with sparks", () => {
    const decoder = createDecoder({ text: SENTENCE.repeat(4), maxLagMs: Number.POSITIVE_INFINITY });
    let previous = "";
    for (let frame = 0; frame < 400; frame += 1) {
      decoder.advance(16);
      const { settledText } = decoder.getSnapshot();
      assert.ok(settledText.startsWith(previous), `${previous} → ${settledText}`);
      previous = settledText;
    }
    assert.ok(previous.length > 40);
  });
});

test("skip settles at once and keeps later text instant", () => {
  const decoder = createDecoder({ text: SENTENCE });
  decoder.advance(32);
  decoder.skip();
  assert.equal(decoder.getSnapshot().settled, true);
  assert.equal(shown(decoder.getSnapshot()), SENTENCE);
  decoder.append(" More");
  assert.equal(shown(decoder.getSnapshot()), `${SENTENCE} More`);
  assert.equal(decoder.getSnapshot().settled, true);
});

test("append and finish stream a reply with no text option", () => {
  const decoder = createDecoder({ variant: "classic" });
  decoder.append("Hello ");
  decoder.append("there");
  decoder.finish();
  runUntilSettled(decoder);
  assert.equal(shown(decoder.getSnapshot()), "Hello there");
});

test("empty complete text settles without animating", () => {
  const decoder = createDecoder({ streamComplete: true, variant: "classic" });
  assert.equal(decoder.getSnapshot().settled, true);
});

test("reset starts over, and the same seed repeats exactly", () => {
  const decoder = createDecoder({ text: SENTENCE, seed: 7 });
  const play = () => {
    const frames: string[] = [];
    for (let frame = 0; frame < 60; frame += 1) {
      decoder.advance(16);
      frames.push(JSON.stringify(decoder.getSnapshot().segments));
    }
    return frames;
  };
  const first = play();
  decoder.reset();
  assert.equal(decoder.getSnapshot().revealed, 0);
  assert.deepEqual(play(), first);
});

describe("morph", () => {
  const status = (variant: DecodeStyleId) => createDecoder({ variant, text: "Searching the web", transition: "morph", seed: 3 });

  test.each(["chroma", "cyberpunk", "classic", "terminal", "soft"] as const)("%s turns one string into another in place", (variant) => {
    const decoder = status(variant);
    runUntilSettled(decoder);
    assert.equal(decoder.getSnapshot().settled, true, "streamComplete defaults to true");
    decoder.setText("Searching files");
    const snapshot = decoder.getSnapshot();
    assert.equal(snapshot.settled, false);
    const text = snapshot.segments.map(segmentText).join("");
    assert.ok(text.startsWith("Searching files"), "the new text is in the layout at once");
    assert.ok(live(snapshot) >= 5);
    const head = snapshot.segments[0];
    assert.ok(head?.type === "text" && head.text === "Searching ", "the shared start stays still");
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), "Searching files");
    assert.equal(live(decoder.getSnapshot()), 0);
  });

  test("a shorter string shrinks out", () => {
    const decoder = status("classic");
    runUntilSettled(decoder);
    decoder.setText("Done");
    assert.ok(shown(decoder.getSnapshot()).length > 4, "the old tail is still dissolving");
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), "Done");
  });

  test("reduced motion just swaps the text", () => {
    const decoder = createDecoder({ text: "One", transition: "morph", reducedMotion: true });
    decoder.setText("Two");
    assert.equal(decoder.getSnapshot().settled, true);
    assert.equal(shown(decoder.getSnapshot()), "Two");
  });

  test("scramble resolves the current text without blanking it", () => {
    const decoder = createDecoder({ variant: "classic", text: "Hover me", animate: false });
    decoder.scramble();
    const snapshot = decoder.getSnapshot();
    assert.equal(snapshot.settled, false);
    assert.equal(shown(snapshot), "Hover me");
    assert.ok(live(snapshot) > 0);
    runUntilSettled(decoder);
    assert.equal(decoder.getSnapshot().settled, true);
    assert.equal(live(decoder.getSnapshot()), 0);
  });
});

describe("waiting", () => {
  test("a placeholder scrambles until the first text, then hands over", () => {
    const clock = fakeScheduler();
    const decoder = createDecoder({ variant: "classic", placeholder: "Thinking" }, clock.scheduler);
    decoder.start();
    assert.equal(decoder.getSnapshot().phase, "waiting");
    assert.equal(shown(decoder.getSnapshot()), "Thinking");
    const first = JSON.stringify(decoder.getSnapshot().segments);
    for (let frame = 0; frame < 20; frame += 1) clock.tick();
    assert.equal(clock.pending(), true);
    assert.notEqual(JSON.stringify(decoder.getSnapshot().segments), first, "it keeps rolling");
    assert.equal(decoder.getSnapshot().settled, false);

    decoder.setText("Hello there");
    decoder.finish();
    assert.equal(decoder.getSnapshot().phase, "decoding");
    assert.ok(shown(decoder.getSnapshot()).includes("Think"), "the placeholder dissolves, it does not snap away");
    for (let frame = 0; frame < 2_000 && !decoder.getSnapshot().settled; frame += 1) clock.tick();
    assert.equal(shown(decoder.getSnapshot()), "Hello there");
    decoder.stop();
  });

  test("placeholder: true is noise with no words", () => {
    const decoder = createDecoder({ variant: "classic", placeholder: true });
    assert.equal(decoder.getSnapshot().settledText, "");
    assert.ok(live(decoder.getSnapshot()) > 0);
  });

  test("reduced motion shows the placeholder as plain text", () => {
    const decoder = createDecoder({ placeholder: "Thinking", reducedMotion: true });
    assert.deepEqual(decoder.getSnapshot().segments, [{ type: "text", text: "Thinking", start: 0 }]);
    decoder.setText("Hi");
    assert.equal(shown(decoder.getSnapshot()), "Hi");
  });
});

describe("exiting", () => {
  test.each(DECODE_STYLE_ORDER)("%s dissolves in about 400 ms and ends blank", (variant) => {
    const decoder = createDecoder({ variant, text: "lorem ipsum ".repeat(300), animate: false });
    decoder.setOptions({ exiting: true });
    assert.equal(decoder.getSnapshot().phase, "exiting");
    let elapsed = 0;
    while (decoder.getSnapshot().phase === "exiting" && elapsed < 2_000) {
      decoder.advance(16);
      elapsed += 16;
    }
    assert.equal(decoder.getSnapshot().phase, "gone");
    assert.ok(elapsed <= 450, String(elapsed));
    assert.equal(shown(decoder.getSnapshot()), "");
    assert.ok(decoder.getSnapshot().segments.some((segment) => segment.type === "blank"), "it keeps its space");
  });

  test("reduced motion skips straight to gone", () => {
    const decoder = createDecoder({ text: "Hi", animate: false, reducedMotion: true });
    decoder.setOptions({ exiting: true });
    assert.equal(decoder.getSnapshot().phase, "gone");
  });

  test("cancelling brings the text back", () => {
    const decoder = createDecoder({ text: "Hi there", animate: false });
    decoder.setOptions({ exiting: true });
    decoder.advance(100);
    decoder.setOptions({ exiting: false });
    assert.equal(decoder.getSnapshot().phase, "settled");
    assert.equal(shown(decoder.getSnapshot()), "Hi there");
  });
});

describe("intensity", () => {
  test("1 changes nothing", () => {
    const frames = (intensity?: number) => {
      const decoder = createDecoder({ text: SENTENCE, seed: 5, intensity });
      const out: string[] = [];
      for (let frame = 0; frame < 80; frame += 1) {
        decoder.advance(16);
        out.push(JSON.stringify(decoder.getSnapshot().segments));
      }
      return out;
    };
    assert.deepEqual(frames(1), frames(undefined));
  });

  test.each(DECODE_STYLE_ORDER)("0 is a plain reveal in %s that still settles", (variant) => {
    const decoder = createDecoder({ variant, text: SENTENCE, streamComplete: true, intensity: 0 });
    for (let frame = 0; frame < 20; frame += 1) {
      decoder.advance(16);
      assert.equal(live(decoder.getSnapshot()), 0);
    }
    assert.ok(decoder.getSnapshot().revealed > 0);
    runUntilSettled(decoder);
    assert.equal(shown(decoder.getSnapshot()), SENTENCE);
  });

  test.each(["chroma", "cyberpunk", "classic"] as const)("lower is calmer in %s", (variant) => {
    const activity = (intensity: number) => {
      const decoder = createDecoder({ variant, text: SENTENCE.repeat(3), seed: 1, intensity, maxLagMs: Number.POSITIVE_INFINITY });
      let cells = 0;
      for (let frame = 0; frame < 200; frame += 1) {
        decoder.advance(16);
        cells += live(decoder.getSnapshot());
      }
      return cells;
    };
    assert.ok(activity(0.3) < activity(1) * 0.85);
  });
});

test("reserveSpace keeps the unrevealed text in the layout", () => {
  const decoder = createDecoder({ variant: "classic", text: "Decode the {{x|y|#fff}} future", reserveSpace: true, streamComplete: true });
  const blank = decoder.getSnapshot().segments.filter((segment) => segment.type !== "chip").map((segment) => (segment.type === "blank" ? segment.text : ""));
  assert.equal(blank.join(""), "Decode the  future");
  const chip = decoder.getSnapshot().segments.find((segment) => segment.type === "chip");
  assert.equal(chip?.type === "chip" ? chip.phase : "", "hidden");
});

describe("from the review", () => {
  test("finish outlives option updates, and reset clears it", () => {
    const decoder = createDecoder({ variant: "classic", streamComplete: false });
    decoder.append("Hi");
    decoder.finish();
    runUntilSettled(decoder);
    decoder.setOptions({ glow: 0.5, streamComplete: false } as never);
    assert.equal(decoder.getSnapshot().settled, true, "the same value again does not undo finish");
    decoder.reset("");
    decoder.append("Hello {{☕|la");
    assert.equal(decoder.getSnapshot().settled, false);
    assert.equal(decoder.getSnapshot().total, 6, "hold-back is on again for the next reply");
  });

  test("an unset streamComplete does not undo finish", () => {
    const decoder = createDecoder({ variant: "classic" });
    decoder.append("Hi");
    decoder.finish();
    decoder.update("Hi", { streamComplete: undefined, glow: 0.2 } as never);
    runUntilSettled(decoder);
    assert.equal(decoder.getSnapshot().settled, true);
  });

  test("chips that arrive after the text still land", () => {
    const decoder = createDecoder({ text: "Costs less.", animate: false });
    decoder.setOptions({ chips: [{ at: 5, emoji: "☕", label: "LATE", color: "#000" }] });
    assert.equal(shown(decoder.getSnapshot()), "CostsLATE less.");
  });

  test("chips: false applied later takes effect", () => {
    const decoder = createDecoder({ text: "a{{x|y|#fff}}b", animate: false });
    decoder.setOptions({ chips: false });
    assert.equal(shown(decoder.getSnapshot()), "a{{x|y|#fff}}b");
  });

  test("an equal inline chips array does nothing", () => {
    const list = () => [{ at: 1, emoji: "c", label: "l", color: "#000" }];
    const decoder = createDecoder({ text: "abc", animate: false, chips: list() });
    const before = decoder.getSnapshot();
    let notified = 0;
    decoder.subscribe(() => (notified += 1));
    decoder.setOptions({ chips: list() });
    assert.equal(notified, 0);
    assert.equal(decoder.getSnapshot(), before);
  });

  test.each([
    ["skip", (decoder: Decoder) => decoder.skip()],
    ["animate off", (decoder: Decoder) => decoder.setOptions({ animate: false })],
  ])("placeholder noise never outlives %s before the first token", (_name, act) => {
    const decoder = createDecoder({ variant: "classic", placeholder: "Thinking" });
    act(decoder);
    decoder.append("Hello");
    decoder.finish();
    assert.equal(shown(decoder.getSnapshot()), "Hello");
    assert.equal(live(decoder.getSnapshot()), 0);
  });

  test("settleCount counts runs that played, not text that never did", () => {
    const played = createDecoder({ text: "Hi", streamComplete: true, reducedMotion: true });
    assert.equal(played.getSnapshot().settleCount, 1, "reduced motion still finishes a run");
    played.reset("Next");
    assert.equal(played.getSnapshot().settleCount, 2);

    const history = createDecoder({ text: "Hi", animate: false });
    assert.equal(history.getSnapshot().settleCount, 0);
    history.reset("Next");
    assert.equal(history.getSnapshot().settleCount, 0);

    const flipped = createDecoder({ text: "Hi", streamComplete: true });
    flipped.setOptions({ animate: false });
    assert.equal(flipped.getSnapshot().settleCount, 1, "this one had started");
  });

  test("a rewrite of a settled reply always reaches the snapshot", () => {
    const chip = createDecoder({ text: "x{{a|b|#111}}", animate: false });
    chip.setText("x{{a|b|#222}}");
    const segment = chip.getSnapshot().segments.find((item) => item.type === "chip");
    assert.equal(segment?.type === "chip" ? segment.color : "", "#222");

    const accent = createDecoder({ text: "cafe", animate: false });
    accent.setText("cafe\u0301");
    assert.equal(shown(accent.getSnapshot()), "cafe\u0301");
  });

  test.each(DECODE_STYLE_ORDER)("intensity 0 has no noise at all in %s", (variant) => {
    const noisy = (decoder: Decoder) => {
      for (const segment of decoder.getSnapshot().segments) {
        if (segment.type !== "scramble") continue;
        for (const cell of segment.cells) assert.equal(cell.glyph, cell.real);
      }
    };
    const morph = createDecoder({ variant, intensity: 0, text: "Searching", transition: "morph", animate: false });
    morph.setOptions({ animate: true });
    morph.setText("Reading");
    noisy(morph);
    runUntilSettled(morph);
    assert.equal(shown(morph.getSnapshot()), "Reading");

    const scramble = createDecoder({ variant, intensity: 0, text: "Hover me", animate: false });
    scramble.scramble();
    assert.equal(scramble.getSnapshot().settled, true);

    const waiting = createDecoder({ variant, intensity: 0, placeholder: "Thinking" });
    noisy(waiting);

    const leaving = createDecoder({ variant, intensity: 0, text: "Bye now", animate: false });
    leaving.setOptions({ exiting: true });
    leaving.advance(100);
    noisy(leaving);
  });

  test("exiting mid-reveal keeps to what had shown", () => {
    const decoder = createDecoder({ variant: "classic", text: "One. Two. Three. Four.", maxLagMs: Number.POSITIVE_INFINITY });
    for (let frame = 0; frame < 6; frame += 1) decoder.advance(16);
    const { revealed } = decoder.getSnapshot();
    decoder.setOptions({ exiting: true });
    decoder.advance(16);
    const snapshot = decoder.getSnapshot();
    const size = snapshot.segments.reduce((sum, item) => sum + (item.type === "chip" ? 0 : item.text.length), 0);
    assert.ok(size <= revealed, `${size} > ${revealed}`);
    assert.ok(snapshot.settledText.length <= revealed);
  });

  test("turning reduced motion off mid-stream does not scramble what is finished", () => {
    const decoder = createDecoder({ variant: "chroma", text: "x".repeat(200), reducedMotion: true });
    decoder.setOptions({ reducedMotion: false });
    decoder.advance(60);
    assert.ok(live(decoder.getSnapshot()) <= 3, "at most a spark or two");
  });

  test.each(["soft", "typewriter"] as const)("placeholder: true is visible in %s", (variant) => {
    const decoder = createDecoder({ variant, placeholder: true });
    const glyphs = decoder.getSnapshot().segments.flatMap((item) => (item.type === "scramble" ? item.cells : []));
    assert.ok(glyphs.some((cell) => cell.glyph.trim() !== "" && cell.glyph !== "\u2007"));
  });
});
