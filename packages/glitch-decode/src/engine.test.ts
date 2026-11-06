import assert from "node:assert/strict";
import { test } from "vitest";
import { CHARSET_PARTS, CHROMA_CHARSET, MIXED_CHARSET, unionCharsets } from "./charsets.ts";
import { EMPTY_CHROMA, FILL_GLYPH, chromaIdle, stepChroma, type ChromaStepOptions } from "./chroma.ts";
import {
  buildChromaFrame,
  buildFrame,
  commonPrefixLength,
  countChars,
  graphemes,
  isSettled,
  liveScrambleWidth,
  parsePieces,
  parseText,
  safeChipHref,
  sanitizeCharset,
  slideCells,
  stableSource,
  stepSlices,
  toPlainText,
  type Cell,
} from "./engine.ts";
import { CHROMA_PALETTE, CYBERPUNK_PALETTE, DECODE_STYLES, DEFAULT_STYLE } from "./styles.ts";

const chromaOptions: ChromaStepOptions = {
  lifeSteps: 6,
  charset: sanitizeCharset(CHROMA_CHARSET),
  fills: CHROMA_PALETTE.slice(0, 2),
  sparks: false,
};

const coffee = "Hi {{☕|roastlog.co|#1f8f4e}} there";
const pieces = parsePieces(coffee);

test("parses chip markers", () => {
assert.equal(countChars(pieces), "Hi  there".length);
assert.equal(pieces.filter((piece) => piece.kind === "chip").length, 1);
const chip = pieces.find((piece) => piece.kind === "chip");
assert.ok(chip && chip.kind === "chip");
assert.equal(chip.at, 3);
assert.equal(chip.label, "roastlog.co");

assert.equal(toPlainText(coffee), "Hi roastlog.co there");
assert.equal(toPlainText("no marker {{not closed"), "no marker {{not closed");
assert.equal(parsePieces("{{a|b|#fff}}").length, 1);

});

test("buildFrame walks the scramble window", () => {
const early = buildFrame(pieces, 3, 8, false, false, []);
assert.deepEqual(
  early.map((segment) => segment.type),
  ["scramble", "chip"],
);
assert.equal(early[0]?.type === "scramble" ? early[0].text : "", "Hi ");

const mid = buildFrame(pieces, 6, 4, false, false, []);
const midScramble = mid
  .filter((segment) => segment.type === "scramble")
  .map((segment) => (segment.type === "scramble" ? segment.text : ""))
  .join("");
const midText = mid
  .filter((segment) => segment.type === "text")
  .map((segment) => (segment.type === "text" ? segment.text : ""))
  .join("");
assert.equal(midText, "Hi");
assert.equal(midScramble, "  th");
assert.ok(mid.some((segment) => segment.type === "chip"));

const done = buildFrame(pieces, countChars(pieces), 4, false, false, []);
const scrambleText = done
  .filter((segment) => segment.type === "scramble")
  .map((segment) => (segment.type === "scramble" ? segment.text : ""))
  .join("");
assert.equal(scrambleText.length, 4);
assert.equal(scrambleText, "here");

const cleared = buildFrame(pieces, countChars(pieces) + 4, 4, true, false, []);
assert.equal(
  cleared.some((segment) => segment.type === "scramble"),
  false,
);
assert.equal(
  cleared
    .map((segment) => {
      if (segment.type === "text") return segment.text;
      if (segment.type === "chip") return segment.label;
      return "";
    })
    .join(""),
  "Hi roastlog.co there",
);

});

test("window width and settling math", () => {
assert.equal(liveScrambleWidth(3, 10, 8, false), 3);
assert.equal(liveScrambleWidth(10, 10, 8, false), 8);
assert.equal(liveScrambleWidth(12, 10, 8, true), 6);
assert.equal(isSettled(10, 10, 8, false, false), false);
assert.equal(isSettled(18, 10, 8, true, false), true);
assert.equal(isSettled(10, 10, 8, true, true), true);

});

