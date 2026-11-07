import assert from "node:assert/strict";
import { DECODE_STYLES, DEFAULT_STYLE } from "glitch-decode";
import { test } from "vitest";
import { charIntervalFor, jsxFor, readSettings, settingsFor, writeSettings, type DecodeSettings } from "./playground.ts";

test("1× plays the preset's tuned speed", () => {
  assert.equal(charIntervalFor("chroma", 1), DECODE_STYLES.chroma.charIntervalMs);
  assert.equal(charIntervalFor(DEFAULT_STYLE, 1), 11);
});

test("a shared link restores the same settings", () => {
  const settings: DecodeSettings = {
    ...settingsFor("cyberpunk"),
    speed: 1.4,
    scrambleWidth: 14,
    glow: 0.5,
    charset: "01",
    splitGlitch: false,
    intensity: 0.6,
    profile: "raw",
    light: true,
    thinking: true,
    reducedMotion: true,
  };
  assert.deepEqual(readSettings(writeSettings(settings)), settings);
});

test("defaults make an empty link, and junk is ignored", () => {
  assert.equal(writeSettings(settingsFor(DEFAULT_STYLE)), "");
  assert.deepEqual(readSettings("?variant=nope&speed=fast&stream=x&width=999"), {
    ...settingsFor(DEFAULT_STYLE),
    scrambleWidth: 32,
  });
});

test("the generated JSX leaves out defaults", () => {
  assert.equal(jsxFor(settingsFor(DEFAULT_STYLE)), "<GlitchDecodeText text={text} streamComplete={done} />");
  const code = jsxFor({ ...settingsFor("cyberpunk"), scrambleWidth: 14, glow: 0.5 });
  assert.equal(
    code,
    ["<GlitchDecodeText", "  text={text}", '  variant="cyberpunk"', "  scrambleWidth={14}", "  glow={0.5}", "  streamComplete={done}", "/>"].join("\n"),
  );
});
