import assert from "node:assert/strict";
import { CHARSET_PARTS, MIXED_CHARSET, unionCharsets } from "./charsets.ts";
import {
  buildFrame,
  countChars,
  isSettled,
  liveScrambleWidth,
  parsePieces,
  slideCells,
  stepSlices,
  toPlainText,
  type Cell,
} from "./engine.ts";
import { CYBERPUNK_PALETTE, DECODE_STYLES } from "./styles.ts";

const coffee = "Hi {{☕|roastlog.co|#1f8f4e}} there";
const pieces = parsePieces(coffee);

assert.equal(countChars(pieces), "Hi  there".length);
assert.equal(pieces.filter((piece) => piece.kind === "chip").length, 1);
const chip = pieces.find((piece) => piece.kind === "chip");
assert.ok(chip && chip.kind === "chip");
assert.equal(chip.at, 3);
assert.equal(chip.label, "roastlog.co");

assert.equal(toPlainText(coffee), "Hi roastlog.co there");
assert.equal(toPlainText("no marker {{not closed"), "no marker {{not closed");
assert.equal(parsePieces("{{a|b|#fff}}").length, 1);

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

assert.equal(liveScrambleWidth(3, 10, 8, false), 3);
assert.equal(liveScrambleWidth(10, 10, 8, false), 8);
assert.equal(liveScrambleWidth(12, 10, 8, true), 6);
assert.equal(isSettled(10, 10, 8, false, false), false);
assert.equal(isSettled(18, 10, 8, true, false), true);
assert.equal(isSettled(10, 10, 8, true, true), true);

const prev: Cell[] = [
  { real: "a", glyph: "A", highlight: null, tint: null },
  { real: "b", glyph: "B", highlight: null, tint: null },
  { real: "c", glyph: "C", highlight: null, tint: null },
];
const slid = slideCells(prev, ["b", "c", "d"], "XYZ", 0, false);
assert.equal(slid[0]?.glyph, "B");
assert.equal(slid[1]?.glyph, "C");
assert.equal(slid[2]?.real, "d");
assert.equal(slideCells(prev, ["a", "b", "c"], "XYZ", 0, false), prev);

const split = buildFrame(parsePieces("abcdef {{x|y.co|#fff}}gh"), 8, 5, false, false, []);
const joined = split
  .map((segment) => (segment.type === "scramble" ? segment.text : ""))
  .join("");
assert.equal(joined, "def g");
assert.equal(split.filter((segment) => segment.type === "scramble").length, 2);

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

const bars = stepSlices([], 12, CYBERPUNK_PALETTE);
assert.ok(bars.length >= 1);
for (const bar of bars) {
  assert.ok(bar.start >= 0);
  assert.ok(bar.span >= 2);
  assert.ok(bar.start + bar.span <= 12);
  assert.ok((bar.thickness ?? 0) >= 1 && (bar.thickness ?? 0) <= 3);
  assert.ok(CYBERPUNK_PALETTE.includes(bar.color as (typeof CYBERPUNK_PALETTE)[number]));
}

console.log("engine checks passed");