test("slideCells keeps glyphs still in the window", () => {
const prev: Cell[] = [
  { real: "a", glyph: "A", highlight: null, tint: null },
  { real: "b", glyph: "B", highlight: null, tint: null },
  { real: "c", glyph: "C", highlight: null, tint: null },
];
const slid = slideCells(prev, ["b", "c", "d"], ["X", "Y", "Z"], 0, false);
assert.equal(slid[0]?.glyph, "B");
assert.equal(slid[1]?.glyph, "C");
assert.equal(slid[2]?.real, "d");
assert.equal(slideCells(prev, ["a", "b", "c"], ["X", "Y", "Z"], 0, false), prev);

});

test("a chip splits the scramble run", () => {
const split = buildFrame(parsePieces("abcdef {{x|y.co|#fff}}gh"), 8, 5, false, false, []);
const joined = split
  .map((segment) => (segment.type === "scramble" ? segment.text : ""))
  .join("");
assert.equal(joined, "def g");
assert.equal(split.filter((segment) => segment.type === "scramble").length, 2);

});

test("Mixed is the union of the named charsets", () => {
for (const part of CHARSET_PARTS) {
  for (const ch of part.value) {
    assert.ok(MIXED_CHARSET.includes(ch), `${part.id} ${ch} missing from Mixed`);
  }
}
assert.equal(MIXED_CHARSET, unionCharsets(CHARSET_PARTS.map((part) => part.value)));
assert.ok(MIXED_CHARSET.includes("█"));
assert.ok(MIXED_CHARSET.includes("A"));
assert.ok(MIXED_CHARSET.includes("0"));
assert.ok(MIXED_CHARSET.includes("&"));

});

test("Cyberpunk stays muted", () => {
for (const color of CYBERPUNK_PALETTE) {
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  const yellow = red > 180 && green > 180 && blue < 140;
  const pink = red > 160 && blue > 80 && green < 130;
  assert.equal(yellow || pink, false, color);
}
assert.equal(DECODE_STYLES.cyberpunk.palette, CYBERPUNK_PALETTE);
assert.ok(DECODE_STYLES.classic.palette.includes("#ff4ec8"));
assert.ok(DECODE_STYLES.classic.palette.includes("#e4ff3a"));

});

test("stepSlices keeps hairlines inside the window", () => {
const bars = stepSlices([], 12, CYBERPUNK_PALETTE);
assert.ok(bars.length >= 1);
for (const bar of bars) {
  assert.ok(bar.start >= 0);
  assert.ok(bar.span >= 2);
  assert.ok(bar.start + bar.span <= 12);
  assert.ok((bar.thickness ?? 0) >= 1 && (bar.thickness ?? 0) <= 3);
  assert.ok(CYBERPUNK_PALETTE.includes(bar.color as (typeof CYBERPUNK_PALETTE)[number]));
}

});

test("Chroma is the default and shows no fake letters", () => {
assert.equal(DEFAULT_STYLE, "chroma");
assert.equal(DECODE_STYLES.chroma.palette, CHROMA_PALETTE);
assert.equal(/[A-Za-z]/.test(CHROMA_CHARSET), false, "the only letters on screen are the real ones");

});

test("buildChromaFrame paints only live characters", () => {
const liveCell: Cell = { real: "x", glyph: "%", highlight: null, tint: null, chroma: true };
const sparse = buildChromaFrame(
  parsePieces("abcdef"),
  6,
  new Map([
    [1, { ...liveCell, real: "b" }],
    [4, { ...liveCell, real: "e" }],
  ]),
  new Map(),
);
assert.deepEqual(
  sparse.map((segment) => (segment.type === "chip" ? "" : segment.text)),
  ["a", "b", "cd", "e", "f"],
);
assert.deepEqual(
  sparse.map((segment) => segment.type),
  ["text", "scramble", "text", "scramble", "text"],
);
assert.equal(
  buildChromaFrame(parsePieces("abcdef"), 3, new Map(), new Map())
    .map((segment) => (segment.type === "text" ? segment.text : ""))
    .join(""),
  "abc",
  "never reveals past the cursor",
);

});

test("stepChroma never makes whitespace live", () => {
const gaps = parseText("ab cd\nef");
const first = stepChroma(EMPTY_CHROMA, gaps, 8, chromaOptions);
assert.equal(first.seen, 8);
assert.deepEqual(
  [...first.live.keys()].sort((a, b) => a - b),
  [0, 1, 3, 4, 6, 7],
  "whitespace is never live",
);
for (const [index, cell] of first.cells) {
  assert.equal(cell.real, "ab cd\nef".charAt(index));
  assert.equal(cell.chroma, true);
}

});

const longPieces = parseText("x".repeat(200));

test("characters settle unevenly and then stop", () => {
let draining = stepChroma(EMPTY_CHROMA, longPieces, 200, chromaOptions);
const settledAt = new Set<number>();
for (let step = 1; step < 60 && !chromaIdle(draining); step += 1) {
  const before = draining.live.size;
  draining = stepChroma(draining, longPieces, 200, chromaOptions);
  if (draining.live.size < before) settledAt.add(step);
}
assert.equal(chromaIdle(draining), true, "every character settles once sparks stop");
assert.equal(draining.cells.size, 0);
assert.ok(settledAt.size >= 3, "characters settle unevenly, not as one block");
assert.equal(stepChroma(draining, longPieces, 200, chromaOptions), draining, "a settled reply stops stepping");

});

test("flat blocks use the palette fills", () => {
const fills = stepChroma(EMPTY_CHROMA, longPieces, 200, { ...chromaOptions, charset: [FILL_GLYPH], lifeSteps: 40 });
const filled = [...fills.cells.values()].filter((cell) => cell.glyph === FILL_GLYPH);
assert.ok(filled.length > 0);
for (const cell of filled) {
  assert.ok(cell.highlight && chromaOptions.fills.includes(cell.highlight.bg));
}

});

test("settled characters flare up while streaming", () => {
const sparkText = "ab cd ef gh ij kl mn op";
const sparkPieces = parseText(sparkText);
let sparking = stepChroma(EMPTY_CHROMA, sparkPieces, 12, chromaOptions);
let sparked = false;
for (let step = 0; step < 400; step += 1) {
  sparking = stepChroma(sparking, sparkPieces, 12, { ...chromaOptions, sparks: true });
  const sparks = [...sparking.live].filter(([, char]) => char.spark);
  assert.ok(sparks.length <= 4);
  for (const [index] of sparks) {
    sparked = true;
    assert.ok(index < 12, "sparks stay inside the revealed text");
    assert.notEqual(sparkText.charAt(index), " ");
  }
}
assert.equal(sparked, true, "settled characters flare back up while streaming");

});

test("chips blink once", () => {
const chipPieces = parseText("ab{{x|y.co|#fff}}");
const phases: Array<string | undefined> = [];
let blinking = EMPTY_CHROMA;
for (let step = 0; step < 8; step += 1) {
  blinking = stepChroma(blinking, chipPieces, 2, { ...chromaOptions, sparks: true });
  phases.push(blinking.chips.get(2));
}
assert.deepEqual(phases.slice(0, 7), ["split", "hidden", "split", "hidden", "split", "split", undefined]);
assert.equal(phases[7], undefined, "a chip only blinks once");
const chipFrame = buildChromaFrame(chipPieces.pieces, 2, new Map(), new Map([[2, "hidden"]]));
const hiddenChip = chipFrame.find((segment) => segment.type === "chip");
assert.equal(hiddenChip?.type === "chip" ? hiddenChip.phase : "", "hidden");
});

test("template syntax stays literal", () => {
  for (const text of ["Use {{ name|upper }} in Jinja", "Vue filter: {{ price | currency }}", "{{ a|b|c }}", "{{a|b}}", "{{a|b|red}}"]) {
    assert.equal(toPlainText(text), text);
    assert.equal(parsePieces(text).some((piece) => piece.kind === "chip"), false);
  }
});

test("chips: false turns markers off", () => {
  assert.equal(toPlainText("{{a|b|#fff}}", false), "{{a|b|#fff}}");
  assert.equal(stableSource("hi {{a", false, false), "hi {{a");
});

test("a chip can carry a link", () => {
  const [chip] = parsePieces("{{☕|roastlog.co|#1f8f4e|https://roastlog.co/guide}}");
  assert.ok(chip?.kind === "chip");
  assert.equal(chip.href, "https://roastlog.co/guide");
  assert.equal(safeChipHref(chip.href), "https://roastlog.co/guide");
  assert.equal(safeChipHref("javascript:alert(1)"), undefined);
  assert.equal(safeChipHref("data:text/html,x"), undefined);
  assert.equal(safeChipHref("not a url"), undefined);
});

test("chips passed as data land at their position", () => {
  const parsed = parseText("Hello world", [
    { at: 20, emoji: "c", label: "late", color: "#000" },
    { at: 5, emoji: "a", label: "mid", color: "#000" },
  ]);
  assert.deepEqual(parsed.chips.map((item) => item.label), ["mid", "late"]);
  assert.equal(parsed.chips[0]?.at, 5);
  assert.equal(parsed.pieces[5]?.kind, "chip");
});

test("stableSource holds back what could still change", () => {
  const samples = [
    "See {{☕|roastlog.co|#1f8f4e}} ok",
    "{{a|b|#fff}}{{c|d|#000}}",
    "Use {{ name|upper }} in Jinja",
    "{{☕|site|#fff|https://a.co/x}} done",
  ];
  for (const sample of samples) {
    let count = 0;
    for (let end = 1; end <= sample.length; end += 1) {
      const stable = stableSource(sample.slice(0, end), false);
      const next = countChars(parsePieces(stable));
      assert.ok(next >= count, `count dropped at ${JSON.stringify(sample.slice(0, end))}`);
      count = next;
      if (!sample.includes("{{ ")) assert.equal(toPlainText(stable).includes("{"), false, stable);
    }
  }
});

test("a stray {{ does not stall the reveal", () => {
  assert.equal(stableSource("cost is {{ five", false), "cost is {{ five");
  assert.equal(stableSource("a{{b", false), "a");
  const long = `a{{${"b".repeat(600)}`;
  assert.equal(stableSource(long, false), long);
  assert.equal(stableSource("no marker {{not closed", true), "no marker {{not closed");
});

test("graphemes keeps visible characters whole", () => {
  assert.deepEqual(graphemes("ab"), ["a", "b"]);
  assert.deepEqual(graphemes("a👨‍👩‍👧b"), ["a", "👨‍👩‍👧", "b"]);
  assert.deepEqual(graphemes("🇵🇹🇧🇷"), ["🇵🇹", "🇧🇷"]);
  assert.deepEqual(graphemes("cafe\u0301s"), ["c", "a", "f", "e\u0301", "s"]);
  assert.deepEqual(graphemes("1\ufe0f\u20e3 x"), ["1\ufe0f\u20e3", " ", "x"]);
  assert.equal(countChars(parsePieces("👨‍👩‍👧🇵🇹")), 2);
  assert.deepEqual(sanitizeCharset("🔥⚡✨🔥 "), ["🔥", "⚡", "✨"]);
});

test("commonPrefixLength compares whole pieces", () => {
  const shared = (a: string, b: string) => commonPrefixLength(parsePieces(a), parsePieces(b));
  assert.equal(shared("Searching web", "Searching files"), 10);
  assert.equal(shared("ab{{x|y|#fff}}cd", "ab{{x|y|#fff}}ce"), 3);
  assert.equal(shared("ab{{x|y|#fff}}cd", "ab{{x|z|#fff}}cd"), 2);
});

test("finished text splits on fixed boundaries, never inside a paragraph gap", () => {
  const body = "x".repeat(255);
  const frame = buildFrame(parsePieces(`${body}\n\n${"y".repeat(600)}`), 800, 0, true, false, []);
  const blocks = frame.filter((segment) => segment.type === "text");
  assert.ok(blocks.length >= 3);
  assert.equal(blocks.map((segment) => (segment.type === "text" ? segment.text : "")).join("").length, 800);
  for (const block of blocks) {
    if (block.type !== "text") continue;
    assert.equal(block.text.endsWith("\n") && !block.text.endsWith("\n\n"), false);
    if (block.start > 0) assert.equal(block.start % 256, 0);
  }
});

test("a preset owns its speed, and Chroma plays at the tuned one", () => {
  assert.equal(DECODE_STYLES.chroma.charIntervalMs, 11);
  assert.equal(DECODE_STYLES.chroma.scrambleIntervalMs, 50);
  for (const id of ["cyberpunk", "classic", "terminal", "soft", "typewriter"] as const) {
    assert.equal(DECODE_STYLES[id].charIntervalMs, 16);
  }
});
